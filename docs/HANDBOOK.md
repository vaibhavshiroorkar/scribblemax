# Handbook

The entry point for working on Scribblemax. Each topic has one home; this page
links to it.

| Question                                                       | Where                           |
| -------------------------------------------------------------- | ------------------------------- |
| What is this, how do I run, test, deploy it?                   | [README](../README.md)          |
| How does it work inside? Message flow, state machine, protocol | [ARCHITECTURE](ARCHITECTURE.md) |
| Why is it built this way?                                      | [DECISIONS](DECISIONS.md)       |
| What could go wrong security-wise, and what guards it?         | [SECURITY](SECURITY.md)         |
| What is left to do?                                            | [PENDING](PENDING.md)           |
| What changed in each version?                                  | [CHANGELOG](CHANGELOG.md)       |

## Everyday tasks

**Add or edit words.** Edit a file in `src/shared/words/`. One word or phrase
per line, `#` starts a comment. `npm test` checks every pack still has at least
10 unique words.

**Add a word pack.** Create `src/shared/words/<id>.txt`, then add the id to
`PACK_IDS` and an entry to `PACKS` in `src/shared/words.ts`. The lobby lists it
automatically. Set `adult: true` for anything that needs the 18+ badge.

**Change a rule** (scoring, timers, hints). All rules live in
`src/shared/game.ts`, with the constants at the top. Write the test in
`tests/unit/game.test.ts` first and watch it fail.

**Add a message type.** Add it to `clientMessageSchema` (client to server) or
`ServerMessage` (server to client) in `src/shared/protocol.ts`, handle it in
`src/worker/room.ts` and `src/client/useRoom.ts`, and add a smoke check.

**Change Worker config** (`wrangler.jsonc`). Run `npm run cf-typegen` after,
so `Env` types match. Durable Object class renames need a new migration tag.

## Ground rules

- Game rules stay pure. `game.ts` takes `now` and `rng` as arguments and never
  touches sockets, storage or the real clock. That is what keeps it testable.
- The server is the only authority. Clients send intents ("I guess X"); the
  server decides what happened. Never send a client something it should not
  know (see the "word never sent" smoke checks).
- Every bug fix gets a regression test that fails first.

## Mistakes log

What went wrong, how it was caught, what it cost, and the fix.

**2026-11-26: "Copy link" did nothing in in-app browsers.**
The button used the clipboard API, with `window.prompt` as the fallback.
Browsers inside apps (and the Claude app's pane) refuse the clipboard API
and silently block prompts, so a click did nothing visible. Reported by the
owner; reproduced in the pane, where the console showed "Write permission
denied". Cost: friends had to copy the link by hand. Fix: fall back to
`execCommand("copy")` on the link box, then leave the link selected and
say so. Unit tests cover each path; the fallback in real WhatsApp is in
PENDING.

**2026-11-20: late joiners would have seen a blank canvas.**
The server sends the canvas history on join, before the first view. The
Canvas component only mounts once a view exists, so it would have missed the
replay. Caught in code review before the first run, so it cost nothing. Fix:
`useRoom` owns the canvas history and `Canvas` reads it on mount. The smoke
test checks the replay message; a browser-level check is in PENDING.

**2026-11-20: a mutation test passed for the wrong reason.**
To prove the smoke test catches a leaked word, the word was leaked on purpose
and the test rerun. It still passed: `pkill` does not exist in Git Bash, so
the old server with the correct code kept running, and the new one failed to
start on the busy port. Caught by checking which process held port 4173.
Cost: one confusing run. Fix: `scripts/smoke-local.mjs` starts the server and
always kills its whole process tree, on Windows with `taskkill /T`. With that,
the mutation fails the test as it should.

**2026-11-20: lockfile rejected by `npm ci`.**
`npm install` wrote a `package-lock.json` that `npm ci` refused (nested
`@types/node` mismatch). CI on GitHub would have failed on the first push.
Caught by the lockfile step in `scripts/ci_local.sh`. Fix: reran `npm install`,
which repaired the lock.

**2026-11-20: four UI flaws found only in screenshots.**
Empty top bar in the lobby; the handwritten font made "0" look like "o" and
"155" like "1SS"; hint blanks merged into one line; a large gap under the
board on phones. All passed every test. Caught by driving two real browsers
(desktop and a 390 px phone) and reading the screenshots. Fix: lobby label,
numbers in the body font, one box per hint character, and `align-content:
start` on the stacked phone layout only (on desktop it would shrink the chat).

**2026-11-20: first GitHub CI run failed on the lockfile.**
`npm ci` on Linux rejected `package-lock.json`: two optional packages
(`@emnapi/core`, `@emnapi/runtime`) that Vite's native bindings need on
Linux were missing. The lock was made on Windows, where they are not needed,
so the local lock check passed. `npm ci --os=linux` on Windows did not
reproduce it either. Caught by the first CI run on GitHub. Cost: one red run.
Fix, in two steps: a fresh lockfile added the packages, but then Windows
`npm ci` rejected it over a nested `@types/node`; a second `npm install`
repaired that and dropped the packages again. This npm (11.6) cannot write
one lock that suits both. So `@emnapi/core` and `@emnapi/runtime` are now
direct, exact-pinned dev dependencies, which every install keeps. When
updating Vite or rolldown, bump them to the versions their bindings ask for.
A local Linux check would need Node inside WSL, which this machine lacks.
