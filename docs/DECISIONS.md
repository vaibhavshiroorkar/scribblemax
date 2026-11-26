# Decisions

Dated record of what was decided and why. Newest at the bottom of each date.
Claims are labeled: **verified** (checked, with how), **assumed** (believed,
with what would check it), **unknown**.

## 2026-11-20: Host on Cloudflare Workers + Durable Objects

Criteria, in order: free with no card; WebSockets; no cold-start pause or
idle disconnect mid-game; one simple deploy; actively maintained.

| Option                                            | Free, no card                                                                                                                                                                            | WebSockets                                                                                                                                             | Sleep / cold start                                                                                               | Verdict                                                   |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| **Cloudflare Workers + Durable Objects**          | Yes. Durable Objects joined the Free plan in April 2025, SQLite-backed only (verified: [CF changelog](https://developers.cloudflare.com/changelog/2025-04-07-durable-objects-free-tier)) | Yes, with a Hibernation API that keeps idle sockets cheap (verified: [CF pricing](https://developers.cloudflare.com/durable-objects/platform/pricing)) | No sleep                                                                                                         | **Picked.** One object per room is exactly a room server. |
| Render free web service + Node                    | Assumed yes                                                                                                                                                                              | Yes                                                                                                                                                    | Sleeps after 15 min without traffic, about 1 min to wake (verified: [Render docs](https://render.com/docs/free)) | Runner-up. First player of the evening waits a minute.    |
| Koyeb free instance                               | Card hold reported since Feb 2026 (assumed: competitor's blog, not Koyeb)                                                                                                                | Unknown limits                                                                                                                                         | Scales to zero after 1 h (assumed: third-party)                                                                  | Terms too unclear.                                        |
| Fly.io                                            | No free tier for new accounts (assumed: 2024 change, not rechecked)                                                                                                                      | Yes                                                                                                                                                    | n/a                                                                                                              | Costs money.                                              |
| Peer-to-peer WebRTC, host's browser is the server | Yes                                                                                                                                                                                      | n/a                                                                                                                                                    | Game dies when the host closes the tab                                                                           | Too fragile.                                              |

What would change it: the Durable Objects free tier being withdrawn, or real
games hitting the daily request cap.

**Free-tier limits and what happens when they run out** (verified from the CF
Durable Objects pricing and limits pages on 2026-11-20, via search summaries;
recheck the live pages before relying on them): Durable Objects get 100,000
requests per day, reset at 00:00 UTC. Incoming WebSocket messages count 20 to
1 against that. 5 GB of Durable Object storage. Past a limit, further
operations of that type fail with an error until the reset. Nothing is billed.
The Workers Free plan has its own daily request limit for the HTTP side
(assumed 100,000; check the Workers pricing page).

**Budget estimate** (assumed, not yet measured): the drawer sends about 20
stroke messages a second. An 80 s turn is about 1,600 messages, or 80 billed
requests. A 24-turn game with chat is about 3,000. That allows roughly 30 full
games a day. Measuring one real game is in PENDING.

## 2026-11-20: Stack

- **TypeScript, one repo, one Worker** serving both the client and the API.
  One deploy, one URL.
- **Preact 10** over React: same API, about 4 KB, which matters on phones.
  Preact 11 exists, but 10 is the long-stable line and the preset supports it.
- **zod** validates every client message. Clients are untrusted; one schema
  file documents the protocol and enforces it.
- **TypeScript pinned to 6.0.x**: typescript-eslint 8.73 supports
  `>=4.8.4 <6.1.0` (verified: `npm view typescript-eslint peerDependencies`).
  TypeScript 7 is out but would break linting.
- **Vitest pinned to 4.x**: `@cloudflare/vitest-pool-workers` 0.23 needs
  Vitest 4 (verified: its peerDependencies), and Worker-level tests are planned.
- **`@cloudflare/vite-plugin`** so `npm run dev` runs the real Worker in
  `workerd`, not a Node imitation of it.

- **`@emnapi/core` and `@emnapi/runtime` pinned as dev dependencies**: not
  used directly. Linux `npm ci` needs them for Vite's native bindings, and
  npm 11.6 drops them from a lockfile made on Windows. Pinning keeps one
  lockfile valid on both. See the HANDBOOK mistakes log, 2026-11-20.

## 2026-11-20: Game logic is a pure module

All rules in `src/shared/game.ts`, taking `now` and `rng` as arguments,
mutating a plain state object, and returning effects for the server to send.
Why: rules are where bugs hide, and pure functions test in milliseconds
without a runtime. The 33 rule tests, and the whole 60-test unit suite, run in
under half a second (verified: vitest output, 2026-11-20).

## 2026-11-20: Detect changes by comparing serialized state

`room.ts` snapshots `JSON.stringify(state)` before each action and compares
after. Only a real change triggers a storage write and a view broadcast.
Why: no handler can forget to save, and chat-only messages cost no write.
The state is a few KB for 12 players (assumed: not measured), so the cost is
small.

## 2026-11-20: Canvas history in memory only

The server keeps the current turn's drawing ops in memory, never in storage.
Clients each keep their own copy; the server's copy only replays the canvas
for someone who joins mid-turn. Writing every stroke would cost a storage
write per message. If the object is evicted mid-turn, a late joiner sees a
partial canvas; everyone else is unaffected. Revisit if late joiners complain.

## 2026-11-20: Mobile layout fits one visible screen

During a game the room is exactly as tall as the visible screen and never
scrolls. The board is the only part that flexes: its width is capped so its
height stays under `--board-max-h`, a budget computed from `--app-h`.

- `--app-h` comes from `window.visualViewport` (`src/client/viewport.ts`),
  not `100vh`. When a phone keyboard opens, `100vh` stays the same and the
  browser scrolls the board out of view; the visual viewport shrinks, so
  the board shrinks with it and the guess box stays above the keyboard.
  Chrome on Android also gets `interactive-widget=resizes-content` in the
  viewport meta tag. Verified in an emulated browser by shrinking the window
  to 390x500; assumed on real devices until the play test (PENDING).
- The toolbar switches to its one-row form with a container query on the
  board's width, not a media query on the screen. The deciding fact is
  whether the toolbar fits beside the board, which also happens on short
  laptop screens.
- Rejected: letting the page scroll on phones. Scrolling while drawing
  fights the canvas's touch handling, and a guesser cannot watch the board
  and type at the same time.

Checked at 10 sizes from 320x568 to 1920x1080: no page scroll, and the
board, guess box and toolbar fully on screen (verified 2026-11-20 with a
Playwright script; not yet in CI).

## 2026-11-20: Phones: heartbeats, wake lock, real-engine tests

- **Heartbeat.** The client sends "ping" every 20 s; 45 s without any
  message means the socket died (phones drop it while asleep without
  telling the page), so the client dials again. The server answers with
  `setWebSocketAutoResponse`, which replies without waking the Durable
  Object, so heartbeats cost no compute. Verified: e2e test gets "pong".
  Assumed: the silent-death recovery itself, which Playwright cannot
  simulate (its offline mode leaves open sockets alone); a real-phone check
  is in PENDING.
- **Resume.** On `visibilitychange`, `online` and `pageshow` the client
  checks the socket at once instead of waiting out a backoff timer.
- **Wake lock** during a game, released in the lobby. Watching someone draw
  involves no touches, so without it phones lock mid-turn.
- **Canvas at 1.5x.** 1200x900 pixels covers a 3x phone showing the board
  about 370 CSS pixels wide. Higher would slow the bucket fill, which reads
  every pixel.
- **Tests on WebKit and Chromium** with Playwright device profiles (iPhone
  13, Pixel 7). WebKit is the engine Safari uses on iOS, so this is the
  closest check to a real iPhone without one. Pinned to 1.65.0, the newest
  release over two weeks old on 2026-11-20.

## 2026-11-20: Sketchbook colors, Lilita One display font

The owner rejected all four demo schemes as wholes ("keep sketchbook with
chalkboard fonts"): colors stay Sketchbook, and the display face becomes
Lilita One, from the Chalkboard demo, with Nunito for body text as before.
Gochi Hand was hard to read in word choices and blanks. Demos:
docs/design/color-schemes.html.

## 2026-11-20: Voice chat as a WebRTC mesh, relay optional

Criteria: free for a friend group, works on phones, no new provider if
possible, reasonable effort.

| Option                              | Cost                                                                       | Reaches every network                                   | Effort |
| ----------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------- | ------ |
| Mesh, STUN only                     | free, unlimited (verified: Cloudflare TURN FAQ)                            | no: some carrier networks block direct routes (assumed) | low    |
| **Mesh + Cloudflare TURN fallback** | 1,000 GB/month free, then $0.05/GB (verified: Cloudflare Realtime pricing) | yes                                                     | medium |
| Cloudflare SFU                      | same shared 1,000 GB                                                       | yes                                                     | high   |
| Metered Open Relay                  | 20 GB/month free (assumed; one guide says 5 GB)                            | yes                                                     | medium |

Picked the mesh with TURN as an optional fallback. Each pair of players in
voice has one direct audio connection; at about 32 kbit/s per stream a mesh
of 8 is fine on phones (assumed). The smaller player id sends the offer, so
offers never cross. The game server only relays set-up messages between two
voice members, and hands TURN credentials (4 hour lifetime, reused per room)
only to seated players who join voice, so a room code alone cannot spend
the relay allowance.

The relay needs a card on Cloudflare Realtime, with no hard spending cap.
The owner's rules require approval for any cost, so the code works without
it and switches the relay on when the two secrets exist. The owner then
created the TURN key ("scribblemax-voice") the same day, accepting the card
terms, and the secrets were set, so the relay is on. To rotate the key:
create a new one in the dashboard, rerun the two `wrangler secret put`
commands, then delete the old key. Speak-
your-guess (speech recognition) was built briefly and dropped at the owner's
request the same day.

Verified: a Chromium phone test with fake microphones connects two players,
detects speech, and shows mute and leave; the smoke test checks the relay
rules on the real Worker. Not verified: iOS (no fake microphone in
Playwright's WebKit) and the TURN path (no key configured).

## 2026-11-20: Word difficulty by rule, not by hand

Each of the 1,613 words is rated easy, medium or hard by a rule: one point
per extra word in a phrase, one for words over 10 letters, plus a weight per
pack (Actions 1.5; Places, Sports, Jobs, Party, India, NSFW 1; Objects,
Nature, Fantasy, Vehicles, Music 0.5; the rest 0). Under 1 is easy, 2 or more
is hard. Two short lists override it ("watermelon" easy, "dew" hard). First
attempt weighted length heavily and called "helicopter" and "watermelon"
hard, so length now counts only past 10 letters. Result: 885 easy, 450
medium, 278 hard (verified by script, 2026-11-20); the default General pack
alone has at least 24 words per level. The ratings are approximate
(assumed); fix any by adding it to an override list. Custom words skip the
filter, since the host chose them.

## 2026-11-20: Board shape 5:4

Every device shares one board shape, so on portrait phones (where the board
is as wide as the screen) only a taller shape makes it bigger. The owner
asked for "slightly bigger" on mobile: 5:4 gives +7% height on a 390px
phone and costs landscape screens about 6% width. Measured alternatives:
10:9 (+20% / -17%) and 1:1 (+33% / -25%). The shape lives in CANVAS_WIDTH
and CANVAS_HEIGHT (shared/protocol.ts) and --board-w / --board-h (CSS).

## 2026-11-20: Stroke batching every 50 ms

The drawer paints each segment locally at once and sends points in batches
every 50 ms. Per-pointer-event messages would multiply billed requests for no
visible gain. 50 ms (20 per second) looks smooth to watchers (assumed: judged
by eye in the browser check).

## 2026-11-20: Stepping away costs nothing at first

Phones drop their WebSocket whenever the screen locks or the player switches
apps, so a closed socket means "away", not "gone". Nothing is taken right
away; each consequence waits:

| Away player | Consequence                            | After  |
| ----------- | -------------------------------------- | ------ |
| Anyone      | chat says "X stepped away"             | 5 s    |
| Anyone      | seat and score removed                 | 30 min |
| The host    | host role passes to a connected player | 30 s   |
| The drawer  | turn ends ("the drawer left")          | 20 s   |
| All but one | game over                              | 30 s   |
| Everyone    | room deleted                           | 30 min |

The host role comes back: the room remembers its owner (the creator), and
when the owner returns they are host again, however long they were away.
Ownership moves only when the owner leaves on purpose or loses the seat.

A seat belongs to the browser, not the tab (seat token in localStorage).
Phones often "refresh" by reopening the invite link, which is a new tab;
with a per-tab token (sessionStorage, the first version) the host came back
as a stranger ("Ana 2") and the host seat sat empty. Reported by the owner
2026-11-20 as "refresh is glitching out the host". Regression test: "the
host reopening the link in a new tab is still the host" (fails on the old
code, verified). Cost: two tabs in one browser share a seat.

Away players are skipped as drawer and draw again the round after they
return. The one immediate effect: if everyone still connected has guessed,
the turn ends, since it has nothing left to wait for.

This replaces the first rule (same day) that passed the host role on at once
and ended the drawer's turn at once, which punished every locked screen.
The cost: a lobby can wait up to 30 s for an absent host, and a turn up to
20 s for an absent drawer.

Anyone, not only the host, can take the room back to the lobby after a
game, so nobody is stuck waiting on the host to come back.

## 2026-11-20: Scoring

- Guesser: 300 for an instant guess, falling linearly to 50 at the buzzer,
  times the word's difficulty (see 2026-11-26 below), rounded to 5.
- Drawer: up to 200, times the share of eligible guessers who got it.
  Replaced on 2026-11-26.
- Hints: the host sets the most letters revealed, 0 to 5 (default 3),
  evenly spaced through the turn. Short words get fewer: never more than
  about half the letters, and the last hidden letter is never revealed.
- Word count (how many words the drawer picks from): 1 to 5, default 3.
- Word mode: "normal", or "hidden", where guessers see no blanks, letter
  count or hints until the turn ends. Hidden makes the game harder without
  any new rule, since the server simply leaves the hint out of their view.
- Settings added later get their defaults when an older saved room loads
  (`upgradeState`), so a deploy never breaks a room that is already open.

Simple and easy to explain. Tune after playing with friends.

## 2026-11-20: Word packs, NSFW and custom words

- Each pack is its own text file, toggled separately by the host.
- **NSFW** is a separate pack: off by default, host-only, and flagged with an
  18+ badge on the join page and in the lobby, so joiners know before they
  enter. Words are cheeky, not graphic.
- **Custom words** are a separate box, not a pack. They live only in the
  room's storage and disappear with the room. "Custom words only" ignores
  the packs.
- A game needs at least 10 usable words to start.
- Word lists ship in the client bundle so the lobby can show counts. They are
  public by design, as in any party game; only the chosen word is secret.

## 2026-11-20: Smoke test over real WebSockets before browser end-to-end tests

`scripts/smoke.mjs` plays a turn against the built Worker with scripted
players speaking the real protocol: 20 checks, including that the secret word
never reaches a guesser early. It runs in CI. A Playwright test with three
browsers is still planned (PENDING). The smoke test was mutation-tested:
leaking the word on purpose made it fail (verified, 2026-11-20).

## 2026-11-20: Name: Scribblemax

Built as "Doodle Dash" (placeholder), briefly renamed "Skribblemax", then
named **Scribblemax** by the owner the same day, matching the GitHub repo
`vaibhavshiroorkar/scribblemax`. The "c" spelling uses the ordinary word
"scribble" rather than echoing skribbl.io, an existing game in the genre.

The name lives in `package.json`, `wrangler.jsonc` (which sets the
workers.dev URL, so a rename after deploy changes the link friends use),
`index.html`, `Logo` in `src/client/App.tsx`, the share text in
`src/client/Lobby.tsx` and the README. Browser storage keys use the prefix
`smx.`.

## 2026-11-26: Scoring rewards hard words and quick guessers

The flat rule paid the same for "cat" as for "photosynthesis", and the
drawer earned the same whether people guessed in 5 seconds or 75.

- Guesser: the time score above, times 1 (Easy), 1.25 (Medium) or 1.5
  (Hard), plus +50, +25, +10 for the first three correct guesses.
- Drawer: the sum of the guess scores divided by everyone who could guess
  (a miss counts as 0). One number that grows with how many got it, how
  fast, and how hard the word was.
- Difficulty is no longer shown on the word choices. It still sets the
  score.

**Assumed**: the multipliers feel fair. Check by playing; tune the numbers in
`DIFFICULTY_MULTIPLIER` and `ORDER_BONUS` in `src/shared/game.ts`.

## 2026-11-26: Clear is undoable, one level deep

A clear stays in the canvas history as a marker with the drawing it hid
before it. Undo removes the marker and the drawing comes back. A second
clear drops everything before the first marker, so the history holds at
most two boards' worth of ops, and the server's op cap counts only what is
on the board now. Redo of an undone clear sends the clear again.

## 2026-11-26: Zoom is local and pinch-driven

Replaced the same day by "The drawer's zoom is shared, over a bigger
canvas" below. Kept for the 90 ms touch hold, which still applies.

Zoom changes only how big the board looks on one screen; it sends nothing.
The board area takes `touch-action: none` and handles two fingers itself
(pinch to zoom, drag to pan), because the browser's own page zoom would
also scale the toolbar and chat. A touch stroke waits 90 ms before its
first send, so a second finger in that window cancels it unseen.

**Assumed**: 90 ms is long enough to catch a two-finger start and short
enough that nobody notices the delay. Check on a real phone.

## 2026-11-26: Keyboard detection by height drop while typing

Neither iOS nor Android says when the on-screen keyboard is open. The app
sets `data-kb` on `<html>` when a text field has focus and the visible
height is under 80% of the tallest seen at that width. CSS uses it to hide
the players strip and tools, and to keep the sideways layout from kicking
in on Android, where the keyboard shrinks the page.

**Verified** in emulated Pixel 7 (Chromium) and iPhone 13 (WebKit) by
shrinking the viewport (`tests/e2e/mobile.spec.ts`). **Assumed** on real
phones; see PENDING.

## 2026-11-26: CI deploys main after the checks pass

Pushing used to run CI only, so the live site fell behind `main` until
someone ran `npm run deploy` by hand. Now a `deploy` job in `ci.yml` runs
after the `check` job passes, on pushes to `main` only. It calls the same
`npm run deploy` as a manual deploy, so the wrangler version comes from the
lockfile, not from a third-party action. A concurrency group keeps two
quick pushes from deploying out of order. The job ends with a smoke test of
the live URL, so a broken deploy shows as a red run.

Rejected: Cloudflare's Git integration (Workers Builds). It would deploy on
every push whether or not the tests pass.

## 2026-11-26: The drawer's zoom is shared, over a bigger canvas

Zooming out used to shrink the board on one screen, with grey around it.
The owner wanted zooming out to give the drawer more room, and everyone to
see it. Now the canvas is twice the board each way, with the board in the
middle, and the drawer's zoom and scroll (a "camera") go to everyone.

- The old board keeps its coordinates (0..800, 0..640), so 100% looks as
  before and a room open during the deploy keeps its drawing in place.
  The margin uses negative coordinates.
- Guessers follow the drawer and cannot zoom on their own. Two views (the
  drawer's and your own) would need a "follow the drawer" toggle; not
  worth it until someone asks.
- The camera is a zoom and a centre point, not pixels, so phones and
  desktops of any size show the same area.
- The drawer sends at most one camera message per 120 ms while it changes,
  about the same cost as drawing for that time.

**Assumed**: a bucket fill on the bigger canvas (2400 x 1920 pixels, four
times the old one) stays fast enough on a phone. Check on a real phone;
see PENDING.
