// Gathers everything the end-of-gameweek post needs from the FPL API.

import { getClassicLeague, getEntryHistory, type EntryHistory, type FplEvent } from "./fpl";
import type { SeasonData } from "./records";

export interface ManagerResult {
  entryId: number;
  teamName: string;
  managerName: string;
  /** Gameweek points after transfer hits, as shown in league tables. */
  gwPoints: number;
  /** League total after this gameweek. */
  total: number;
  /** League total before this gameweek, or null if they weren't in the league yet. */
  prevTotal: number | null;
  /** Chip played this gameweek (FPL's internal name), if any. */
  chip: string | null;
  benchPoints: number;
}

export interface GameweekResults {
  gw: number;
  leagueName: string;
  globalAverage: number;
  /** True when this is the league's first gameweek, so there's no movement to show. */
  isFirstLeagueGw: boolean;
  managers: ManagerResult[];
  /** Every member's season history, for the streaks and records section. */
  season?: SeasonData;
}

export async function fetchGameweekResults(
  leagueId: string,
  event: FplEvent,
): Promise<GameweekResults> {
  const league = await getClassicLeague(leagueId);
  if (league.scoring !== "c") {
    throw new Error(`League ${leagueId} is not a classic league; only classic leagues are supported`);
  }
  const histories = await Promise.all(league.entries.map((e) => getEntryHistory(e.entry)));

  const managers: ManagerResult[] = [];
  league.entries.forEach((entry, i) => {
    const result = toManagerResult(histories[i]!, event.id, league.start_event);
    if (result) {
      managers.push({ entryId: entry.entry, teamName: entry.entry_name, managerName: entry.player_name, ...result });
    }
  });

  return {
    gw: event.id,
    leagueName: league.name,
    globalAverage: event.average_entry_score,
    isFirstLeagueGw: event.id <= league.start_event,
    managers,
    season: {
      leagueStart: league.start_event,
      entries: league.entries.map((e, i) => ({ entryId: e.entry, teamName: e.entry_name, history: histories[i]! })),
    },
  };
}

/**
 * Works out one manager's numbers for gameweek `gw` from their season history.
 * Classic leagues that start mid-season only count points from `leagueStart` on.
 */
export function toManagerResult(
  history: EntryHistory,
  gw: number,
  leagueStart: number,
): Omit<ManagerResult, "entryId" | "teamName" | "managerName"> | null {
  const row = history.current.find((r) => r.event === gw);
  if (!row) return null;

  const totalBefore = (event: number) =>
    history.current.filter((r) => r.event < event).at(-1)?.total_points ?? 0;
  const baseline = totalBefore(leagueStart);
  const earlierRows = history.current.filter((r) => r.event < gw && r.event >= leagueStart);

  return {
    gwPoints: row.points - row.event_transfers_cost,
    total: row.total_points - baseline,
    prevTotal: earlierRows.length > 0 ? totalBefore(gw) - baseline : null,
    chip: history.chips.find((c) => c.event === gw)?.name ?? null,
    benchPoints: row.points_on_bench,
  };
}

/** Standard competition ranking: equal values share a rank ("1, 2, 2, 4"). Highest first. */
export function rankBy<T>(items: T[], value: (item: T) => number): { item: T; rank: number }[] {
  const sorted = [...items].sort((a, b) => value(b) - value(a));
  let rank = 0;
  return sorted.map((item, i) => {
    if (i === 0 || value(item) !== value(sorted[i - 1]!)) rank = i + 1;
    return { item, rank };
  });
}
