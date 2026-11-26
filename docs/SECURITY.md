# Security

Scribblemax runs a public service and accepts untrusted input from every
player. This page lists what is worth protecting, each threat, its guard and
its status. Review it whenever an input path or a dependency changes.

Labels: **verified** (checked, with how), **assumed** (believed, not checked),
**unknown**.

## What is worth protecting

- **Fair play**: the secret word must reach only the drawer and people who
  already guessed it.
- **Players' browsers**: nothing a player types may run as code on someone
  else's screen.
- **The free-tier quota**: if someone burns the daily request cap, nobody can
  play until 00:00 UTC.
- **Seats**: one player must not be able to take over another's seat.

There are no accounts, passwords, emails or payments. The only personal data
is a nickname and chat, which vanish with the room (30 minutes after the last
player leaves).

## Threats and guards

| Threat                                                          | Guard                                                                                                                                                                                                 | Status                                                                                                                   |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Guesser reads the word from network traffic                     | Server builds a separate view per player; the word is only in the drawer's and knowers' views. Word choices go to the drawer only.                                                                    | Verified: smoke test checks every frame a guesser receives; mutation test confirmed the check fails when the word leaks. |
| Someone who guessed tells the others in chat                    | Their messages (and the drawer's) go only to other people who know the word.                                                                                                                          | Verified: unit test and smoke check "knowers' chat hidden from guessers".                                                |
| Script injection via name, chat or custom words (XSS)           | Preact renders all of it as text, never HTML. No `dangerouslySetInnerHTML` anywhere.                                                                                                                  | Verified by code search on 2026-11-20.                                                                                   |
| Malformed or oversized messages crash or bloat the room         | zod schema per message type; frames over 16 KB dropped before parsing; caps on name (20), chat (120), ops per message (40), points per op (1,000), custom words (500 x 30 chars), stored ops (4,000). | Verified: unit tests for rejected shapes; smoke test for invalid messages.                                               |
| Non-drawer draws, or non-host changes settings, starts or kicks | Every action checks the sender's role in `game.ts` or `room.ts`.                                                                                                                                      | Verified: unit tests and smoke checks.                                                                                   |
| Chat or stroke flooding                                         | Per-player token buckets: chat 5 burst then 1 per second; drawing 40 burst then 25 per second.                                                                                                        | Assumed adequate: limits exist but no load test yet. Buckets reset if the object is evicted.                             |
| Seat takeover                                                   | Seats are bound to a random 128-bit token (crypto.randomUUID) that is never sent to other players. Player ids shown to others are separate.                                                           | Verified by code review: `viewFor` never includes `token`.                                                               |
| Guessing a room code to crash a private game                    | 31^6 (about 887 million) codes; rooms expire when empty. Anyone with the code can join, as intended: the link is the invite.                                                                          | Assumed acceptable for friends' games. No per-IP limit on lookups.                                                       |
| Exhausting the free tier (mass room creation, socket spam)      | None beyond per-player rate limits. Cloudflare's own DDoS protection is in front of Workers.                                                                                                          | **Open.** See PENDING: per-IP limits on room creation, and a friendly "server busy" page when the cap is hit.            |
| Cross-site WebSocket hijacking                                  | Not applicable: no cookies or ambient credentials. A socket from another site gains nothing a direct connection would not.                                                                            | Assumed, by design.                                                                                                      |
| Dependency compromise                                           | Lockfile pinned; `npm ci` in CI; 0 known vulnerabilities at install (verified: `npm install` output, 2026-11-20).                                                                                     | Ongoing: rerun `npm audit` when updating.                                                                                |
| Adult words shown to people who did not choose them             | NSFW pack is off by default, host-only, and shows an 18+ badge on the join page before joining and in the lobby.                                                                                      | Verified in the browser on 2026-11-20 (desktop and phone screenshots).                                                   |
| Voice set-up messages used to spam or probe other players       | Only relayed between two players who are both in voice; offers capped at 12 KB, candidates at 1 KB; rate limited (80 burst, 30 per second).                                                           | Verified: unit tests for limits; smoke checks that non-members are refused and messages to non-members are dropped.      |
| Someone moves everyone's view, or floods view updates           | Only the current drawer's `camera` is relayed; zod bounds the zoom (0.5 to 3) and the position (inside the canvas); rate limited (10 burst, 10 per second).                                           | Verified: smoke check that a guesser's camera is dropped and the drawer's reaches everyone.                              |
| Reactions used to leak the word to guessers                     | Only six fixed emoji pass validation, only from non-drawers while drawing, on their own rate limit (5 burst, 2 per second).                                                                           | Verified: unit tests and smoke checks.                                                                                   |
| Someone spends the TURN relay allowance                         | Credentials go only to seated players who join voice, over their socket; they expire after 4 hours. No credentials at all until the owner adds a TURN key.                                            | Assumed adequate for a friend group; a leaked credential works until it expires.                                         |
| Voice audio overheard by the server                             | Audio never touches the game server: WebRTC encrypts it end to end between players (DTLS-SRTP), and a TURN relay forwards encrypted packets.                                                          | Assumed, from how WebRTC works; not independently checked.                                                               |

## Reporting a problem

Open a private security advisory on the GitHub repository, or tell the
maintainer directly. Please do not post working exploits in public issues.
