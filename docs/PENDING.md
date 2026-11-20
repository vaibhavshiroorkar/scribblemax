# Pending

Open work, in rough priority order. When an item is done, move it to the
Unreleased section of [CHANGELOG](CHANGELOG.md) in the same commit.

## Needs the owner

- [ ] **Pick the final name.** Then rename in `package.json`, `wrangler.jsonc`
      (changes the workers.dev URL), `index.html` title, `Logo` in
      `src/client/App.tsx`, the share text in `src/client/Lobby.tsx`, the README
      and the folder.
- [ ] **First deploy.** Run `npx wrangler login` (interactive, opens a
      browser), then `npm run deploy`. Then `npm run smoke -- <url>` against the
      live site.
- [ ] **GitHub repo.** Decide public or private, create it, push, and confirm
      the CI run passes there.
- [ ] **Play test with friends.** Note anything confusing, slow or unfair.

## Next milestone: hardening (0.2.0)

- [ ] Measure the request count of one real game in the Cloudflare dashboard
      and replace the budget estimate in DECISIONS with the number.
- [ ] Browser end-to-end test (Playwright, three contexts): create, join by
      link, draw, guess, late joiner sees the canvas, refresh mid-turn keeps the
      seat. Run in CI.
- [ ] Worker-level tests with `@cloudflare/vitest-pool-workers`: alarm-driven
      turn end, state reload after eviction, room expiry.
- [ ] Friendly "server busy, try after 00:00 UTC" message when the free-tier
      cap is hit, instead of a generic failure.
- [ ] Per-IP rate limit on room creation (SECURITY: free-tier exhaustion).

## Game features (0.3.0 and later)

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
