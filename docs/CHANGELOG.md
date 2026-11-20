# Changelog

Finished work, grouped by version, newest first.
Open work is in [PENDING](PENDING.md); reasons are in [DECISIONS](DECISIONS.md).

## Unreleased

Nothing yet.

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
