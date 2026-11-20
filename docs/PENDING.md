# Pending

Open work, in rough priority order. When an item is done, move it to the
Unreleased section of [CHANGELOG](CHANGELOG.md) in the same commit.

## Needs the owner

- [ ] **Delete the stray `skribblemax` Worker?** It was deployed by mistake
      under the earlier name, just before the rename to Scribblemax, and is
      live at `skribblemax.<subdomain>.workers.dev`. Remove with
      `npx wrangler delete --name skribblemax` (cannot be undone).
- [ ] **Play test with friends.** Note anything confusing, slow or unfair.
      Include at least one iPhone and one Android phone, and type a guess on
      each: the keyboard handling was only tested by shrinking an emulated
      browser window, not with a real on-screen keyboard.

## In progress

- [ ] **Gap sweep** (asked 2026-11-20): review the whole app for missing
      states, broken edges and rough spots; fix or list each one.
- [ ] **Pick a color scheme and font** (owner): four directions are drawn
      in [design/color-schemes.html](design/color-schemes.html), each with its
      own display font, which also settles the request for a more readable
      font than the handwritten one. Apply the pick once chosen.

## Next milestone: hardening (0.3.0)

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

## Game features (0.4.0 and later)

- [ ] Vote-kick (majority), alongside the host kick that exists now.
- [ ] Sound effects (correct guess, tick in last 10 s), with a mute toggle.
- [ ] Test the silent dead-socket recovery (heartbeat) on a real phone:
      lock it for a minute mid-game, unlock, and check it rejoins at once.
- [ ] Persist canvas ops in batches so a late joiner gets the full drawing
      even after eviction (see DECISIONS, "Canvas history in memory only").
- [ ] Movies and TV word pack (planned, not yet written).
- [ ] Grow the word packs; review for words that are too hard to draw.
- [ ] Check dark mode in the browser (styles exist, not yet looked at).
- [ ] Accessibility pass: keyboard play, screen-reader labels on the board.

## Suggestions (not planned yet)

- Optional custom subdomain instead of workers.dev.
- Choose a license if the repo goes public.
