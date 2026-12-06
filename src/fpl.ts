// Minimal client for the public (unofficial) Fantasy Premier League API.

const BASE = "https://fantasy.premierleague.com/api";

async function get<T>(path: string): Promise<T> {
  const res = await fetch(BASE + path, {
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

/** The gameweek list from bootstrap-static (a ~2 MB payload, so callers cache it). */
export async function getEvents(): Promise<FplEvent[]> {
  const data = await get<{ events: FplEvent[] }>("/bootstrap-static/");
  return data.events.map((e) => ({
    id: e.id,
    name: e.name,
    deadline_time: e.deadline_time,
    finished: e.finished,
    data_checked: e.data_checked,
    average_entry_score: e.average_entry_score,
  }));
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
