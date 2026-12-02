#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "${SCRIPT_DIR}"

# Install the @taliferro/ui version the lockfile asks for, if it isn't already
# (deploys never reinstall packages otherwise). No-op when it matches.
./scripts/ensure-ui-package.sh

trap 'echo "Deploy aborted - a previous step failed, nothing was deployed." >&2' ERR

echo "Running Find production hosting deploy"
echo "Firebase project context: taliferrotech"
firebase use taliferrotech

# The tests start Find on localhost:4200, but if something is already there
# they test that instead (an Outreach dev server failed all 19, 2026-12-02).
if lsof -nP -iTCP:4200 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "" >&2
  echo "Port 4200 is already in use by another app, so the tests can't start Find there:" >&2
  lsof -nP -iTCP:4200 -sTCP:LISTEN >&2 || true
  echo "" >&2
  echo "Stop that app (Ctrl+C in its terminal, or quit it) and run ./deploy.sh again." >&2
  exit 1
fi

echo "Running unit tests..."
npm run test:ci

echo "Running end-to-end tests (Cypress against a local dev server)..."
npm run e2e

echo "Building the production Find bundle..."
npm run build

echo "Deploying Find to Firebase Hosting site todd-find..."
firebase deploy --project taliferrotech --only hosting:todd-find

echo "Find hosting deploy complete."

if [ -n "$(git status --porcelain)" ]; then
  echo "Committing pending changes (deploy succeeded)..."
  git status --short
  git add -A
  git commit -m "chore: commit pending changes after successful production deploy"
else
  echo "Working tree is clean, nothing to commit."
fi

firebase projects:list
