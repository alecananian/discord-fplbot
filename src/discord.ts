// Posting to Discord over the REST API. The bot never holds a gateway connection.

const API = "https://discord.com/api/v10";

/** Message flag that enables layout components (containers, separators, text blocks). */
export const IS_COMPONENTS_V2 = 1 << 15;

export interface AllowedMentions {
  parse: ("roles" | "users" | "everyone")[];
  roles?: string[];
}

export type Component =
  | { type: 10; content: string } // Text Display
  | { type: 14; divider?: boolean; spacing?: 1 | 2 } // Separator
  | { type: 17; accent_color?: number; components: Component[] }; // Container

export interface DiscordMessage {
  content?: string;
  flags?: number;
  components?: Component[];
  allowed_mentions: AllowedMentions;
}

export async function sendMessage(
  token: string,
  channelId: string,
  message: DiscordMessage,
): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(`${API}/channels/${channelId}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bot ${token}`,
        "Content-Type": "application/json",
        "User-Agent": "DiscordBot (https://github.com/fplbot, 1.0)",
      },
      body: JSON.stringify(message),
    });
    if (res.ok) return;
    if (res.status === 429) {
      const body = (await res.json().catch(() => ({}))) as { retry_after?: number };
      await new Promise((r) => setTimeout(r, Math.ceil((body.retry_after ?? 1) * 1000)));
      continue;
    }
    throw new Error(`Discord responded ${res.status}: ${await res.text()}`);
  }
  throw new Error("Discord kept rate-limiting the request");
}
