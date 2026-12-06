// Minimal client for the public (unofficial) Fantasy Premier League API.

const BASE = "https://fantasy.premierleague.com/api";

async function get<T>(path: string, { timeoutMs }: { timeoutMs?: number } = {}): Promise<T> {
  const res = await fetch(BASE + path, {
    signal: timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined,
    headers: {
      // FPL rejects some requests without a browser-ish User-Agent.
      "User-Agent": "Mozilla/5.0 (compatible; fplbot/1.0)",
      Accept: "application/json",
    },
  });
  if (!res.ok) {
    throw new Error(`FPL ${path} responded ${res.status} ${res.statusText}`);
  }
  return (await res.json()) as T;
}

export interface FplEvent {
  id: number;
  name: string;
  /** ISO timestamp of the transfer deadline. */
  deadline_time: string;
  finished: boolean;
  /** True once FPL has finalised bonus points and league tables for this gameweek. */
  data_checked: boolean;
  average_entry_score: number;
}

export interface FplTeam {
  id: number;
  name: string;
  short_name: string;
}

/**
 * The gameweek list and Premier League teams from bootstrap-static, trimmed to the fields the
 * bot uses (the full payload is ~2 MB, so callers cache this).
 */
export async function getBootstrap(): Promise<{ events: FplEvent[]; teams: FplTeam[] }> {
  const data = await get<{ events: FplEvent[]; teams: FplTeam[] }>("/bootstrap-static/");
  return {
    events: data.events.map((e) => ({
      id: e.id,
      name: e.name,
      deadline_time: e.deadline_time,
      finished: e.finished,
      data_checked: e.data_checked,
      average_entry_score: e.average_entry_score,
    })),
    teams: data.teams.map((t) => ({ id: t.id, name: t.name, short_name: t.short_name })),
  };
}

export interface Fixture {
  /** Gameweek id, or null while the match is postponed or unscheduled. */
  event: number | null;
  team_h: number;
  team_a: number;
}

/** One gameweek's fixtures (a few KB). */
export async function getFixtures(gw: number): Promise<Fixture[]> {
  const data = await get<Fixture[]>(`/fixtures/?event=${gw}`, { timeoutMs: 5_000 });
  return data.map(({ event, team_h, team_a }) => ({ event, team_h, team_a }));
}

export interface EventStatus {
  status: { bonus_added: boolean; date: string; event: number; points: string }[];
  leagues: string;
}

/** Small endpoint that says whether bonus points and league tables are final. */
export function getEventStatus(): Promise<EventStatus> {
  return get<EventStatus>("/event-status/");
}

export interface LeagueEntry {
  entry: number;
  entry_name: string;
  player_name: string;
  rank: number;
  total: number;
}

export interface League {
  id: number;
  name: string;
  /** "c" for classic, "h" for head-to-head. */
  scoring: string;
  start_event: number;
  entries: LeagueEntry[];
}

interface StandingsPage {
  league: { id: number; name: string; scoring: string; start_event: number };
  standings: { has_next: boolean; page: number; results: LeagueEntry[] };
}

export async function getClassicLeague(leagueId: string | number): Promise<League> {
  const fetchPage = (page: number) =>
    get<StandingsPage>(`/leagues-classic/${leagueId}/standings/?page_standings=${page}`);

  const first = await fetchPage(1);
  const entries = [...first.standings.results];
  let data = first;
  while (data.standings.has_next) {
    data = await fetchPage(data.standings.page + 1);
    entries.push(...data.standings.results);
  }
  const { id, name, scoring, start_event } = first.league;
  return { id, name, scoring, start_event, entries };
}

export interface EntryHistoryRow {
  event: number;
  /** Gameweek points before transfer hits. */
  points: number;
  /** Season total, after transfer hits. */
  total_points: number;
  event_transfers_cost: number;
  points_on_bench: number;
}

export interface EntryHistory {
  current: EntryHistoryRow[];
  chips: { name: string; event: number }[];
}

export function getEntryHistory(entryId: number): Promise<EntryHistory> {
  return get<EntryHistory>(`/entry/${entryId}/history/`);
}
