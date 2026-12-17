# Pending

Open work, in rough priority order. When an item is done, move it to the
Unreleased section of [CHANGELOG](CHANGELOG.md) in the same commit.

## Needs the owner

- [ ] **GitHub Actions stopped running (2026-12-17).** GitHub refused to
      start the CI job: "recent account payments have failed or your
      spending limit needs to be increased". The repo is private, so its
      runs use the account's monthly free minutes. Until this is fixed in
      GitHub's Billing settings, nothing auto-deploys: run `npm run deploy`
      after the pre-push checks pass. Making the repo public would also
      make Actions free.
- [ ] **Try voice chat on a real iPhone.** Playwright's WebKit has no fake
      microphone, so iOS voice is untested.
- [ ] **Try pinch zoom and the keyboard layout on real phones** (one iPhone,
      one Android): pinch and pan with two fingers while drawing, and type
      a guess with the board in view. Only emulated so far.
- [ ] **Play test with friends.** Note anything confusing, slow or unfair.
      Include at least one iPhone and one Android phone, and type a guess on
      each: the keyboard handling was only tested by shrinking an emulated
      browser window, not with a real on-screen keyboard.

- [ ] **Try the bigger canvas on a real phone**: zoom out to 50%, bucket
      fill a large empty area, and check it does not lag. Only measured in
      emulated browsers on a desktop.
- [ ] **Try "Copy link" inside WhatsApp's or Instagram's browser** on a
      phone. The fallback was tested only in the Claude app's browser pane.

## Next milestone: hardening (0.6.0)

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

## Game features (0.7.0 and later)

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
