#!/bin/bash
# check5: kill -9 the producer while the slow tool runs, then resume in a fresh process.
set -u
cd "$(dirname "$0")"
db=./crash-real.sqlite
marker=./marker-real.txt
rm -f "$db" "$db-wal" "$db-shm" "$marker" ./5a.out

bun check5a.ts "$db" "$marker" > 5a.out 2>&1 &
pid=$!
for _ in $(seq 1 300); do grep -q SUBMITTED 5a.out 2>/dev/null && break; sleep 0.1; done
# Wait until the tool itself has started (marker line "start resume"), i.e. the slow tool is running.
for _ in $(seq 1 300); do grep -q "^start resume" "$marker" 2>/dev/null && break; sleep 0.1; done
sleep 0.5
kill -9 "$pid" 2>/dev/null
wait "$pid" 2>/dev/null
echo "killed producer pid=$pid"
echo "marker at kill time: $(tr '\n' ' ' < "$marker" 2>/dev/null)"
if grep -q "^finish resume" "$marker" 2>/dev/null; then echo "WARNING: tool had already finished before the kill"; fi
echo "db files: $(ls crash-real.sqlite* 2>/dev/null | tr '\n' ' ')"
echo
bun check5b.ts "$db" "$marker"
echo "5b exit=$?"
