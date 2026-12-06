// Turns data into Discord messages. Pure functions, so they're easy to test and preview.

import { CHIP_NAMES, config, type ReminderConfig } from "./config";
import { IS_COMPONENTS_V2, type Component, type DiscordMessage } from "./discord";
import type { BlanksAndDoubles } from "./fixtures";
import type { FplEvent } from "./fpl";
import { rankBy, type GameweekResults } from "./results";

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
