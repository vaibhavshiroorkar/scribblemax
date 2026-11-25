# Pending

Open work, in rough priority order. When an item is done, move it to the
Unreleased section of [CHANGELOG](CHANGELOG.md) in the same commit.

## Needs the owner

- [ ] **Try voice chat on a real iPhone.** Playwright's WebKit has no fake
      microphone, so iOS voice is untested.
- [ ] **Play test with friends.** Note anything confusing, slow or unfair.
      Include at least one iPhone and one Android phone, and type a guess on
      each: the keyboard handling was only tested by shrinking an emulated
      browser window, not with a real on-screen keyboard.

## Next milestone: hardening (0.5.0)

- [ ] Reactions accept any text up to 8 characters, so a modified client can
      leak a short word to guessers, outside the chat rules. Accept only the
      known emoji on the server, and check the phase and sender.
- [ ] Reactions share the chat rate limit: a few quick ones block a guess.
      Give them their own bucket. Votes also count every tap, so one player
      can like many times.
- [ ] Redo sends a whole stroke in one message. A stroke with more ops than
      MAX_OPS_PER_MESSAGE is rejected, so guessers do not see the redo.
- [ ] Word choice badges rate every word as General, so words from weighted
      packs (Actions and others) can show the wrong difficulty.
- [ ] Measure the request count of one real game in the Cloudflare dashboard
      and replace the budget estimate in DECISIONS with the number.
- [ ] Grow the phone tests (`tests/e2e`, done for one turn, reload, layout,
      heartbeat): a three-player game to the end, kick, vote, play again.
      Original item: browser end-to-end test (Playwright, three contexts): create, join by
      link, draw, guess, late joiner sees the canvas, refresh mid-turn keeps the
      seat. Include the layout check from the mobile pass: at 10 screen sizes
      (320x568 to 1920x1080), no page scroll and the board, guess box and
      toolbar fully on screen. Run in CI.
- [ ] Worker-level tests with `@cloudflare/vitest-pool-workers`: alarm-driven
      turn end, state reload after eviction, room expiry.
- [ ] Friendly "server busy, try after 00:00 UTC" message when the free-tier
      cap is hit, instead of a generic failure.
- [ ] Per-IP rate limit on room creation (SECURITY: free-tier exhaustion).

## Game features (0.6.0 and later)

- [ ] Away players count toward max players for 30 min, so a room can look
      full. Possible fix: let a new player take an away seat's place when the
      room is full. For now the host can kick away players.
- [ ] Vote-kick (majority), alongside the host kick that exists now.
- [ ] Test the silent dead-socket recovery (heartbeat) on a real phone:
      lock it for a minute mid-game, unlock, and check it rejoins at once.
- [ ] Persist canvas ops in batches so a late joiner gets the full drawing
      even after eviction (see DECISIONS, "Canvas history in memory only").
- [ ] Movies and TV word pack (planned, not yet written).
- [ ] Review the word packs for words that are too hard to draw.
- [ ] Check dark mode in the browser (styles exist, not yet looked at).
- [ ] Accessibility pass: keyboard play, screen-reader labels on the board.

## Suggestions (not planned yet)

- Optional custom subdomain instead of workers.dev.
- Choose a license if the repo goes public.
