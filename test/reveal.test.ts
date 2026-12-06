import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import type { EntryPicks, FplEvent, Transfer } from "../src/fpl";
import { messageToText, renderReveal } from "../src/messages";
import { buildReveal, isManagerReady, type GameweekReveal, type ManagerReveal, type RawManager } from "../src/reveal";
import { dueReveal, postReveal } from "../src/scheduler";

const MIN = 60_000;
const HOUR = 60 * MIN;
const deadline = Date.parse("2026-12-12T13:30:00Z");
const ev = (id: number, deadlineMs: number): FplEvent => ({
  id,
  name: `Gameweek ${id}`,
  deadline_time: new Date(deadlineMs).toISOString(),
  finished: false,
  data_checked: false,
  average_entry_score: 0,
});
const events = [ev(14, deadline - 7 * 24 * HOUR), ev(15, deadline), ev(16, deadline + 7 * 24 * HOUR)];
const revealConfig = { enabled: true, delayMinutes: 30, giveUpAfterHours: 12 };

describe("dueReveal", () => {
  it("waits for the delay after the deadline", () => {
    expect(dueReveal(events, deadline + 29 * MIN, 14, revealConfig)).toBeUndefined();
    expect(dueReveal(events, deadline + 30 * MIN, 14, revealConfig)?.id).toBe(15);
  });
  it("skips a gameweek that was already posted", () => {
    expect(dueReveal(events, deadline + HOUR, 15, revealConfig)).toBeUndefined();
  });
  it("posts on a first run shortly after the deadline", () => {
    expect(dueReveal(events, deadline + HOUR, null, revealConfig)?.id).toBe(15);
  });
  it("gives up after the window, so a fresh deploy doesn't post an old reveal", () => {
    expect(dueReveal(events, deadline + 13 * HOUR, null, revealConfig)).toBeUndefined();
    expect(dueReveal(events, deadline + 13 * HOUR, 14, revealConfig)).toBeUndefined();
  });
  it("does nothing when disabled", () => {
    expect(dueReveal(events, deadline + HOUR, 14, { ...revealConfig, enabled: false })).toBeUndefined();
  });
});

const picks = (gw: number, captain: number, vice: number, extra: Partial<EntryPicks> = {}): EntryPicks => ({
  active_chip: null,
  picks: [
    { element: captain, multiplier: 2, is_captain: true, is_vice_captain: false },
    { element: vice, multiplier: 1, is_captain: false, is_vice_captain: true },
  ],
  entry_history: { event: gw, event_transfers: 0, event_transfers_cost: 0 },
  ...extra,
});
const transfer = (event: number, out: number, inn: number, time = "2026-12-11T10:00:00Z"): Transfer => ({
  event,
  element_out: out,
  element_in: inn,
  time,
});
const raw = (entryId: number, p: EntryPicks, transfers: Transfer[] = []): RawManager => ({
  entryId,
  teamName: `Team ${entryId}`,
  managerName: "x",
  picks: p,
  transfers,
});

describe("isManagerReady", () => {
  const history = (event_transfers: number) => ({ event: 15, event_transfers, event_transfers_cost: 0 });
  it("needs picks for this gameweek", () => {
    expect(isManagerReady(raw(1, picks(14, 1, 2)), 15)).toBe(false);
    expect(isManagerReady(raw(1, picks(15, 1, 2)), 15)).toBe(true);
  });
  it("needs the transfer list to match the gameweek summary", () => {
    const t = [transfer(15, 3, 4), transfer(14, 5, 6)];
    expect(isManagerReady(raw(1, picks(15, 1, 2, { entry_history: history(1) }), t), 15)).toBe(true);
    expect(isManagerReady(raw(1, picks(15, 1, 2, { entry_history: history(2) }), t), 15)).toBe(false);
  });
  it("doesn't expect wildcard transfers to be counted", () => {
    const p = picks(15, 1, 2, { active_chip: "wildcard", entry_history: history(0) });
    expect(isManagerReady(raw(1, p, [transfer(15, 3, 4), transfer(15, 5, 6)]), 15)).toBe(true);
  });
});

describe("buildReveal", () => {
  it("picks out captains and this gameweek's transfers, oldest first", () => {
    const names = new Map([[1, "Haaland"], [2, "Salah"], [3, "Isak"], [4, "Watkins"], [5, "Saka"], [6, "Mbeumo"]]);
    const p = picks(15, 1, 2, {
      active_chip: "3xc",
      entry_history: { event: 15, event_transfers: 2, event_transfers_cost: 4 },
    });
    const t = [transfer(15, 5, 6, "2026-12-11T12:00:00Z"), transfer(15, 3, 4, "2026-12-10T12:00:00Z"), transfer(14, 1, 2)];
    const reveal = buildReveal([raw(7, p, t)], ev(15, deadline), (id) => names.get(id)!);
    expect(reveal).toEqual({
      gw: 15,
      eventName: "Gameweek 15",
      managers: [
        {
          entryId: 7,
          teamName: "Team 7",
          managerName: "x",
          captain: "Haaland",
          viceCaptain: "Salah",
          chip: "3xc",
          transfersOut: ["Isak", "Saka"],
          transfersIn: ["Watkins", "Mbeumo"],
          hitCost: 4,
        },
      ],
    });
  });
});

const manager = (teamName: string, captain: string, extra: Partial<ManagerReveal> = {}): ManagerReveal => ({
  entryId: 1,
  teamName,
  managerName: "x",
  captain,
  viceCaptain: "Salah",
  chip: null,
  transfersOut: [],
  transfersIn: [],
  hitCost: 0,
  ...extra,
});
const revealOf = (managers: ManagerReveal[]): GameweekReveal => ({ gw: 15, eventName: "Gameweek 15", managers });

describe("renderReveal", () => {
  it("renders the summary and every manager", () => {
    const message = renderReveal(
      revealOf([
        manager("FC Courtrai", "Haaland", { chip: "3xc" }),
        manager("Set_Piece FC", "Haaland", {
          transfersOut: ["Isak", "Saka"],
          transfersIn: ["Watkins", "Mbeumo"],
          hitCost: 4,
        }),
        manager("The Chazwazzers", "Palmer", { transfersOut: ["Saka"], transfersIn: ["Mbeumo"] }),
        manager("Throwing Schade FC", "Haaland", { chip: "wildcard" }),
      ]),
    );
    expect(message.allowed_mentions).toEqual({ parse: [] });
    expect(message.components?.[0]).toMatchObject({ type: 17, accent_color: 0x00ff87 });
    expect(messageToText(message)).toMatchInlineSnapshot(`
      "## 🔓 Gameweek 15: the teams are in
      ────────────
      👑 3 of 4 went **Haaland**.
      🎲 Lone differential: **The Chazwazzers** went Palmer.
      📥 Most bought: Mbeumo (2) · 📤 Most sold: Saka (2)
      ────────────
      **FC Courtrai**
      ©️ Haaland (VC Salah)
      🃏 Triple Captain
      🔁 No transfers
      ────────────
      **Set\\_Piece FC**
      ©️ Haaland (VC Salah)
      🔁 Isak, Saka ➜ Watkins, Mbeumo (-4)
      ────────────
      **The Chazwazzers**
      ©️ Palmer (VC Salah)
      🔁 Saka ➜ Mbeumo
      ────────────
      **Throwing Schade FC**
      ©️ Haaland (VC Salah)
      🃏 Wildcard
      🔁 No transfers"
    `);
  });

  const headline = (captains: string[]) =>
    messageToText(renderReveal(revealOf(captains.map((c, i) => manager(`T${i}`, c))))).split("\n")[2];

  it("words the captain summary for each kind of split", () => {
    expect(headline(["Haaland", "Haaland", "Haaland"])).toBe("👑 All 3 went **Haaland**.");
    expect(headline(["Haaland", "Salah", "Palmer"])).toBe("👑 3 managers, 3 different captains.");
    expect(headline(["Haaland", "Salah", "Haaland", "Salah"])).toBe("👑 Split vote: **Haaland** and **Salah** got 2 each.");
  });

  it("lists several differentials together", () => {
    const text = messageToText(
      renderReveal(revealOf([manager("A", "Haaland"), manager("B", "Haaland"), manager("C", "Salah"), manager("D", "Palmer")])),
    );
    expect(text).toContain("🎲 Differentials: **C** (Salah), **D** (Palmer)");
  });
});

describe("postReveal", () => {
  const LEAGUE = "123";
  let kv: Map<string, string>;
  let posted: unknown[];
  let picksStatus: number;
  let env: Env;

  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

  beforeEach(() => {
    kv = new Map();
    posted = [];
    picksStatus = 200;
    env = {
      STATE: {
        get: async (key: string) => kv.get(key) ?? null,
        put: async (key: string, value: string) => void kv.set(key, value),
      } as unknown as KVNamespace,
      DISCORD_BOT_TOKEN: "token",
      DISCORD_CHANNEL_ID: "chan",
      DISCORD_ROLE_ID: "role",
      FPL_LEAGUE_ID: LEAGUE,
    };
    vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("discord.com")) {
        posted.push(JSON.parse(String(init?.body)));
        return json({ id: "1" });
      }
      if (url.includes(`/leagues-classic/${LEAGUE}/standings/`)) {
        return json({
          league: { id: 123, name: "L", scoring: "c", start_event: 1 },
          standings: {
            has_next: false,
            page: 1,
            results: [1, 2].map((entry) => ({ entry, entry_name: `Team ${entry}`, player_name: "x", rank: entry, total: 0 })),
          },
        });
      }
      if (url.includes("/event/15/picks/")) {
        return picksStatus === 200 ? json(picks(15, 10, 11)) : json({ detail: "Not found." }, picksStatus);
      }
      if (url.includes("/transfers/")) return json([]);
      if (url.includes("/bootstrap-static/")) {
        return json({ elements: [{ id: 10, web_name: "Haaland" }, { id: 11, web_name: "Salah" }, { id: 99, web_name: "Unused" }] });
      }
      throw new Error(`unexpected fetch ${url}`);
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("posts once per gameweek and records it", async () => {
    kv.set("reveal:last-gw", "14");
    await postReveal(env, events, deadline + 40 * MIN);
    expect(posted).toHaveLength(1);
    expect(messageToText(posted[0] as never)).toContain("👑 All 2 went **Haaland**.");
    expect(kv.get("reveal:last-gw")).toBe("15");

    await postReveal(env, events, deadline + 45 * MIN);
    expect(posted).toHaveLength(1);
  });

  it("retries on a later tick while FPL is still updating", async () => {
    picksStatus = 503;
    await postReveal(env, events, deadline + 30 * MIN);
    picksStatus = 404;
    await postReveal(env, events, deadline + 35 * MIN);
    expect(posted).toHaveLength(0);
    expect(kv.has("reveal:last-gw")).toBe(false);

    picksStatus = 200;
    await postReveal(env, events, deadline + 40 * MIN);
    expect(posted).toHaveLength(1);
  });

  it("doesn't touch FPL before the delay or after giving up", async () => {
    await postReveal(env, events, deadline + 10 * MIN);
    await postReveal(env, events, deadline + 20 * HOUR);
    expect(posted).toHaveLength(0);
    expect(kv.size).toBe(0);
  });

  it("only logs in dry-run mode", async () => {
    env.DRY_RUN = "true";
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await postReveal(env, events, deadline + 40 * MIN);
    expect(posted).toHaveLength(0);
    expect(kv.size).toBe(0);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("[dry run] would post"));
    log.mockRestore();
  });
});
