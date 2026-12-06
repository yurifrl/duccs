#!/bin/bash
# Reproduces every check in RESULT.md. Run: bash run-all.sh 2>&1 | tee RUNLOG.txt
set -u
cd "$(dirname "$0")"
export BUN_INSTALL_CACHE_DIR="${BUN_INSTALL_CACHE_DIR:-}"

if [ -z "${AIHUB_API_KEY:-}" ]; then
	echo "AIHUB_API_KEY is not set — checks 1-4 and 6 need it." >&2
	exit 2
fi

run() {
	local label=$1
	shift
	echo
	echo "### $label"
	local started=$SECONDS
	"$@"
	local code=$?
	echo "exit=$code elapsed=$((SECONDS - started))s"
}

echo "### versions"
bun --version
date -u +"%Y-%m-%dT%H:%M:%SZ"

run "check1: real model calls a defined tool, then answers using the result" bun check1.ts
run "check2: submit -> first partial vs submit -> settled, three runs" bun check2.ts
run "check3: partial text streaming in watch, and its cadence" bun check3.ts
run "check4: partial tool-call arguments, real gateway" bun check4.ts
run "wire4: raw SSE — how many chunks carry tool-call arguments" bun wire4.ts
run "check4b: partial tool-call arguments over a chunked stream (local HTTP server)" bun check4b.ts
run "check5: kill -9 during the slow tool, resume in a fresh process" bash crash.sh
run "check6: two conversations concurrently, disjoint tool sets" bun check6.ts

echo
echo "### done"
date -u +"%Y-%m-%dT%H:%M:%SZ"
