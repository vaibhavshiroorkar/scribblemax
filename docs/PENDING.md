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

- [ ] **Avatar builder** (asked 2026-11-20): pick color, eyes, mouth and an
      extra (hat, crown, glasses...) separately, plus a random button. Old
      saved avatars keep working.
- [ ] **Any color** (asked 2026-11-20): a custom color picker next to the
      palette, remembering recent custom colors.
- [ ] **New bucket icon** for the fill tool (asked 2026-11-20).
- [ ] **Gap sweep** (asked 2026-11-20): review the whole app for missing
      states, broken edges and rough spots; fix or list each one.
- [ ] **Readable display font** (asked 2026-11-20): replace the handwritten
      face, which is hard to read in word choices and titles.
- [ ] **Many more words** (asked 2026-11-20): grow every pack several times
      over and add new themed packs.
- [ ] **Keep players who step away** (asked 2026-11-20): a phone in the
      background must not lose its seat, score, host role or turn. Grace
      periods instead of instant consequences.
- [ ] **Anyone can return to the lobby after a game** (asked 2026-11-20),
      not only the host.
- [ ] **Color scheme demos** (asked 2026-11-20): a few palettes (and display
      fonts) shown side by side for the owner to pick; then apply the pick.
- [ ] **iOS and Android pass** (asked 2026-11-20): no input zoom on iOS,
      autocorrect off in the guess box, no pull-to-refresh or bounce while
      drawing, instant reconnect when the phone wakes, dead-socket detection,
      screen stays on during a game, sharp canvas on 3x screens, add to home
      screen. Test on WebKit (iPhone) and Chromium (Android) in CI.

## Next milestone: hardening (0.3.0)

- [ ] Measure the request count of one real game in the Cloudflare dashboard
      and replace the budget estimate in DECISIONS with the number.
- [ ] Browser end-to-end test (Playwright, three contexts): create, join by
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
- [ ] Sharper canvas on high-DPI screens (render at devicePixelRatio).
- [ ] Persist canvas ops in batches so a late joiner gets the full drawing
      even after eviction (see DECISIONS, "Canvas history in memory only").
- [ ] Movies and TV word pack (planned, not yet written).
- [ ] Grow the word packs; review for words that are too hard to draw.
- [ ] Check dark mode in the browser (styles exist, not yet looked at).
- [ ] Accessibility pass: keyboard play, screen-reader labels on the board.

## Suggestions (not planned yet)

- Optional custom subdomain instead of workers.dev.
- Choose a license if the repo goes public.
