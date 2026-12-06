// Everything you might want to tweak lives here.

export interface ReminderConfig {
  /** Unique id, used to remember that this reminder was sent. */
  key: string;
  /** How long before the transfer deadline to post. */
  hoursBefore: number;
  emoji: string;
  /** Text after the deadline, e.g. "Get your transfers in!" */
  callToAction: string;
}

export const config = {
  reminders: [
    { key: "24h", hoursBefore: 24, emoji: "⏰", callToAction: "Get your transfers in!" },
    { key: "4h", hoursBefore: 4, emoji: "🚨", callToAction: "Last call for transfers!" },
  ] satisfies ReminderConfig[],

  /** A note on deadline reminders when teams play twice (double) or not at all (blank). */
  blanksAndDoubles: {
    enabled: true,
    /** Which reminders (by key) get the note. Each one costs a small FPL fixtures request. */
    reminderKeys: ["24h"] as readonly string[],
    doubleEmoji: "📅",
    blankEmoji: "🚫",
    /** Chip nudge after the list of teams. Set to "" to leave it out. */
    doubleHint: "Bench Boost or Triple Captain?",
    blankHint: "Free Hit time?",
  },

  results: {
    /** Left-edge colour of the results card (Premier League purple). */
    accentColor: 0x37003c,
    lastPlaceTitle: "Lantern beige",
    showChips: true,
    showBenchPoints: true,
  },

  /** How long the cached FPL gameweek schedule is trusted before re-fetching. */
  scheduleTtlMs: 60 * 60 * 1000,
  /** While waiting for a gameweek's final data, how often to poll FPL's small status endpoint. */
  statusPollMs: 10 * 60 * 1000,
  /** How long "already sent" markers are kept in KV. */
  sentMarkerTtlSeconds: 60 * 60 * 24 * 60,
} as const;

export const CHIP_NAMES: Record<string, string> = {
  wildcard: "Wildcard",
  freehit: "Free Hit",
  bboost: "Bench Boost",
  "3xc": "Triple Captain",
  manager: "Assistant Manager",
};
