#!/usr/bin/env bash
# Runs the same steps as .github/workflows/ci.yml, in the same order.
# Called by .githooks/pre-push; run it by hand with: bash scripts/ci_local.sh
set -euo pipefail
cd "$(dirname "$0")/.."

step() { printf '\n== %s\n' "$1"; }

step "lockfile in sync";   npm ci --ignore-scripts --dry-run >/dev/null
step "format";             npm run format:check
step "lint";               npm run lint
step "typecheck";          npm run typecheck
step "unit tests";         npm test
step "build";              npm run build
step "smoke (real Worker)"; npm run smoke:local
step "phones (WebKit + Chromium)"; npm run e2e

printf '\nAll CI steps passed.\n'
