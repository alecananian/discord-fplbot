// Spots blank and double gameweeks: teams with no fixture, or more than one, in a gameweek.

import { config, type ReminderConfig } from "./config";
import { getFixtures, type Fixture, type FplEvent, type FplTeam } from "./fpl";

export interface BlanksAndDoubles {
  /** Names of teams playing more than once, alphabetical. */
  doubles: string[];
  /** Names of teams not playing at all, alphabetical. */
  blanks: string[];
}

/**
 * Counts each team's fixtures in gameweek `gw`. Fixtures moved out of the gameweek (`event` is
 * null or another gameweek) don't count. Returns undefined when there's nothing to say, including
 * when FPL lists no fixtures at all (more likely missing data than a 20-team blank).
 */
export function findBlanksAndDoubles(
  fixtures: Fixture[],
  teams: FplTeam[],
  gw: number,
): BlanksAndDoubles | undefined {
  const counts = new Map<number, number>();
  for (const f of fixtures) {
    if (f.event !== gw) continue;
    for (const id of [f.team_h, f.team_a]) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  if (counts.size === 0) return undefined;

  const names = (pick: (count: number) => boolean) =>
    teams
      .filter((t) => pick(counts.get(t.id) ?? 0))
      .map((t) => t.name)
      .sort((a, b) => a.localeCompare(b));
  const result = { doubles: names((n) => n >= 2), blanks: names((n) => n === 0) };
  return result.doubles.length || result.blanks.length ? result : undefined;
}

/** Fetches gameweek `gw`'s fixtures (one small request) and finds its blanks and doubles. */
export async function fetchBlanksAndDoubles(
  gw: number,
  teams: FplTeam[],
): Promise<BlanksAndDoubles | undefined> {
  return findBlanksAndDoubles(await getFixtures(gw), teams, gw);
}

/**
 * The blank/double note for a reminder that's about to be sent, if that reminder gets one.
 * Only called once a reminder is actually due, so the fixtures request isn't made every tick.
 * Never throws: the reminder still goes out without the note if FPL is down.
 */
export async function loadBlanksAndDoubles(
  event: FplEvent,
  reminder: ReminderConfig,
  teams: FplTeam[] | undefined,
  fetchFn: typeof fetchBlanksAndDoubles = fetchBlanksAndDoubles,
): Promise<BlanksAndDoubles | undefined> {
  const { enabled, reminderKeys } = config.blanksAndDoubles;
  if (!enabled || !reminderKeys.includes(reminder.key) || !teams?.length) return undefined;
  try {
    return await fetchFn(event.id, teams);
  } catch (err) {
    console.error(`Skipping the blank/double note for GW${event.id}:`, err);
    return undefined;
  }
}
