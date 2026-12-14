# Knight Conquest

A hand-drawn 2.5D beat-'em-up. Play as one of 8 knights (4 to start) and fight
through 7 castle stages, each ending in a boss, with combos, juggles, parries,
magic, 22 weapons and 10 animal orbs. Modes: the story campaign (solo or
4-player online co-op, with optional bot allies), Arena PvP against bots and
players (free-for-all, 2v2 and a barbarian brawl) and the Daily Gauntlet, a
seeded five-boss rush that is the same for everyone each UTC day. Canvas rendering with React for the menus, and a Hono
Worker on Freebuff Sites with D1 and Sites Realtime.

## Run it

```sh
bun install
bun run dev:realtime   # terminal 1: local realtime helper (port 8788), needed for rooms
bun run dev            # terminal 2: Vite, the Worker and a local D1 at http://127.0.0.1:5185
```

Open the address Vite prints: locally the Worker accepts writes only from the
page's own loopback origin. Stop both processes when you are done.

```sh
bun run test        # bun test tests: combat, bots, stages, saves, leaderboards, relay, Worker
bun run typecheck
bun run bench       # one minute of a crowded co-op stage with bots and a boss, headless
bun run build       # dist/client and dist/worker/index.js (scripts/postbuild.mjs)
```

## Remix it: where to change things

Start with `src/game/data/chapters.ts` (the stages, their enemies, bosses and
cutscenes, and `buildDailyGauntletChapter`) and `src/game/engine/simulation.ts`
(the game loop and rules).

- **Name and branding**: `index.html` (title, description, `theme-color`,
  Open Graph tags), the title lockup in `src/ui/App.tsx` (`kf-logo`), and the
  palette as HSL tokens in `:root` of `src/styles.css`. The game id is
  `GAME_ID` in `src/sdk/freebuff-game-sdk.ts` and `gameId` in
  `src/worker/index.ts`. If you rename `name` in `wrangler.jsonc`, change
  `builtWorkerDir` in `scripts/postbuild.mjs` to match.
- **Content**: knights in `src/game/data/knights.ts`, weapons in
  `src/game/data/weapons.ts`, orbs in `src/game/data/orbs.ts`, bot names and
  chat lines in `src/game/data/bots.ts`. Modes are `GameMode` in
  `src/game/types.ts`; the overworld map is `src/ui/OverworldMap.tsx`.
- **Balance**: combat constants (gravity, parry window, play area) in
  `src/game/engine/combat.ts`; boss and enemy behaviour in
  `src/game/engine/bossAi.ts`; bot play in `src/game/engine/botAi.ts`; XP
  curve and save merging in `src/game/profile.ts`.
- **Art and sound**: there are no image or audio files. Sprites are drawn in
  code in `src/game/render/spriteAtlas.ts`, stage backdrops in
  `src/game/render/backgrounds.ts`, and sounds and music are synthesised in
  `src/game/audio/synth.ts`.

## Saves, leaderboards and accounts

The Worker (`src/worker/index.ts`) creates its D1 tables on first use:
`profiles` (one JSON save per player), `scores`, `guest_claims`, `score_rate`,
`rooms`, `feedback` and `telemetry_events`, plus `fb_game_sessions` from
`src/worker/verify-game-token.ts`.

Boards are defined in `src/game/leaderboards.ts`, which both the Worker and the
home screen read: best score per stage (`stage-ch1` to `stage-ch7`, up to
150,000), fastest clear per stage (`time-ch1` to `time-ch7`, 10 s to 3 h), the
Daily Gauntlet (`daily-<date>`, today or yesterday UTC, up to 300,000), and
running totals of arena wins (`arena`) and arena knockouts (`arena-kos`, at
most 60 a match). Scores outside the bounds are refused, not clamped; each
player keeps one row per board; posts are limited to one per board every 8 s
and 20 a minute.

Accounts use the `fb-game-v1` bridge in `src/sdk/freebuff-game-sdk.ts`.
Inside Freebuff Community the game gets a short-lived token, the Worker verifies
it (`POST /api/session`), and the player is `fb:<sub>` under their Freebuff
handle. Anywhere else the player is a guest; the guest's session token is kept
in localStorage, so a returning guest keeps the same id (90 days). The save
lives in localStorage and in D1 and the two copies merge, so a stale tab never
erases progress. The first time a guest plays signed in, their save and best
scores move to the account (`POST /api/profile/claim-guest`, once per guest).

Deploying to Freebuff Sites creates the D1 database declared in
`wrangler.jsonc` and sets `APP_ORIGIN`; the game needs no keys or secrets.
`GET /api/admin/metrics` answers only when the `METRICS_SECRET` secret is set
and the request's `x-metrics-secret` header matches it; otherwise it returns 401.

## Multiplayer

Rooms run on Freebuff Sites Realtime (`freebuff-realtime/`, `"realtime": true`
in `deploy.json`). The Worker hands out tickets at `POST /api/realtime/ticket`
for public rooms `public-1` to `public-8` and private `room-<CODE>` rooms; up to
4 players a room. The player who joined first is the host: their browser runs
the simulation and broadcasts snapshots, and the others send inputs
(`src/net/relay.ts`, framing in `src/net/wire.ts`). When the host leaves, the
next player takes over from the last keyframe. Invite links carry `room`,
`mode` and `level` through the bridge.

A remix should keep the ticket route, the room name pattern (`ROOM_REGEX`), the
framing under the 16 KiB message limit, and `freebuff-realtime/worker.js` as a
local helper only (never deploy it as the site's Worker).

## Deploying

Build, then publish with Freebuff Sites using `deploy.json` (the Worker at
`dist/worker/index.js`, assets in `dist/client`, realtime on).
