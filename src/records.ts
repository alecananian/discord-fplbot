// Season-long streaks and records for the results card, worked out from each manager's gameweek
// history (which the results post already fetches). Pure functions, so they're easy to test.

import { config } from "./config";
import type { EntryHistory } from "./fpl";
import { rankBy, toManagerResult } from "./results";

export interface SeasonEntry {
  entryId: number;
  teamName: string;
  history: EntryHistory;
}

export interface SeasonData {
  /** First gameweek the league counts. */
  leagueStart: number;
  entries: SeasonEntry[];
}

export type Highlight =
  /** Highest/lowest gameweek score by anyone this season, beaten or equalled. */
  | { kind: "leagueHigh" | "leagueLow"; teams: string[]; points: number; previous: number; equalled: boolean }
  /** Top of the table: weeks in a row, and weeks in 1st all season. */
  | { kind: "leader"; team: string; streak: number; weeksOnTop: number }
  | { kind: "lastPlace" | "topScorer" | "lowestScorer"; team: string; streak: number }
  | { kind: "personalBest" | "personalWorst"; teams: { team: string; points: number }[] };

export interface RecordsOptions {
  /** Streaks are mentioned from this many weeks up. */
  minStreak: number;
  /** League records and personal bests/worsts need this many earlier league gameweeks to compare against. */
  minEarlierGameweeks: number;
  /** The leader's total weeks in 1st are mentioned once they reach this. */
  minWeeksOnTop: number;
}

/** Who was where in one gameweek. Sets hold entry ids; ties are shared. */
interface Week {
  scores: Map<number, number>;
  leaders: Set<number>;
  last: Set<number>;
  topScorers: Set<number>;
  lowestScorers: Set<number>;
}

/**
 * Notable streaks and records as of gameweek `gw`, most interesting first. Empty when nothing
 * stands out. League positions for past gameweeks are re-ranked from each gameweek's totals.
 */
export function seasonHighlights(
  season: SeasonData,
  gw: number,
  opts: RecordsOptions = config.records,
): Highlight[] {
  const { leagueStart, entries } = season;
  const teamName = new Map(entries.map((e) => [e.entryId, e.teamName]));
  const names = (ids: Iterable<number>) => [...ids].map((id) => teamName.get(id)!);

  const weeks: Week[] = [];
  for (let g = leagueStart; g <= gw; g++) {
    const rows = entries.flatMap((e) => {
      const r = toManagerResult(e.history, g, leagueStart);
      return r ? [{ id: e.entryId, gwPoints: r.gwPoints, total: r.total }] : [];
    });
    const [leaders, last] = extremes(rows, (r) => r.total);
    const [topScorers, lowestScorers] = extremes(rows, (r) => r.gwPoints);
    weeks.push({ scores: new Map(rows.map((r) => [r.id, r.gwPoints])), leaders, last, topScorers, lowestScorers });
  }

  const current = weeks.at(-1);
  if (!current || current.scores.size === 0) return [];
  const earlier = weeks.slice(0, -1);
  const streak = (id: number, pick: (w: Week) => Set<number>) => {
    let n = 0;
    for (let i = weeks.length - 1; i >= 0 && pick(weeks[i]!).has(id); i--) n++;
    return n;
  };

  const highlights: Highlight[] = [];
  const recordHolders = new Set<number>();

  // League records: this gameweek's best/worst score against every earlier one.
  if (earlier.length >= opts.minEarlierGameweeks) {
    const before = earlier.flatMap((w) => [...w.scores.values()]);
    const scores = [...current.scores];
    for (const [kind, pick] of [
      ["leagueHigh", Math.max],
      ["leagueLow", Math.min],
    ] as const) {
      if (!before.length) continue;
      const points = pick(...scores.map(([, p]) => p));
      const previous = pick(...before);
      if (pick(points, previous) !== points) continue;
      const ids = scores.filter(([, p]) => p === points).map(([id]) => id);
      ids.forEach((id) => recordHolders.add(id));
      highlights.push({ kind, teams: names(ids), points, previous, equalled: points === previous });
    }
  }

  // Table position streaks.
  for (const id of current.leaders) {
    const s = streak(id, (w) => w.leaders);
    const weeksOnTop = weeks.filter((w) => w.leaders.has(id)).length;
    if (s >= opts.minStreak || weeksOnTop >= opts.minWeeksOnTop) {
      highlights.push({ kind: "leader", team: teamName.get(id)!, streak: s, weeksOnTop });
    }
  }
  for (const [kind, pick] of [
    ["lastPlace", (w: Week) => w.last],
    ["topScorer", (w: Week) => w.topScorers],
    ["lowestScorer", (w: Week) => w.lowestScorers],
  ] as const) {
    for (const id of pick(current)) {
      const s = streak(id, pick);
      if (s >= opts.minStreak) highlights.push({ kind, team: teamName.get(id)!, streak: s });
    }
  }

  // Personal bests and worsts, skipping anyone already named for a league record. A personal worst
  // that still beat the league average (or a best below it) says more about the week, so skip those too.
  const average = [...current.scores.values()].reduce((a, b) => a + b, 0) / current.scores.size;
  const bests: { team: string; points: number }[] = [];
  const worsts: { team: string; points: number }[] = [];
  for (const [id, points] of current.scores) {
    if (recordHolders.has(id)) continue;
    const mine = earlier.flatMap((w) => (w.scores.has(id) ? [w.scores.get(id)!] : []));
    if (mine.length < opts.minEarlierGameweeks) continue;
    if (points > Math.max(...mine) && points > average) bests.push({ team: teamName.get(id)!, points });
    if (points < Math.min(...mine) && points < average) worsts.push({ team: teamName.get(id)!, points });
  }
  const byPoints = (a: { points: number }, b: { points: number }) => b.points - a.points;
  if (bests.length) highlights.push({ kind: "personalBest", teams: bests.sort(byPoints) });
  if (worsts.length) highlights.push({ kind: "personalWorst", teams: worsts.sort(byPoints).reverse() });

  return highlights;
}

/** Ids ranked first and ranked last (last only when there's more than one manager). */
function extremes<T extends { id: number }>(rows: T[], value: (r: T) => number): [Set<number>, Set<number>] {
  const ranked = rankBy(rows, value);
  const lastRank = ranked.at(-1)?.rank;
  return [
    new Set(ranked.filter((r) => r.rank === 1).map((r) => r.item.id)),
    new Set(rows.length > 1 ? ranked.filter((r) => r.rank === lastRank).map((r) => r.item.id) : []),
  ];
}

/** 1st, 2nd, 3rd, 4th, 11th, 21st… */
export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}
