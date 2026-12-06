export interface Env {
  /** Remembers which posts were sent and caches the FPL schedule. */
  STATE: KVNamespace;
  DISCORD_BOT_TOKEN: string;
  DISCORD_CHANNEL_ID: string;
  /** The @FPL role to mention in deadline reminders. */
  DISCORD_ROLE_ID: string;
  FPL_LEAGUE_ID: string;
  /** "true" logs messages instead of posting them and writes nothing to KV. */
  DRY_RUN?: string;
}
