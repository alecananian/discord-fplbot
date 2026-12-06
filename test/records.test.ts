import { describe, expect, it } from "vitest";
import { messageToText, renderHighlight, renderResults } from "../src/messages";
import { ordinal, seasonHighlights, type RecordsOptions, type SeasonData, type SeasonEntry } from "../src/records";
import type { GameweekResults } from "../src/results";

/** A made-up manager: `scores[i]` is their raw score in gameweek `from + i`; `hits[i]` its transfer cost. */
function entry(teamName: string, scores: number[], { from = 1, hits = [] as number[] } = {}): SeasonEntry {
  let total = 0;
  const current = scores.map((points, i) => {
    const cost = hits[i] ?? 0;
    total += points - cost;
    return { event: from + i, points, total_points: total, event_transfers_cost: cost, points_on_bench: 0 };
  });
  return { entryId: teamName.charCodeAt(0), teamName, history: { current, chips: [] } };
}

const season = (entries: SeasonEntry[], leagueStart = 1): SeasonData => ({ leagueStart, entries });
const streaksOnly: RecordsOptions = { minStreak: 2, minEarlierGameweeks: 99, minWeeksOnTop: 99 };
const defaults: RecordsOptions = { minStreak: 2, minEarlierGameweeks: 3, minWeeksOnTop: 5 };

describe("seasonHighlights: streaks", () => {
  // Totals: A 60/110/160, B 40/90/140, C 40/70/100. B and C share last place in GW1.
  const s = season([entry("A", [60, 50, 50]), entry("B", [40, 50, 50]), entry("C", [40, 30, 30])]);

  it("counts streaks back from this gameweek, with ties for first or last counting", () => {
    expect(seasonHighlights(s, 3, streaksOnly)).toEqual([
      { kind: "leader", team: "A", streak: 3, weeksOnTop: 3 },
      { kind: "lastPlace", team: "C", streak: 3 },
      { kind: "topScorer", team: "A", streak: 3 },
      { kind: "topScorer", team: "B", streak: 2 },
      { kind: "lowestScorer", team: "C", streak: 3 },
    ]);
  });

  it("has nothing to say after one gameweek", () => {
    expect(seasonHighlights(s, 1, streaksOnly)).toEqual([]);
  });

  it("gives co-leaders a streak each", () => {
    const tied = season([entry("A", [50, 50]), entry("B", [50, 50]), entry("C", [10, 10])]);
    const leaders = seasonHighlights(tied, 2, streaksOnly).filter((h) => h.kind === "leader");
    expect(leaders).toEqual([
      { kind: "leader", team: "A", streak: 2, weeksOnTop: 2 },
      { kind: "leader", team: "B", streak: 2, weeksOnTop: 2 },
    ]);
  });

  it("mentions the leader's total weeks on top once it's notable, even without a streak", () => {
    // A leads GW1-5, B overtakes in GW6, A is back on top in GW7.
    const s2 = season([entry("A", [50, 50, 50, 50, 50, 0, 100]), entry("B", [40, 40, 40, 40, 40, 100, 0])]);
    expect(seasonHighlights(s2, 7, { ...streaksOnly, minWeeksOnTop: 5 })).toContainEqual({
      kind: "leader",
      team: "A",
      streak: 1,
      weeksOnTop: 6,
    });
  });
});

describe("seasonHighlights: records", () => {
  const records = (entries: SeasonEntry[], gw: number) =>
    seasonHighlights(season(entries), gw, defaults).filter((h) => h.kind === "leagueHigh" || h.kind === "leagueLow");

  it("flags a new league record and season low, net of transfer hits", () => {
    // A's GW4 is 84 - 4 = 80, beating A's 70; B's 30 beats B's 40.
    const entries = [entry("A", [50, 60, 70, 84], { hits: [0, 0, 0, 4] }), entry("B", [40, 45, 55, 30])];
    expect(records(entries, 4)).toEqual([
      { kind: "leagueHigh", teams: ["A"], points: 80, previous: 70, equalled: false },
      { kind: "leagueLow", teams: ["B"], points: 30, previous: 40, equalled: false },
    ]);
  });

  it("tells equalling a record apart from beating it", () => {
    const entries = [entry("A", [50, 60, 70, 70]), entry("B", [40, 45, 55, 50])];
    expect(records(entries, 4)).toEqual([
      { kind: "leagueHigh", teams: ["A"], points: 70, previous: 70, equalled: true },
    ]);
  });

  it("waits for enough earlier gameweeks before calling anything a record", () => {
    const entries = [entry("A", [50, 60, 99]), entry("B", [40, 45, 10])];
    expect(records(entries, 3)).toEqual([]);
  });

  it("finds personal bests and worsts, skipping record holders and worsts above the average", () => {
    const entries = [
      entry("A", [40, 45, 50, 65]), // personal best, above the average of 50
      entry("B", [60, 62, 64, 55]), // personal worst, but above the average
      entry("C", [70, 72, 74, 30]), // new season low, so no separate personal worst
    ];
    const personal = seasonHighlights(season(entries), 4, defaults).filter((h) => h.kind.startsWith("personal"));
    expect(personal).toEqual([{ kind: "personalBest", teams: [{ team: "A", points: 65 }] }]);
  });
});

describe("seasonHighlights: managers who joined mid-season", () => {
  // B's history starts in GW3; A and C have played every week.
  const entries = [entry("A", [50, 50, 50, 50, 50]), entry("B", [90, 20, 25], { from: 3 }), entry("C", [40, 40, 40, 40, 40])];

  it("counts a late joiner's streaks from when they joined", () => {
    expect(seasonHighlights(season(entries), 5, defaults)).toEqual([
      { kind: "leader", team: "A", streak: 5, weeksOnTop: 5 },
      { kind: "lastPlace", team: "B", streak: 3 },
      { kind: "topScorer", team: "A", streak: 2 },
      { kind: "lowestScorer", team: "B", streak: 2 },
    ]);
  });

  it("only counts gameweeks from the league's start", () => {
    // From GW3, totals are A 50/100/150, B 90/110/135, C 40/80/120: B led until A took over in GW5.
    expect(seasonHighlights(season(entries, 3), 5, defaults)).toEqual([
      { kind: "lastPlace", team: "C", streak: 3 },
      { kind: "topScorer", team: "A", streak: 2 },
      { kind: "lowestScorer", team: "B", streak: 2 },
    ]);
  });
});

describe("streaks and records section", () => {
  const results = (s: SeasonData, gw: number): GameweekResults => ({
    gw,
    leagueName: "Test",
    globalAverage: 50,
    isFirstLeagueGw: false,
    managers: [],
    season: s,
  });

  it("is left out when nothing is notable", () => {
    // Leader, last place, top and lowest scorer all change hands in GW2.
    const s = season([entry("A", [60, 30]), entry("B", [50, 50]), entry("C", [40, 70])]);
    expect(seasonHighlights(s, 2, defaults)).toEqual([]);
    expect(messageToText(renderResults(results(s, 2)))).not.toContain("Streaks and records");
  });

  it("lists the callouts when there are some", () => {
    const s = season([entry("A_FC", [60, 50, 50]), entry("B", [40, 50, 50]), entry("C", [40, 30, 30])]);
    expect(messageToText(renderResults(results(s, 3)))).toContain(
      "### 📊 Streaks and records\n" +
        "👑 A\\_FC: 3rd week in a row on top.\n" +
        "💩 C: 3rd week running in last place.\n" +
        "🔥 A\\_FC: top gameweek scorer 3 weeks running.\n" +
        "🔥 B: top gameweek scorer 2 weeks running.\n" +
        "🧊 C: lowest gameweek score 3 weeks running.",
    );
  });

  it("words each kind of callout", () => {
    expect(renderHighlight({ kind: "leagueHigh", teams: ["A"], points: 112, previous: 104, equalled: false })).toBe(
      "🚀 New league record! A scored *112*, the most in a gameweek this season (old record 104).",
    );
    expect(renderHighlight({ kind: "leagueHigh", teams: ["A", "B"], points: 104, previous: 104, equalled: true })).toBe(
      "🚀 A and B equalled the league record of *104* in a gameweek.",
    );
    expect(renderHighlight({ kind: "leagueLow", teams: ["C"], points: 12, previous: 18, equalled: false })).toBe(
      "🪦 New season low. C managed just *12*, the worst gameweek this season (old low 18).",
    );
    expect(renderHighlight({ kind: "leader", team: "A", streak: 4, weeksOnTop: 9 })).toBe(
      "👑 A: 4th week in a row on top (9 weeks in 1st this season).",
    );
    expect(renderHighlight({ kind: "leader", team: "A", streak: 1, weeksOnTop: 9 })).toBe(
      "👑 A is back on top, their 9th week in 1st this season.",
    );
    expect(
      renderHighlight({ kind: "personalBest", teams: [{ team: "A", points: 88 }, { team: "B", points: 81 }] }),
    ).toBe("⭐ Best gameweek of the season for A (88) and B (81).");
  });
});

describe("ordinal", () => {
  it("handles the teens", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 111].map(ordinal)).toEqual([
      "1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "111th",
    ]);
  });
});
