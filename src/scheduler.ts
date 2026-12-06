// Runs on every cron tick: decides whether anything is due and posts it.
// KV remembers what was already sent so each post happens exactly once.

import { config, type ReminderConfig, type RevealConfig } from "./config";
import { sendMessage, type DiscordMessage } from "./discord";
import type { Env } from "./env";
import { loadBlanksAndDoubles } from "./fixtures";
import { getBootstrap, getEventStatus, type EventStatus, type FplEvent, type FplTeam } from "./fpl";
import { messageToText, renderReminder, renderResults, renderReveal } from "./messages";
import { fetchGameweekResults } from "./results";
import { fetchGameweekReveal } from "./reveal";

interface Schedule {
  fetchedAt: number;
  statusCheckedAt?: number;
  events: FplEvent[];
  /** Missing from schedules cached before team names were added; those get re-fetched. */
  teams?: FplTeam[];
}

const KEYS = {
  schedule: "schedule",
  lastResultsGw: "results:last-gw",
  lastRevealGw: "reveal:last-gw",
  reminder: (e: FplEvent, r: ReminderConfig) => `reminder:${e.id}:${r.key}:${e.deadline_time}`,
};

export async function runTick(env: Env, now = Date.now()): Promise<void> {
  const schedule = await loadSchedule(env, now);
  const errors: unknown[] = [];

  const tasks = [
    () => postDueReminder(env, schedule, now),
    () => postReveal(env, schedule.events, now),
    () => postResults(env, schedule.events),
  ];
  for (const task of tasks) {
    try {
      await task();
    } catch (err) {
      console.error(err);
      errors.push(err);
    }
  }
  if (errors.length) throw new AggregateError(errors, "fplbot tick failed");
}

/**
 * Returns the gameweek list, re-fetching bootstrap-static (~2 MB) only when the cache is stale
 * or FPL's small status endpoint says a gameweek's final data has just landed.
 */
async function loadSchedule(env: Env, now: number): Promise<Schedule> {
  const cached = await env.STATE.get<Schedule>(KEYS.schedule, "json");
  let refresh = !cached || !cached.teams || now - cached.fetchedAt > config.scheduleTtlMs;

  if (cached && !refresh) {
    const awaiting = awaitingResults(cached.events, now);
    if (awaiting && now - (cached.statusCheckedAt ?? 0) > config.statusPollMs) {
      refresh = isEventFinal(await getEventStatus(), awaiting.id);
      if (!refresh) {
        cached.statusCheckedAt = now;
        if (!isDryRun(env)) await env.STATE.put(KEYS.schedule, JSON.stringify(cached));
      }
    }
  }
  if (!refresh) return cached!;

  const schedule: Schedule = { fetchedAt: now, ...(await getBootstrap()) };
  if (!isDryRun(env)) await env.STATE.put(KEYS.schedule, JSON.stringify(schedule));
  return schedule;
}

/** The gameweek whose deadline has passed but whose final data isn't in yet, if any. */
export function awaitingResults(events: FplEvent[], now: number): FplEvent | undefined {
  return events.findLast((e) => Date.parse(e.deadline_time) <= now && !e.data_checked);
}

export function isEventFinal(status: EventStatus, eventId: number): boolean {
  const days = status.status.filter((s) => s.event === eventId);
  return (
    days.length > 0 &&
    days.every((s) => s.bonus_added && s.points === "r") &&
    status.leagues.toLowerCase() === "updated"
  );
}

/**
 * Which reminder (if any) is due now for the next deadline. Each reminder owns the window from
 * its time until the next reminder's time, so a late tick never sends two at once.
 */
export function dueReminder(
  events: FplEvent[],
  now: number,
  reminders: readonly ReminderConfig[] = config.reminders,
): { event: FplEvent; reminder: ReminderConfig } | undefined {
  const event = events.find((e) => Date.parse(e.deadline_time) > now);
  if (!event) return undefined;
  const deadline = Date.parse(event.deadline_time);
  const sorted = [...reminders].sort((a, b) => b.hoursBefore - a.hoursBefore);
  for (const [i, reminder] of sorted.entries()) {
    const start = deadline - reminder.hoursBefore * 3_600_000;
    const end = deadline - (sorted[i + 1]?.hoursBefore ?? 0) * 3_600_000;
    if (now >= start && now < end) return { event, reminder };
  }
  return undefined;
}

async function postDueReminder(env: Env, schedule: Schedule, now: number): Promise<void> {
  const due = dueReminder(schedule.events, now);
  if (!due) return;
  const key = KEYS.reminder(due.event, due.reminder);
  if (await env.STATE.get(key)) return;

  const blanksAndDoubles = await loadBlanksAndDoubles(due.event, due.reminder, schedule.teams);
  await post(env, renderReminder(due.event, due.reminder, env.DISCORD_ROLE_ID, { blanksAndDoubles }));
  if (!isDryRun(env)) {
    await env.STATE.put(key, String(now), { expirationTtl: config.sentMarkerTtlSeconds });
  }
}

async function postResults(env: Env, events: FplEvent[]): Promise<void> {
  const latest = events.findLast((e) => e.finished && e.data_checked);
  if (!latest) return;

  const lastPosted = await env.STATE.get(KEYS.lastResultsGw);
  if (lastPosted === null) {
    // First run after deploying: don't post a results card for a gameweek that ended long ago.
    console.log(`First run: marking GW${latest.id} as already posted`);
    if (!isDryRun(env)) await env.STATE.put(KEYS.lastResultsGw, String(latest.id));
    return;
  }
  if (Number(lastPosted) >= latest.id) return;

  const results = await fetchGameweekResults(env.FPL_LEAGUE_ID, latest);
  await post(env, renderResults(results));
  if (!isDryRun(env)) await env.STATE.put(KEYS.lastResultsGw, String(latest.id));
}

/**
 * The gameweek whose deadline reveal should go out now, if any: the latest deadline that passed
 * at least `delayMinutes` ago, unless it was already posted or passed over `giveUpAfterHours` ago.
 * The give-up window is also the first-run guard: a fresh deploy never posts an old reveal.
 */
export function dueReveal(
  events: FplEvent[],
  now: number,
  lastPostedGw: number | null,
  reveal: RevealConfig = config.reveal,
): FplEvent | undefined {
  if (!reveal.enabled) return undefined;
  const event = events.findLast((e) => Date.parse(e.deadline_time) + reveal.delayMinutes * 60_000 <= now);
  if (!event) return undefined;
  if (now - Date.parse(event.deadline_time) > reveal.giveUpAfterHours * 3_600_000) return undefined;
  if (lastPostedGw !== null && lastPostedGw >= event.id) return undefined;
  return event;
}

export async function postReveal(env: Env, events: FplEvent[], now: number): Promise<void> {
  // Check the timing before touching KV, so most ticks cost nothing.
  if (!dueReveal(events, now, null)) return;
  const lastPosted = await env.STATE.get(KEYS.lastRevealGw);
  const event = dueReveal(events, now, lastPosted === null ? null : Number(lastPosted));
  if (!event) return;

  // Null means FPL is still updating after the deadline; a later tick tries again.
  const reveal = await fetchGameweekReveal(env.FPL_LEAGUE_ID, event);
  if (!reveal) return;

  await post(env, renderReveal(reveal));
  if (!isDryRun(env)) await env.STATE.put(KEYS.lastRevealGw, String(event.id));
}

async function post(env: Env, message: DiscordMessage): Promise<void> {
  if (isDryRun(env)) {
    console.log(`[dry run] would post:\n${messageToText(message)}`);
    return;
  }
  await sendMessage(env.DISCORD_BOT_TOKEN, env.DISCORD_CHANNEL_ID, message);
}

function isDryRun(env: Env): boolean {
  return env.DRY_RUN === "true";
}
