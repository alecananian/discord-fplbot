# fplbot

A Discord bot for our Fantasy Premier League mini-league, running on Cloudflare Workers.

- **24h and 4h before each transfer deadline**, it pings `@FPL` with the deadline and a live countdown. If the gameweek is a blank or double, the 24h reminder also lists which teams don't play or play twice, as a nudge to think about chips.
- **About 30 minutes after each deadline**, once FPL has finished updating, it reveals every manager's captain (and vice-captain), chip and transfers, with any points hit, topped by a short summary: the most popular captain, lone differentials and the most bought and sold players. No ping.
- **When a gameweek's points are final** (bonus added, FPL's `data_checked` set), it posts the results: averages, the top 3, standings with movement, chips played, the biggest bench waste and the lowest score.

The bot runs on a 5-minute cron and posts through Discord's REST API, so it needs no server or gateway connection. KV remembers what has already been posted.

## Layout

| File | What it does |
| --- | --- |
| `src/config.ts` | Reminder times and wording, colours, and which sections the results card shows |
| `src/scheduler.ts` | The cron tick: works out what's due and records what was sent |
| `src/messages.ts` | Builds the Discord messages |
| `src/results.ts` | Gets the league's gameweek numbers from FPL |
| `src/fixtures.ts` | Spots blank and double gameweeks for the 24h reminder |
| `src/reveal.ts` | Gets each manager's captain, chip and transfers after a deadline |
| `scripts/preview.ts` | Prints (or sends) a message using live data |
| `scripts/identify.ts` | One-time Discord gateway handshake, plus an invite link |

## Setup

1. Copy `.dev.vars.example` to `.dev.vars` and fill it in.
2. Run `npm run identify` once. Discord requires a bot to connect to the gateway at least once before it can post. The script also prints an invite link.
3. Make sure the bot can see the channel and post in it, and either set `@FPL` to "Allow anyone to @mention this role" or keep the Mention Everyone permission from the invite link.
4. Log in to Cloudflare and create the KV namespace, then put its id in `wrangler.jsonc`:
   ```bash
   npx wrangler login
   npx wrangler kv namespace create STATE
   ```
5. Deploy, then upload the secrets:
   ```bash
   npm run deploy
   npm run secrets
   ```

After the first deploy, merging to `main` deploys automatically, and pull requests run the typecheck and tests ([.github/workflows/deploy.yml](.github/workflows/deploy.yml)). The workflow needs a `CLOUDFLARE_API_TOKEN` repo secret (the "Edit Cloudflare Workers" token template) and a `CLOUDFLARE_ACCOUNT_ID` repo variable.

## Testing

```bash
npm test                                   # unit tests
npm run preview -- results 13              # print GW13's results card from live data
npm run preview -- results 13 --send       # post it to DISCORD_CHANNEL_ID
npm run preview -- reminder 4h --send      # post a reminder (no ping unless you add --ping)
npm run preview -- reminder 24h 26         # print GW26's 24h reminder, with any blank/double note
npm run preview -- reveal 14               # print GW14's deadline reveal
```

For a full cron run locally, set `DRY_RUN=true` in `.dev.vars`, run `npm run dev`, then open `http://localhost:8787/__scheduled`.

## Behaviour notes

- On its first run the bot records the latest finished gameweek as already posted, so deploying mid-week doesn't post an old results card.
- If FPL moves a deadline, the reminder for the new time still goes out.
- Only classic (not head-to-head) leagues are supported.
- Each results post makes one FPL request per league member. On the Workers free plan (50 subrequests per run), that's fine for leagues up to about 45 teams.
- Each deadline reveal attempt makes two FPL requests per league member (picks and transfers), plus the standings and, once everything else is ready, bootstrap-static for player names: 16 for our 7-team league, and within the free plan's 50 subrequests for leagues up to about 23 teams. The card also has to fit Discord's limits of 40 components and 4,000 characters per message, which works out to about 18 teams.
- FPL takes 30 to 60 minutes to update after a deadline. Until every manager's picks are public and their transfers match their gameweek summary, the reveal waits and retries on the next tick. It gives up 12 hours after the deadline, which also means a fresh deploy never posts an old reveal.
