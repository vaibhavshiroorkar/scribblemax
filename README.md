# Skribblemax

A draw-and-guess party game for friends. One player draws a word, everyone
else races to guess it in the chat. Create a room, send the link, play from
any phone or laptop. Hosted free on Cloudflare Workers.

"Skribblemax" is the name for now. Where the name lives, in case it changes:
[docs/DECISIONS.md](docs/DECISIONS.md#2026-11-20-name-skribblemax-for-now).

## Run it

Needs Node 22 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:5173. To play against yourself, open a second browser
window in private mode (each tab is its own player). Phones on the same Wi-Fi
can join at the `Network:` address Vite prints.

`npm run dev` runs the real Worker and Durable Object inside `workerd`, the
same runtime as production, through `@cloudflare/vite-plugin`.

## Test it

```bash
npm run ci
```

That runs every CI step locally, in the same order as GitHub Actions: lockfile
check, format, lint, typecheck, unit tests, build, then a smoke test that plays
a real turn over WebSockets against the built Worker. The pre-push hook runs it
too (enable once per clone with `git config core.hooksPath .githooks`).

Single steps: `npm test` (unit tests), `npm run smoke:local` (build first).

## Deploy it

```bash
npx wrangler login     # once, opens a browser
npm run deploy
```

Wrangler prints the public URL, `https://skribblemax.<your-subdomain>.workers.dev`.
Check the live site with `npm run smoke -- https://skribblemax.<your-subdomain>.workers.dev`.
Cost: $0 on the Workers Free plan. Limits and what happens when they run out:
[docs/DECISIONS.md](docs/DECISIONS.md#2026-11-20-host-on-cloudflare-workers--durable-objects).

## How to play

1. Pick a name and avatar, then **Create a room**.
2. Send the invite link (or the 6-character room code) to friends.
3. The host picks rounds, draw time and word packs, then presses **Start**.
4. On your turn, pick one of three words and draw it. Everyone else types
   guesses in the chat. Faster guesses score more; the drawer scores when
   people get it.

Word packs: General, Animals, Food, Objects, Places, Actions, and **NSFW (18+)**.
NSFW is off by default, only the host can turn it on, and the join page shows
an 18+ badge while it is on. **Custom words** are separate: the host types
their own list and can choose to play with custom words only.

## Project map

```
src/shared/   rules and protocol, used by both server and browser
  game.ts       every game rule, pure functions (no I/O)
  protocol.ts   WebSocket messages and their validation
  words.ts      word packs; the lists themselves are in words/*.txt
src/worker/   Cloudflare Worker (HTTP routes) and the Room Durable Object
src/client/   Preact app: screens, canvas, chat
tests/unit/   Vitest tests for src/shared
scripts/      smoke test, local CI runner
docs/         handbook, architecture, decisions, security, pending, changelog
```

Start with [docs/HANDBOOK.md](docs/HANDBOOK.md).
