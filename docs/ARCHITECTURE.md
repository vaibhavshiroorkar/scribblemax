# Architecture

## The shape

```
 Browser (Preact)                      Cloudflare
 +-----------------+   HTTPS    +------------------------------+
 | static app      | <--------- | Workers Assets (dist/client) |
 |                 |            +------------------------------+
 |                 |   POST /api/rooms     +---------+
 | Home / Join     | --------------------> | Worker  | -- create(code) --+
 |                 |   GET /api/rooms/X    | index.ts| -- info() --------+
 |                 |                       +---------+                   |
 |                 |   WS /api/rooms/X/ws       |  fetch (upgrade)       v
 | useRoom.ts      | <=========================>+--------> +------------------------+
 |  Canvas, Chat   |   JSON messages                      | Room Durable Object X  |
 +-----------------+                                      |  room.ts  (sockets,    |
                                                          |   storage, alarm)      |
                                                          |  game.ts  (rules)      |
                                                          +------------------------+
```

- **One Worker** serves both the built client and the API. Workers Assets
  answers static files first; `run_worker_first: ["/api/*"]` sends API calls
  to `src/worker/index.ts`. Unknown paths like `/r/KS2326` fall back to
  `index.html`, and the client router takes over.
- **One Durable Object per room.** `idFromName(code)` maps a room code to
  exactly one object, anywhere in the world. Every socket for that room lands
  in the same single-threaded instance, so there are no races between players
  and no database.
- **Rules are separate from plumbing.** `src/shared/game.ts` holds every rule
  as functions over a plain state object. `room.ts` only moves bytes: parse,
  validate, call a rule, save, broadcast.

## Game state machine

```
            start (host, >= 2 players, >= 10 words)
  lobby ----------------------------------------> choosing
    ^                                              |   ^
    | playAgain (anyone)        drawer picks, or   |   | next drawer
    |                           15 s timeout       v   | (6 s pause)
  gameOver <----- last turn of ---------------- drawing  |
             <--- last round        time up,    |        |
                                    all guessed,v        |
                                    drawer left  turnEnd -+
```

Also: if fewer than 2 players stay connected for 30 s during a game, it jumps to
`gameOver`.

A round gives every player who was connected when the round started one turn,
in join order. Players who join mid-round can guess at once and draw from the
next round.

## What happens on each event

| Event                                              | Server does                                                                                                                                                                |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Socket opens                                       | `acceptWebSocket` (hibernatable). Nothing else until `join`.                                                                                                               |
| `join`                                             | Find the seat by token or make a new one. Close any older socket for the same seat ("newest tab wins"). Send the canvas history, then broadcast views.                     |
| `chat`                                             | During drawing: correct guess scores and may end the turn; one-typo guess gets a private "close!"; people who know the word talk only to each other. Otherwise plain chat. |
| `draw`                                             | Only from the current drawer while drawing. Append to the in-memory history, relay to everyone else. Never written to storage.                                             |
| `settings`, `start`, `choose`, `kick`, `playAgain` | Call the rule; reply with an error if the rule refuses.                                                                                                                    |
| Socket closes                                      | Mark the player away. Seat, score, host role and turn are kept; grace periods in DECISIONS. The owner gets the host role back on return.                                   |
| Alarm                                              | `tick()`: reveal hint letters, end phases on time, apply the away grace periods, delete the room after 30 min empty. Then set the next alarm.                              |

After every action, `commit()` compares the serialized state with a snapshot
taken before. If anything changed, it saves, reschedules the alarm, and sends
each player their own view. Chat-only messages change nothing, so they cost no
storage write.

## Views: who sees what

`viewFor(state, playerId)` builds a separate view per player. It is the only
way state leaves the server, so secrets are enforced in one place:

| Field                | Drawer         | Guesser (not yet) | Guesser (got it) | Everyone at turn end |
| -------------------- | -------------- | ----------------- | ---------------- | -------------------- |
| `word`               | yes            | no                | yes              | yes                  |
| `hint` (`___ _____`) | yes            | yes               | yes              | full word            |
| `wordChoices`        | while choosing | no                | no               | no                   |
| custom words text    | host only      |                   |                  |                      |
| seat tokens          | never          | never             | never            | never                |

The smoke test checks that the word never appears in any frame a guesser
receives before they guess.

## Protocol

All messages are JSON. Full types: `src/shared/protocol.ts`.

Client to server (each validated with zod):

| `t`         | Fields                | Notes                                                      |
| ----------- | --------------------- | ---------------------------------------------------------- |
| `join`      | `token, name, avatar` | `token` is a random per-tab secret, kept in sessionStorage |
| `settings`  | `patch`               | host only, lobby only                                      |
| `start`     |                       | host only                                                  |
| `choose`    | `index` 0-2           | drawer only                                                |
| `chat`      | `text` (1-120 chars)  | also how you guess                                         |
| `draw`      | `ops` (1-40)          | drawer only                                                |
| `camera`    | `camera {z, x, y}`    | drawer only: the drawer's zoom and view, see below         |
| `kick`      | `playerId`            | host only                                                  |
| `playAgain` |                       | anyone, from game over                                     |

Server to client: `view` (the room as you see it), `chat` (one line), `draw`
(ops to append), `canvas` (replace the whole canvas), `camera` (the drawer's
view), `error` (a rule said no), `kicked`.

Heartbeat: the client sends the plain text `ping` every 20 s and the runtime
answers `pong` without waking the room (see DECISIONS).

Close codes the client treats as final (no reconnect): 4001 replaced by
another tab, 4003 kicked, 4404 room gone.

### Drawing ops

The board is 800 x 640 units (5:4) on every device; each client scales it.
The canvas around it is twice that each way (`WORLD` in `protocol.ts`): x
from -400 to 1200, y from -320 to 960. At 100% zoom you see the board; at
50% the whole canvas. Zoom 1 at the board's centre is the default view.

The drawer's view is a `camera {z, x, y}`: the zoom and the world point in
the middle of the screen. Every screen has the board's 5:4 shape, so the
same camera shows the same area on a phone and a desktop. The drawer sends
it at most every 120 ms while it changes; the server keeps the latest for
late joiners and forgets it when a new turn clears the canvas. Everyone
else follows it and cannot zoom or pan on their own. The math is in
`src/client/camera.ts`.

- `line {s, c, w, p}`: a stroke segment. `s` is the stroke id, `p` a flat
  `[x0, y0, x1, y1, ...]` list. The drawer streams a stroke as several `line`
  ops every 50 ms, each starting at the previous op's last point so they join.
  Two numbers is a dot.
- `fill {s, c, x, y}`: bucket fill from a point, with a small tolerance so
  antialiased edges fill cleanly. It also paints up to 2 pixels into a
  stroke's soft edge, so no pale ring is left.
- `undo`: remove the latest clear marker, or else all ops of the latest
  stroke id.
- `clear`: hide everything before it. It stays in the history as a marker,
  so one undo brings the drawing back; a later clear drops what the earlier
  one hid.

`applyOps` in `src/shared/drawing.ts` is the single implementation of these
rules, used by the server and every client, so all copies of the history stay
the same.

## Voice chat

Audio goes directly between players over WebRTC; the room only introduces
them. A player taps the headset, the browser asks for the microphone, and
the client sends `{t: "voice", state: "on"}`. The room marks them in voice
(everyone's view shows it) and replies with `ice`: where to find routes
(STUN, plus TURN relay credentials when configured).

For every pair in voice, the player with the smaller id sends an `offer`
through the room (`rtc` messages), the other answers, and both trade ICE
candidates the same way. The room passes `rtc` messages only between two
players who are both in voice. Mute disables the microphone track and sets
state `muted`. A dropped socket takes the player out of voice; on
reconnect the client closes its audio links and rejoins from scratch.
Code: `client/voice.ts`, `onRtc` and `iceServers` in `worker/room.ts`.

## Hibernation and persistence

Cloudflare may evict an idle Durable Object from memory while keeping its
sockets open. That keeps idle rooms free, but memory can vanish between any
two events. The design copes like this:

- Game state: saved to Durable Object storage after every change, reloaded in
  the constructor.
- Which player owns a socket: stored in the socket's attachment
  (`serializeAttachment`), which survives eviction.
- Timers: the storage alarm, never `setTimeout`.
- Canvas history: memory only, on purpose. Clients keep their own copy; the
  server's copy only serves late joiners. See DECISIONS.
- Rate-limit buckets: memory only. Losing them on eviction just resets the
  limits.

## Client structure

| File                                                    | Job                                                                                               |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `App.tsx`                                               | Routes: home (`/`) and room (`/r/CODE`). The join card shows the 18+ badge.                       |
| `useRoom.ts`                                            | Owns the socket: join on connect, reconnect with backoff, hold the view, chat and canvas history. |
| `Canvas.tsx`                                            | Pointer input, stroke batching, toolbar. Draws locally at once, sends in batches.                 |
| `voice.ts`                                              | Voice chat: microphone, one WebRTC link per player, mute, speaking meter.                         |
| `wakeLock.ts`                                           | Keeps the screen on during a game.                                                                |
| `viewport.ts`                                           | Publishes the visible screen height as `--app-h`, so the layout fits above the phone keyboard.    |
| `Icons.tsx`                                             | Line icons for the drawing tools.                                                                 |
| `render.ts`                                             | Paints ops; flood fill.                                                                           |
| `Lobby.tsx`                                             | Invite link, settings, word packs, custom words, start.                                           |
| `TopBar.tsx`, `Players.tsx`, `Chat.tsx`, `Overlays.tsx` | The game screen.                                                                                  |
| `identity.ts`                                           | Profile in localStorage, seat token in sessionStorage, both wrapped against blocked storage.      |

Drawing messages reach the canvas through listeners, not Preact state, so 20
or more stroke messages a second never re-render the app.
