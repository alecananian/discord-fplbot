import { describe, expect, it } from "vitest";
import type { FplEvent } from "../src/fpl";
import { messageToText, renderReminder, renderResults } from "../src/messages";
import { rankBy, toManagerResult, type GameweekResults, type ManagerResult } from "../src/results";
import { awaitingResults, dueReminder, isEventFinal } from "../src/scheduler";

const HOUR = 3_600_000;
const deadline = Date.parse("2026-12-12T13:30:00Z");
const ev = (id: number, deadlineMs: number, done = false): FplEvent => ({
  id,
  name: `Gameweek ${id}`,
  deadline_time: new Date(deadlineMs).toISOString(),
  finished: done,
  data_checked: done,
  average_entry_score: 43,
});
const events = [ev(14, deadline - 7 * 24 * HOUR, true), ev(15, deadline), ev(16, deadline + 7 * 24 * HOUR)];

describe("dueReminder", () => {
  it("is quiet more than 24h out", () => {
    expect(dueReminder(events, deadline - 25 * HOUR)).toBeUndefined();
  });
  it("picks the 24h reminder between 24h and 4h out", () => {
    expect(dueReminder(events, deadline - 24 * HOUR)?.reminder.key).toBe("24h");
    expect(dueReminder(events, deadline - 5 * HOUR)?.reminder.key).toBe("24h");
  });
  it("picks the 4h reminder in the last 4h", () => {
    const due = dueReminder(events, deadline - 3 * HOUR);
    expect(due?.reminder.key).toBe("4h");
    expect(due?.event.id).toBe(15);
  });
  it("moves on to the next gameweek after the deadline", () => {
    expect(dueReminder(events, deadline + HOUR)).toBeUndefined();
  });
});

describe("awaitingResults / isEventFinal", () => {
  it("finds the gameweek in progress", () => {
    expect(awaitingResults(events, deadline + HOUR)?.id).toBe(15);
    expect(awaitingResults(events, deadline - HOUR)).toBeUndefined();
  });
  it("requires every match day to be confirmed and leagues updated", () => {
    const day = (points: string) => ({ bonus_added: true, date: "x", event: 15, points });
    expect(isEventFinal({ status: [day("r"), day("r")], leagues: "Updated" }, 15)).toBe(true);
    expect(isEventFinal({ status: [day("r"), day("p")], leagues: "Updated" }, 15)).toBe(false);
    expect(isEventFinal({ status: [day("r")], leagues: "Updating" }, 15)).toBe(false);
  });
});

describe("toManagerResult", () => {
  const history = {
    current: [
      { event: 1, points: 50, total_points: 50, event_transfers_cost: 0, points_on_bench: 3 },
      { event: 2, points: 60, total_points: 106, event_transfers_cost: 4, points_on_bench: 9 },
    ],
    chips: [{ name: "3xc", event: 2 }],
  };
  it("nets off transfer hits", () => {
    expect(toManagerResult(history, 2, 1)).toEqual({
      gwPoints: 56,
      total: 106,
      prevTotal: 50,
      chip: "3xc",
      benchPoints: 9,
    });
  });
  it("only counts points from the league's start gameweek", () => {
    expect(toManagerResult(history, 2, 2)).toMatchObject({ total: 56, prevTotal: null });
  });
});

describe("rankBy", () => {
  it("shares ranks on ties", () => {
    expect(rankBy([5, 9, 5, 1], (n) => n).map((r) => r.rank)).toEqual([1, 2, 2, 4]);
  });
});

describe("messages", () => {
  const m = (teamName: string, gwPoints: number, total: number, prevTotal: number, extra: Partial<ManagerResult> = {}): ManagerResult => ({
    entryId: total,
    teamName,
    managerName: "x",
    gwPoints,
    total,
    prevTotal,
    chip: null,
    benchPoints: 0,
    ...extra,
  });

  // Recreates the screenshot's GW13.
  const results: GameweekResults = {
    gw: 13,
    leagueName: "Test",
    globalAverage: 43,
    isFirstLeagueGw: false,
    managers: [
      m("FC Courtrai", 45, 820, 775),
      m("FC SET AND FORGET", 46, 760, 714),
      m("Set Piece FC", 30, 758, 728),
      m("Set and Forget FC", 47, 749, 702, { chip: "bboost", benchPoints: 20 }),
      m("Arafat FC Glendale", 54, 740, 686, { benchPoints: 11 }),
      m("The Chazwazzers", 32, 703, 671),
      m("Throwing Schade FC", 26, 665, 639),
    ],
  };

  it("renders the results card like the screenshot", () => {
    expect(messageToText(renderResults(results))).toMatchInlineSnapshot(`
      "## ℹ️ Gameweek finished!
      ────────────
      The global average was *43* points. Your league's average was *40* points.
      ────────────
      ### Gameweek 13
      🥇 Arafat FC Glendale - 54
      🥈 Set and Forget FC - 47
      🥉 FC SET AND FORGET - 46
      ────────────
      ### Standings
      1. FC Courtrai - 820
      2. FC SET AND FORGET - 760 📈 (+1)
      3. Set Piece FC - 758 📉 (-1)
      4. Set and Forget FC - 749
      5. Arafat FC Glendale - 740
      6. The Chazwazzers - 703
      7. Throwing Schade FC - 665 💩
      ────────────
      ### 🃏 Chips played
      Set and Forget FC - Bench Boost
      ────────────
      ### 🪑 Bench warmer
      Arafat FC Glendale left *11* points on the bench.
      ────────────
      ### ℹ️ Lantern beige
      💩 Throwing Schade FC only got 26 points. Wow."
    `);
  });

  it("escapes list numbers when ranks are tied, and markdown in names", () => {
    const tied: GameweekResults = {
      ...results,
      managers: [m("A_Team", 50, 100, 50), m("B*", 50, 100, 50), m("C", 10, 60, 50)],
    };
    const text = messageToText(renderResults(tied));
    expect(text).toContain("1\\. A\\_Team - 100\n1\\. B\\* - 100\n3\\. C - 60 📉 (-2) 💩");
    expect(text).toContain("💩 C only got 10 points.");
  });

  it("renders a reminder that pings the role", () => {
    const msg = renderReminder(events[1]!, { key: "4h", hoursBefore: 4, emoji: "🚨", callToAction: "Go!" }, "123");
    expect(msg.content).toBe("<@&123> 🚨 **Gameweek 15** deadline is in 4 hours: <t:1797082200:F> (<t:1797082200:R>). Go!");
    expect(msg.allowed_mentions.roles).toEqual(["123"]);
  });
});
