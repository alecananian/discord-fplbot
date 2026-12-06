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

/** The scheduling knobs of `config.reveal`. */
export interface RevealConfig {
  enabled: boolean;
  /** Wait this long after the deadline before the first try; FPL takes 30-60 minutes to update. */
  delayMinutes: number;
  /** Stop trying this long after the deadline. Also stops a fresh deploy posting an old reveal. */
  giveUpAfterHours: number;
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

  /** The post shortly after each deadline showing everyone's captain, chip and transfers. */
  reveal: {
    enabled: true,
    delayMinutes: 30,
    giveUpAfterHours: 12,
    /** Left-edge colour of the reveal card (FPL green). */
    accentColor: 0x00ff87,
    /** "{gw}" becomes the gameweek name, e.g. "Gameweek 15". */
    title: "🔓 {gw}: the teams are in",
    showViceCaptain: true,
  },

  /** "Streaks and records" section at the end of the results card. Left out when nothing stands out. */
  records: {
    enabled: true,
    /** Streaks (on top, last place, top/lowest scorer) are mentioned from this many weeks up. */
    minStreak: 2,
    /** League records and personal bests/worsts need this many earlier league gameweeks to compare against. */
    minEarlierGameweeks: 3,
    /** The leader's total weeks in 1st are mentioned once they reach this. */
    minWeeksOnTop: 5,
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
