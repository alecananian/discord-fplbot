// Preview (and optionally send) the bot's messages using live FPL data.
//
//   npm run preview -- results            latest finished gameweek
//   npm run preview -- results 13         a specific gameweek
//   npm run preview -- reminder 24h       the next deadline's 24h reminder
//   npm run preview -- reminder 24h 26    GW26's 24h reminder, e.g. to see a blank/double note
//   npm run preview -- reveal             the latest deadline's captains, chips and transfers
//   npm run preview -- reveal 14          a specific gameweek's reveal
//
// Add --send to post it to DISCORD_CHANNEL_ID. Reminders sent from here don't ping @FPL
// unless you also pass --ping.

import { existsSync } from "node:fs";
import { config } from "../src/config";
import { sendMessage, type DiscordMessage } from "../src/discord";
import { getBootstrap } from "../src/fpl";
import { messageToText, renderReminder, renderResults, renderReveal } from "../src/messages";
import { fetchGameweekResults } from "../src/results";
import { loadBlanksAndDoubles } from "../src/fixtures";
import { fetchGameweekReveal } from "../src/reveal";

if (existsSync(".dev.vars")) process.loadEnvFile(".dev.vars");

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const [kind, arg, gwArg] = args.filter((a) => !a.startsWith("--"));

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set in .dev.vars`);
  return value;
}

async function build(): Promise<DiscordMessage> {
  const { events, teams } = await getBootstrap();

  if (kind === "results") {
    const event = arg
      ? events.find((e) => e.id === Number(arg))
      : events.findLast((e) => e.finished && e.data_checked);
    if (!event) throw new Error(`No gameweek ${arg ?? "has finished yet"}`);
    if (!event.finished) console.warn(`⚠️  GW${event.id} hasn't finished; numbers are provisional.\n`);
    return renderResults(await fetchGameweekResults(requireEnv("FPL_LEAGUE_ID"), event));
  }

  if (kind === "reminder") {
    const reminder = config.reminders.find((r) => r.key === (arg ?? "24h"));
    if (!reminder) throw new Error(`Unknown reminder "${arg}". Options: ${config.reminders.map((r) => r.key).join(", ")}`);
    const event = gwArg
      ? events.find((e) => e.id === Number(gwArg))
      : events.find((e) => Date.parse(e.deadline_time) > Date.now());
    if (!event) throw new Error(gwArg ? `No gameweek ${gwArg}` : "No upcoming deadline");
    const blanksAndDoubles = await loadBlanksAndDoubles(event, reminder, teams);
    return renderReminder(event, reminder, requireEnv("DISCORD_ROLE_ID"), {
      ping: flags.has("--ping"),
      blanksAndDoubles,
    });
  }

  if (kind === "reveal") {
    const event = arg
      ? events.find((e) => e.id === Number(arg))
      : events.findLast((e) => Date.parse(e.deadline_time) <= Date.now());
    if (!event) throw new Error(`No gameweek ${arg ?? "has passed its deadline yet"}`);
    const reveal = await fetchGameweekReveal(requireEnv("FPL_LEAGUE_ID"), event);
    if (!reveal) throw new Error(`FPL hasn't published ${event.name}'s teams yet (or is still updating)`);
    return renderReveal(reveal);
  }

  throw new Error("Usage: npm run preview -- <results [gw] | reminder [24h|4h] [gw] | reveal [gw]> [--send] [--ping] [--json]");
}

const message = await build();
console.log(flags.has("--json") ? JSON.stringify(message, null, 2) : messageToText(message));

if (flags.has("--send")) {
  await sendMessage(requireEnv("DISCORD_BOT_TOKEN"), requireEnv("DISCORD_CHANNEL_ID"), message);
  console.log("\n✅ Sent to Discord");
}
