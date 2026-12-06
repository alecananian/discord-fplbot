// Turns data into Discord messages. Pure functions, so they're easy to test and preview.

import { CHIP_NAMES, config, type ReminderConfig } from "./config";
import { IS_COMPONENTS_V2, type Component, type DiscordMessage } from "./discord";
import type { BlanksAndDoubles } from "./fixtures";
import type { FplEvent } from "./fpl";
import { ordinal, seasonHighlights, type Highlight } from "./records";
import { rankBy, type GameweekResults } from "./results";
import type { GameweekReveal, ManagerReveal } from "./reveal";

/** Escapes characters Discord treats as markdown, so team names render literally. */
export function escapeMarkdown(text: string): string {
  return text.replace(/([\\*_~`|>#\[\]()-])/g, "\\$1");
}

export function renderReminder(
  event: FplEvent,
  reminder: ReminderConfig,
  roleId: string,
  { ping = true, blanksAndDoubles }: { ping?: boolean; blanksAndDoubles?: BlanksAndDoubles } = {},
): DiscordMessage {
  const unix = Math.floor(Date.parse(event.deadline_time) / 1000);
  const lines = [
    `<@&${roleId}> ${reminder.emoji} **${event.name}** deadline is in ${reminder.hoursBefore} hours: ` +
      `<t:${unix}:F> (<t:${unix}:R>). ${reminder.callToAction}`,
  ];
  if (blanksAndDoubles) lines.push(...renderBlanksAndDoubles(blanksAndDoubles));
  return {
    content: lines.join("\n"),
    allowed_mentions: { parse: [], roles: ping ? [roleId] : [] },
  };
}

function renderBlanksAndDoubles({ doubles, blanks }: BlanksAndDoubles): string[] {
  const c = config.blanksAndDoubles;
  const line = (emoji: string, label: string, teams: string[], verb: string, hint: string) =>
    `${emoji} ${label}: ${joinNames(teams.map(escapeMarkdown))} ${verb}.${hint ? ` ${hint}` : ""}`;
  const lines: string[] = [];
  if (doubles.length) lines.push(line(c.doubleEmoji, "Double gameweek", doubles, "play twice", c.doubleHint));
  if (blanks.length) lines.push(line(c.blankEmoji, "Blank gameweek", blanks, "don't play", c.blankHint));
  return lines;
}

const MEDALS = ["🥇", "🥈", "🥉"];

export function renderResults(results: GameweekResults): DiscordMessage {
  const { managers } = results;
  const name = (m: { teamName: string }) => escapeMarkdown(m.teamName);
  const sections: string[] = [];

  // Averages
  const leagueAverage = managers.length
    ? Math.round(managers.reduce((sum, m) => sum + m.gwPoints, 0) / managers.length)
    : 0;
  sections.push(
    `The global average was *${results.globalAverage}* points. ` +
      `Your league's average was *${leagueAverage}* points.`,
  );

  // Top 3 this gameweek
  const gwRanking = rankBy(managers, (m) => m.gwPoints);
  const podium = gwRanking
    .filter(({ rank }) => rank <= 3)
    .map(({ item, rank }) => `${MEDALS[rank - 1]} ${name(item)} - ${item.gwPoints}`);
  sections.push(`### Gameweek ${results.gw}\n${podium.join("\n")}`);

  // Overall standings with movement
  const standings = rankBy(managers, (m) => m.total);
  const prevRanks = new Map(
    rankBy(
      managers.filter((m) => m.prevTotal !== null),
      (m) => m.prevTotal!,
    ).map(({ item, rank }) => [item.entryId, rank]),
  );
  const lastRank = standings.at(-1)?.rank;
  const hasTies = new Set(standings.map((s) => s.rank)).size !== standings.length;
  const lines = standings.map(({ item, rank }) => {
    // Discord renumbers markdown lists, which would hide ties, so escape the dot when there are ties.
    let line = `${rank}${hasTies ? "\\." : "."} ${name(item)} - ${item.total}`;
    const prev = prevRanks.get(item.entryId);
    if (!results.isFirstLeagueGw && prev !== undefined && prev !== rank) {
      line += prev > rank ? ` 📈 (+${prev - rank})` : ` 📉 (-${rank - prev})`;
    }
    if (standings.length > 1 && rank === lastRank) line += " 💩";
    return line;
  });
  sections.push(`### Standings\n${lines.join("\n")}`);

  // Chips
  if (config.results.showChips) {
    const chipLines = managers
      .filter((m) => m.chip)
      .map((m) => `${name(m)} - ${CHIP_NAMES[m.chip!] ?? m.chip}`);
    if (chipLines.length) sections.push(`### 🃏 Chips played\n${chipLines.join("\n")}`);
  }

  // Most points left on the bench (Bench Boost players don't count; their bench scored).
  if (config.results.showBenchPoints) {
    const benchers = managers.filter((m) => m.chip !== "bboost");
    const most = Math.max(0, ...benchers.map((m) => m.benchPoints));
    if (most > 0) {
      const who = joinNames(benchers.filter((m) => m.benchPoints === most).map(name));
      sections.push(`### 🪑 Bench warmer\n${who} left *${most}* points on the bench.`);
    }
  }

  // Lowest score this gameweek
  if (managers.length > 1) {
    const lowest = Math.min(...managers.map((m) => m.gwPoints));
    const who = joinNames(managers.filter((m) => m.gwPoints === lowest).map(name));
    sections.push(
      `### ℹ️ ${config.results.lastPlaceTitle}\n💩 ${who} only got ${lowest} points. Wow.`,
    );
  }

  // Streaks and records from the season so far
  if (config.records.enabled && results.season) {
    const lines = seasonHighlights(results.season, results.gw).map(renderHighlight);
    if (lines.length) sections.push(`### 📊 Streaks and records\n${lines.join("\n")}`);
  }

  const components: Component[] = [{ type: 10, content: "## ℹ️ Gameweek finished!" }];
  for (const content of sections) {
    components.push({ type: 14, divider: true, spacing: 1 }, { type: 10, content });
  }

  return {
    flags: IS_COMPONENTS_V2,
    components: [{ type: 17, accent_color: config.results.accentColor, components }],
    allowed_mentions: { parse: [] },
  };
}

export function renderHighlight(h: Highlight): string {
  const team = escapeMarkdown;
  switch (h.kind) {
    case "leagueHigh":
      return h.equalled
        ? `🚀 ${joinNames(h.teams.map(team))} equalled the league record of *${h.points}* in a gameweek.`
        : `🚀 New league record! ${joinNames(h.teams.map(team))} scored *${h.points}*, the most in a gameweek this season (old record ${h.previous}).`;
    case "leagueLow":
      return h.equalled
        ? `🪦 ${joinNames(h.teams.map(team))} equalled the season low of *${h.points}*.`
        : `🪦 New season low. ${joinNames(h.teams.map(team))} managed just *${h.points}*, the worst gameweek this season (old low ${h.previous}).`;
    case "leader": {
      const inAll = h.weeksOnTop > h.streak && h.weeksOnTop >= config.records.minWeeksOnTop;
      return h.streak >= config.records.minStreak
        ? `👑 ${team(h.team)}: ${ordinal(h.streak)} week in a row on top${inAll ? ` (${h.weeksOnTop} weeks in 1st this season)` : ""}.`
        : `👑 ${team(h.team)} is back on top, their ${ordinal(h.weeksOnTop)} week in 1st this season.`;
    }
    case "lastPlace":
      return `💩 ${team(h.team)}: ${ordinal(h.streak)} week running in last place.`;
    case "topScorer":
      return `🔥 ${team(h.team)}: top gameweek scorer ${h.streak} weeks running.`;
    case "lowestScorer":
      return `🧊 ${team(h.team)}: lowest gameweek score ${h.streak} weeks running.`;
    case "personalBest":
      return `⭐ Best gameweek of the season for ${joinNames(h.teams.map((t) => `${team(t.team)} (${t.points})`))}.`;
    case "personalWorst":
      return `📉 Worst gameweek of the season for ${joinNames(h.teams.map((t) => `${team(t.team)} (${t.points})`))}.`;
  }
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** Plain-text version of a message, for logs and previews. */
export function messageToText(message: DiscordMessage): string {
  const parts: string[] = [];
  if (message.content) parts.push(message.content);
  const walk = (components: Component[]) => {
    for (const c of components) {
      if (c.type === 10) parts.push(c.content);
      else if (c.type === 14) parts.push("────────────");
      else walk(c.components);
    }
  };
  walk(message.components ?? []);
  return parts.join("\n");
}

export function renderReveal(reveal: GameweekReveal): DiscordMessage {
  const { managers } = reveal;
  const team = (m: ManagerReveal) => `**${escapeMarkdown(m.teamName)}**`;
  const player = escapeMarkdown;
  const blocks = [`## ${config.reveal.title.replace("{gw}", reveal.eventName)}`];

  const summary = [captainHeadline(managers), ...differentialLines(managers), transferTrends(managers)]
    .filter(Boolean)
    .join("\n");
  if (summary) blocks.push(summary);

  for (const m of managers) {
    const lines = [team(m)];
    let captain = `©️ ${player(m.captain)}`;
    if (config.reveal.showViceCaptain) captain += ` (VC ${player(m.viceCaptain)})`;
    lines.push(captain);
    if (m.chip) lines.push(`🃏 ${CHIP_NAMES[m.chip] ?? m.chip}`);
    if (m.transfersIn.length) {
      const hit = m.hitCost > 0 ? ` (-${m.hitCost})` : "";
      lines.push(`🔁 ${m.transfersOut.map(player).join(", ")} ➜ ${m.transfersIn.map(player).join(", ")}${hit}`);
    } else {
      lines.push("🔁 No transfers");
    }
    blocks.push(lines.join("\n"));
  }

  const components: Component[] = [{ type: 10, content: blocks[0]! }];
  for (const content of blocks.slice(1)) {
    components.push({ type: 14, divider: true, spacing: 1 }, { type: 10, content });
  }
  return {
    flags: IS_COMPONENTS_V2,
    components: [{ type: 17, accent_color: config.reveal.accentColor, components }],
    allowed_mentions: { parse: [] },
  };
}

/** Captains grouped by player, most popular first (ties keep league order). */
function captainGroups(managers: ManagerReveal[]): { captain: string; managers: ManagerReveal[] }[] {
  const groups = new Map<string, ManagerReveal[]>();
  for (const m of managers) groups.set(m.captain, [...(groups.get(m.captain) ?? []), m]);
  return [...groups].map(([captain, ms]) => ({ captain, managers: ms })).sort((a, b) => b.managers.length - a.managers.length);
}

function captainHeadline(managers: ManagerReveal[]): string {
  const groups = captainGroups(managers);
  const top = groups[0];
  if (!top || managers.length < 2) return "";
  const n = managers.length;
  const name = (c: string) => `**${escapeMarkdown(c)}**`;
  if (top.managers.length === n) return `👑 All ${n} went ${name(top.captain)}.`;
  if (top.managers.length === 1) return `👑 ${n} managers, ${n} different captains.`;
  const tied = groups.filter((g) => g.managers.length === top.managers.length);
  if (tied.length > 1) {
    return `👑 Split vote: ${joinNames(tied.map((g) => name(g.captain)))} got ${top.managers.length} each.`;
  }
  return `👑 ${top.managers.length} of ${n} went ${name(top.captain)}.`;
}

/** Managers who captained someone nobody else did, when there was a popular pick to differ from. */
function differentialLines(managers: ManagerReveal[]): string[] {
  const groups = captainGroups(managers);
  if ((groups[0]?.managers.length ?? 0) < 2) return [];
  const loners = groups.filter((g) => g.managers.length === 1);
  if (loners.length === 0) return [];
  const team = (g: (typeof loners)[number]) => `**${escapeMarkdown(g.managers[0]!.teamName)}**`;
  if (loners.length === 1) {
    return [`🎲 Lone differential: ${team(loners[0]!)} went ${escapeMarkdown(loners[0]!.captain)}.`];
  }
  return [`🎲 Differentials: ${loners.map((g) => `${team(g)} (${escapeMarkdown(g.captain)})`).join(", ")}`];
}

/** The most bought and sold players, when at least two managers made the same move. */
function transferTrends(managers: ManagerReveal[]): string {
  const most = (pick: (m: ManagerReveal) => string[]) => {
    const counts = new Map<string, number>();
    for (const m of managers) for (const p of new Set(pick(m))) counts.set(p, (counts.get(p) ?? 0) + 1);
    const max = Math.max(0, ...counts.values());
    if (max < 2) return null;
    const names = [...counts].filter(([, c]) => c === max).map(([p]) => escapeMarkdown(p));
    return `${joinNames(names)} (${max})`;
  };
  const bought = most((m) => m.transfersIn);
  const sold = most((m) => m.transfersOut);
  return [bought && `📥 Most bought: ${bought}`, sold && `📤 Most sold: ${sold}`].filter(Boolean).join(" · ");
}
