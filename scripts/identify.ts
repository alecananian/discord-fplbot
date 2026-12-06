// One-time setup: Discord requires a bot to connect to the Gateway at least once before it
// can send messages over REST. This connects, identifies, prints an invite link, and exits.
//
//   npm run identify

import { existsSync } from "node:fs";

if (existsSync(".dev.vars")) process.loadEnvFile(".dev.vars");
const token = process.env.DISCORD_BOT_TOKEN;
if (!token) throw new Error("DISCORD_BOT_TOKEN is not set in .dev.vars");

// View Channel (1024) + Send Messages (2048) + Embed Links (16384) + Mention Everyone (131072).
// Mention Everyone lets the bot ping @FPL even if the role isn't set to "mentionable".
const PERMISSIONS = 1024 + 2048 + 16384 + 131072;

const ws = new WebSocket("wss://gateway.discord.gg/?v=10&encoding=json");
const timeout = setTimeout(() => {
  console.error("Timed out waiting for Discord");
  process.exit(1);
}, 15_000);

ws.addEventListener("message", (event) => {
  const payload = JSON.parse(String(event.data)) as { op: number; t?: string; d?: any };
  if (payload.op === 10) {
    ws.send(
      JSON.stringify({
        op: 2,
        d: { token, intents: 0, properties: { os: process.platform, browser: "fplbot", device: "fplbot" } },
      }),
    );
  } else if (payload.op === 0 && payload.t === "READY") {
    const { user, application, guilds } = payload.d;
    console.log(`✅ Identified as ${user.username} (in ${guilds.length} server(s))`);
    if (guilds.length === 0) {
      console.log(
        `\nInvite the bot to your server:\nhttps://discord.com/oauth2/authorize?client_id=${application.id}&scope=bot&permissions=${PERMISSIONS}`,
      );
    }
    clearTimeout(timeout);
    ws.close(1000);
  } else if (payload.op === 9) {
    console.error("❌ Discord rejected the token (invalid session)");
    process.exit(1);
  }
});

ws.addEventListener("close", (event) => {
  if (event.code === 4004) {
    console.error("❌ Authentication failed: check DISCORD_BOT_TOKEN");
    process.exit(1);
  }
});
