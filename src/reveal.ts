// Gathers everything the post-deadline "reveal" needs: each manager's captain, chip and transfers.

import {
  FplHttpError,
  getClassicLeague,
  getEntryPicks,
  getEntryTransfers,
  getPlayerNames,
  type EntryPicks,
  type FplEvent,
  type Transfer,
} from "./fpl";

export interface ManagerReveal {
  entryId: number;
  teamName: string;
  managerName: string;
  captain: string;
  viceCaptain: string;
  /** Chip played this gameweek (FPL's internal name), if any. */
  chip: string | null;
  /** Players sold and bought this gameweek, oldest transfer first. `out[i]` was swapped for `in[i]`. */
  transfersOut: string[];
  transfersIn: string[];
  /** Points deducted for extra transfers (4 per transfer over the free ones). */
  hitCost: number;
}

export interface GameweekReveal {
  gw: number;
  eventName: string;
  /** In league standings order. */
  managers: ManagerReveal[];
}

/** Picks and transfers for one manager, as fetched from FPL. */
export interface RawManager {
  entryId: number;
  teamName: string;
  managerName: string;
  picks: EntryPicks;
  transfers: Transfer[];
}

/**
 * Fetches the reveal for gameweek `event`, or returns null if FPL hasn't finished processing the
 * deadline yet (it 404s or 503s for a while afterwards). Never returns partial data.
 *
 * Requests: 1 standings page + 2 per manager + 1 bootstrap-static, the last only once the rest is ready.
 */
export async function fetchGameweekReveal(
  leagueId: string,
  event: FplEvent,
): Promise<GameweekReveal | null> {
  let raw: RawManager[];
  try {
    const league = await getClassicLeague(leagueId);
    // Picks first: they're the endpoint that stays unavailable until FPL has processed the deadline.
    const picks = await Promise.all(league.entries.map((e) => getEntryPicks(e.entry, event.id)));
    const transfers = await Promise.all(league.entries.map((e) => getEntryTransfers(e.entry)));
    raw = league.entries.map((e, i) => ({
      entryId: e.entry,
      teamName: e.entry_name,
      managerName: e.player_name,
      picks: picks[i]!,
      transfers: transfers[i]!,
    }));
  } catch (err) {
    if (isNotReady(err)) {
      console.log(`GW${event.id} reveal: ${(err as Error).message}; FPL is probably still updating`);
      return null;
    }
    throw err;
  }

  const notReady = raw.find((m) => !isManagerReady(m, event.id));
  if (notReady) {
    console.log(`GW${event.id} reveal: data for entry ${notReady.entryId} isn't consistent yet`);
    return null;
  }

  const names = await getPlayerNames(playerIds(raw, event.id));
  return buildReveal(raw, event, (id) => names.get(id) ?? `#${id}`);
}

/** FPL answers 404 before a gameweek's picks are public and 5xx while "the game is being updated". */
function isNotReady(err: unknown): boolean {
  return err instanceof FplHttpError && (err.status === 404 || err.status >= 500);
}

/**
 * Checks that a manager's data is for this gameweek and that their transfer list agrees with
 * their gameweek summary, so a half-updated FPL doesn't produce a wrong reveal.
 */
export function isManagerReady(m: RawManager, gw: number): boolean {
  const history = m.picks.entry_history;
  if (history?.event !== gw || !m.picks.picks?.some((p) => p.is_captain)) return false;
  // Wildcard and Free Hit transfers are listed but FPL doesn't count them in event_transfers.
  if (m.picks.active_chip === "wildcard" || m.picks.active_chip === "freehit") return true;
  return m.transfers.filter((t) => t.event === gw).length === history.event_transfers;
}

function playerIds(raw: RawManager[], gw: number): Set<number> {
  const ids = new Set<number>();
  for (const m of raw) {
    for (const p of m.picks.picks) if (p.is_captain || p.is_vice_captain) ids.add(p.element);
    for (const t of m.transfers) {
      if (t.event === gw) ids.add(t.element_in).add(t.element_out);
    }
  }
  return ids;
}

export function buildReveal(
  raw: RawManager[],
  event: Pick<FplEvent, "id" | "name">,
  name: (playerId: number) => string,
): GameweekReveal {
  const managers = raw.map((m): ManagerReveal => {
    const captain = m.picks.picks.find((p) => p.is_captain);
    const vice = m.picks.picks.find((p) => p.is_vice_captain);
    const transfers = m.transfers
      .filter((t) => t.event === event.id)
      .sort((a, b) => a.time.localeCompare(b.time));
    return {
      entryId: m.entryId,
      teamName: m.teamName,
      managerName: m.managerName,
      captain: captain ? name(captain.element) : "?",
      viceCaptain: vice ? name(vice.element) : "?",
      chip: m.picks.active_chip,
      transfersOut: transfers.map((t) => name(t.element_out)),
      transfersIn: transfers.map((t) => name(t.element_in)),
      hitCost: m.picks.entry_history.event_transfers_cost,
    };
  });
  return { gw: event.id, eventName: event.name, managers };
}
