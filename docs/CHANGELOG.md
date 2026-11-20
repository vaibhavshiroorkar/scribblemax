# Changelog

Finished work, grouped by version, newest first.
Open work is in [PENDING](PENDING.md); reasons are in [DECISIONS](DECISIONS.md).

## Unreleased

- Lobby options: word count (the drawer picks from 1 to 5 words), hints
  (0 to 5 letters revealed), and word mode (normal, or hidden: guessers see
  no blanks or letter count).
- Rooms saved by an older version load with defaults for new settings.
- Avatar builder: body color (16), eyes (8), mouth (7) and an extra (8:
  party hat, crown, glasses, shades, bow, headphones, moustache). Old saved
  avatars convert automatically.
- Any color: a rainbow swatch opens the device's color picker; recent custom
  colors stay in the palette.
- Clearer paint bucket icon for the fill tool.
- Players who step away (screen locked, app switched) keep their seat and
  score for 30 min. The host role passes on only after 30 s away, a drawer's
  turn waits 20 s, and a short-handed game waits 30 s before ending.
- Anyone can take the room back to the lobby after a game.
- Empty rooms are kept 30 min (was 10).
- Words: about 370 grew to 1,613. Every pack is larger, and ten themed packs
  are new: Sports, Jobs, Nature, Fantasy, Vehicles, Clothing, Music, Body,
  Party & holidays, and India. New packs start off; General is on by default.

## 0.2.0 (2026-11-20): Mobile UI

- Mobile layout: in a game the page is exactly one screen tall and never
  scrolls. Top bar, players strip, board, then chat with the guess box at
  the bottom.
- The board shrinks to stay visible when the phone keyboard opens (sized
  from the visible viewport, not 100vh).
- Drawing tools fit one row whenever the board is narrow: a color button
  that opens the palette, a size button that cycles sizes, icon tools.
  Tapping the board closes the palette.
- Landscape phones: board on the left at full height, players and chat on
  the right.
- Lobby on phones: players at the top, three settings per row, and the
  Start button pinned to the bottom of the screen.
- Hint blanks are drawn bars grouped by word, so long phrases wrap between
  words and every letter is countable.
- 44 px touch targets for tools and the kick button; no double-tap zoom on
  controls; safe-area padding for notched phones.
- Desktop: the board also fits the window height, so short laptop screens
  no longer scroll during a game.

## 0.1.1 (2026-11-20): Scribblemax, live

- Named Scribblemax (was the placeholder "Doodle Dash").
- Deployed to https://scribblemax.vaibhavjtgz.workers.dev; the 20-check smoke
  test passes against the live site.
- Code on GitHub: vaibhavshiroorkar/scribblemax (private), CI on every push.
- Lockfile regenerated so `npm ci` works on Linux (CI); CI actions moved to
  checkout v7 and setup-node v7 (Node 24 runtime).
- Smoke test explains a non-JSON answer (fresh deploy still propagating)
  instead of failing with a JSON parse error.

## 0.1.0 (2026-11-20): Base game

- Rooms: create, join by link or 6-character code, room info page with player
  count and an 18+ badge when the NSFW pack is on.
- Lobby: invite link with copy and share, host settings (rounds, draw time,
  max players), word packs toggled one by one, custom words box with a
  "custom words only" option.
- Word packs: General, Animals, Food, Objects, Places, Actions, NSFW (18+).
- Turns: drawer picks 1 of 3 words (auto-pick after 15 s), timed drawing,
  letter hints over time, early end when everyone guesses, 6 s results screen.
- Guessing in chat: case, accent and punctuation insensitive; private "close!"
  hint one typo away; people who know the word chat only among themselves.
- Scoring: faster guesses score more; drawer scores by share of correct guessers.
- Canvas: 16 colors, 4 sizes, brush, eraser, bucket fill, undo, clear; mouse,
  touch and pen; late joiners get the drawing replayed.
- Reconnect: refreshing keeps your seat and score for 60 s; host passes on
  when the host leaves; host can kick; empty rooms are deleted after 10 min.
- Final podium and "play again".
- Phone layout and dark-mode styles.
- 60 unit tests, a 20-check WebSocket smoke test against the real Worker, CI
  on GitHub Actions, and the same steps locally via `npm run ci` and a
  pre-push hook.
- Docs: README, handbook with mistakes log, architecture, decisions, security,
  pending.
