#!/bin/bash
# Reproduces every check in RESULT.md. Run: bash run-all.sh 2>&1 | tee RUNLOG.txt
set -u
cd "$(dirname "$0")"
export BUN_INSTALL_CACHE_DIR="${BUN_INSTALL_CACHE_DIR:-}"

echo "### versions"; bun --version

echo; echo "### check1: node:sqlite under Bun"
bun check1.ts; echo "exit=$?"

echo; echo "### check1b: shipped openNodeSqliteStorage under Bun"
rm -f t1.sqlite
bun check1b.ts; echo "exit=$?"

echo; echo "### check3: one turn, model calls a defined tool, then answers"
rm -f turn.sqlite
bun check3.ts; echo "exit=$?"

echo; echo "### check4: kill -9 mid-tool, reopen, resume()"
for mode in safe unsafe; do
  db="./crash-$mode.sqlite"; mk="./marker-$mode.txt"
  rm -f "$db" "$mk"
  echo "--- $mode"
  bun check4a.ts "$mode" "$db" "$mk" > /tmp/c4a.out 2>&1 &
  pid=$!
  sleep 2
  kill -9 "$pid" 2>/dev/null
  wait "$pid" 2>/dev/null
  echo "killed pid $pid (mode=$mode); process exit=$?"
  echo "marker before resume: [$(tr '\n' ' ' < "$mk")]"
  bun check4b.ts "$mode" "$db" "$mk"; echo "resume exit=$?"
  echo "marker after resume:  [$(tr '\n' ' ' < "$mk")]"
done

echo; echo "### check5: park, exit process, deliver signal from a new process"
rm -f park.sqlite parked-task-id.txt
bun check5a.ts > /tmp/c5a.out 2>&1; echo "5a exit=$?"; grep -E '^\[parking\]|^kinds =|^harness.wake' /tmp/c5a.out
bun check5b.ts; echo "5b exit=$?"

echo; echo "### check6: watch partials during a run"
rm -f watch.sqlite
bun check6.ts; echo "exit=$?"

echo; echo "### check7: bun build --compile then run the binary"
rm -f compiled.sqlite spike-bin
bun build --compile entry7.ts --outfile spike-bin 2>&1 | tail -2
./spike-bin; echo "first run exit=$?"
./spike-bin; echo "second run (same db) exit=$?"
