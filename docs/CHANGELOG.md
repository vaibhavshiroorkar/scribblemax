# Changelog

Finished work, grouped by version, newest first.
Open work is in [PENDING](PENDING.md); reasons are in [DECISIONS](DECISIONS.md).

## Unreleased

- The repo is public, under the MIT license. Public repos run GitHub
  Actions for free, so CI and auto-deploy run again.
- A word or phrase in the top bar stays on one line, with a gap between
  words. On phones, two-word answers used to wrap onto a second line. A
  long phrase now shrinks to fit instead.
- The canvas is bigger than the board. Zooming out to 50% shows four times
  the area, and the drawer can draw anywhere on it. Everyone sees what the
  drawer sees: their zoom and scroll go to every player.
- Fixed: "Copy link" did nothing in in-app browsers (WhatsApp, Instagram)
  that block the clipboard. It now copies another way, or selects the link
  for a manual copy.
- Every push to `main` now deploys to the live site once CI passes,
  then smoke-tests it. Pull requests never deploy.
- Scoring: harder words pay more (Medium x1.25, Hard x1.5), the first three
  correct guesses get a bonus (+50, +25, +10), and the drawer earns the
  average guess score across all guessers, so fast guessing pays the drawer
  too.
- Zoom is two buttons, in and out, from 50% to 300%. Zoomed in, the board
  scrolls; zoomed out, it floats with room around it. Phones pinch to zoom
  and pan with two fingers; desktop zooms with Ctrl+scroll and + / - / 0.
  A chip on the board shows the zoom and fits it again on tap.
- Toolbar: on desktop the palette sits beside two rows of tools, so nothing
  runs off the bottom of the screen. On phones and short screens it is one
  row, and clear and zoom sit in a "more" menu. There is no brush button:
  picking a size picks the brush.
- Drawing feels smoother: strokes are drawn as curves, and on desktop the
  cursor is a ring the size of the brush. A second finger landing right
  after the first starts a pinch instead of leaving a dot.
- Clear can be undone (the latest clear only).
- Word packs: a Select all option. It leaves the 18+ pack as it was.
- Word choices no longer show their difficulty.
- Reactions fold into one button on the board until you open them.
- Players no longer show "(you)"; your own chip is marked by its color.
- Phones with the keyboard open hide the players strip, the drawing tools and
  the reactions so the board and guess box both fit, on iOS and Android.
- Fixed: a fill inside a stroke of the same color left a pale ring at the
  stroke's soft edge.
- Fixed: on Android, a phone held upright with the keyboard open could switch
  to the sideways layout.

## 0.5.0 (2026-11-25): Reactions, sound, themes, redo

- Reactions: guessers can like or dislike a drawing and send floating emoji.
- Sound effects (your turn, correct guess, last 10 seconds, game over,
  reactions) with a mute button, and confetti.
- Light and dark theme button in the top bar.
- Drawing: redo, keyboard shortcuts, a zoom-out mode, and saving the drawing
  as a PNG.
- Difficulty is now any mix of Easy, Medium and Hard.
- Turn results show guess order and can be minimized to see the drawing.
  Player rows have host, drawing and guessed badges. The top bar names the
  drawer.
- Word choices show a difficulty badge. Custom words show a live preview.
- Word packs grew to about 2,500 words. The India pack is gone.
- Reactions are limited to six fixed emoji, from guessers, during drawing.
  They have their own rate limit, so they no longer block guesses. Each player
  has one vote per turn, and hints no longer reset the count.
- Fixed: guessers missed the redo of a long stroke (over 40 batches).
- Fixed: word choice badges rated every word as a General word.

## 0.4.1 (2026-11-20): Host survives refreshes, pack dropdown

- Fixed: refreshing could cost the host their role. A seat now belongs to
  the browser, not the tab, so reopening the invite link (a new tab) or a
  phone discarding the tab gets the same seat back. The room remembers its
  owner, who gets the host role back on return.
- A quick refresh no longer posts "stepped away" and "is back" in chat; the
  notice waits 5 seconds.
- Voice: the speaking indicator for other players reads the connection's
  own audio level; the Web Audio route missed about one time in six.
- Word packs are one dropdown in the lobby: a summary line when closed
  ("General, Animals +1 more", 18+ badge when NSFW is on), a scrolling
  checklist when open. The grid of 17 packs took over the screen.

## 0.4.0 (2026-11-20): Bigger board, difficulty, voice chat

- Voice chat: tap the headset by the chat box to join; mute and leave
  buttons appear. Chips show who is in voice, who is muted, and who is
  speaking. Audio goes directly between players (WebRTC); the server only
  passes the set-up messages, to voice members only. Players on networks
  that block direct audio go through Cloudflare's TURN relay (key created by
  the owner, stored as Worker secrets TURN_KEY_ID and TURN_KEY_API_TOKEN).
- Word difficulty in the lobby: Mixed (default), Easy, Medium or Hard. Every
  pack word is rated by a rule (phrases and harder packs score higher; long
  single nouns stay easy) plus hand-made exceptions in
  src/shared/difficulty.ts. Custom words are always included. Pack counts in
  the lobby follow the chosen difficulty.
- Bigger drawing board. Desktop: players and chat share one right column and
  the board fills the rest at full height (1440x900: 834x626 to 1051x788).
  Landscape phones: the top bar moves beside the board, which now runs top
  to bottom (844x390: 424x318 to 496x372). Portrait phones: the board runs
  edge to edge (390 wide: 370x278 to 390x293). Desktop palette in 12
  columns so the toolbar stays one row.
- Board shape 5:4 (800x640 units, was 4:3) so portrait phones get a taller
  board (390 wide: 293 to 312 tall); landscape screens lose about 6% width.
- Deleted the stray `skribblemax` Worker left by a mis-timed deploy during the
  rename; only `scribblemax` remains.

## 0.3.0 (2026-11-20): Options, avatars, words, phones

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
- iOS and Android: guess box with autocorrect and autocapitalize off; no page
  zoom when tapping a field on iOS; no pull-to-refresh or bounce; no text
  selection or long-press menus on the board.
- Phones reconnect the moment the game comes back on screen or the network
  returns, and a heartbeat every 20 s replaces sockets that died silently
  while the phone slept (the server answers without waking up).
- The screen stays on during a game (wake lock, Android and iOS 16.4+).
- The board renders at 1.5x for sharp lines on high-density screens.
- Add to Home Screen: app manifest, icons and theme colors for iOS and
  Android.
- Phone tests in CI: Playwright on WebKit (iPhone 13) and Chromium (Pixel 7),
  6 tests each.
- Display font is now Lilita One (chunky and easy to read) in place of the
  handwritten Gochi Hand; colors stay Sketchbook. Picked from the demos in
  docs/design/color-schemes.html.
- Leave lobby (and Leave on the game-over card) frees your seat at once.
- A second player with a taken name becomes "Ben 2".
- An expired room says so instead of reconnecting forever; a refused join
  (room full) says why instead of hanging on "Joining".
- Clearing the drawing takes a second tap, since clear cannot be undone.
- Plain-words network errors, with Try again on the join page.
- Android phones buzz when it is your turn to pick a word.
- 20 phone tests (10 each on WebKit and Chromium).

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
