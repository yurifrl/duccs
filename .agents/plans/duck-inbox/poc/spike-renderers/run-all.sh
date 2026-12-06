#!/usr/bin/env bash
# Reproduces every observation recorded in RESULT.md.
# Usage: ./run-all.sh            (TYPECHECK=0 to skip the tsc check)
set -euo pipefail
cd "$(dirname "$0")"

echo "### bun install"
bun install

if [[ "${TYPECHECK:-1}" == "1" ]]; then
  echo
  echo "### tsc --noEmit (adapter type check)"
  bunx tsc --noEmit
fi

echo
echo "### adapter size"
bun run scripts/loc.ts

for s in \
  scripts/01-claim1-render.tsx \
  scripts/02-claim2-prompts.tsx \
  scripts/03-claim3-edit.tsx \
  scripts/04-claim4-validation.tsx \
  scripts/05-versions.ts \
  scripts/06-props-guard.ts \
  scripts/07-openui-key-warning.tsx; do
  echo
  echo "### $s"
  bun run "$s"
done
