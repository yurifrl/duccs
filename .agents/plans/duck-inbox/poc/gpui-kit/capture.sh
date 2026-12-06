#!/usr/bin/env bash
# Capture every state the POC defines. Each run opens the window at (60,60),
# renders its own frame offscreen, writes the PNG and quits. The loop still
# guards with a kill so no process can survive a hung run.
set -euo pipefail

root="$(cd "$(dirname "$0")" && pwd)"
out="${1:-/tmp/duckcaps/gpui}"
bin="$root/target/debug/duck-gpui"

mkdir -p "$out"
[ -x "$bin" ] || cargo build --manifest-path "$root/Cargo.toml"

for state in thread-top thread-bottom canvas files page catalog; do
  "$bin" --state "$state" --capture "$out/$state.png" &
  pid=$!
  for _ in $(seq 1 120); do
    kill -0 "$pid" 2>/dev/null || break
    sleep 0.1
  done
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
done

pgrep -f 'duck-gpui --state' && { echo "a duck-gpui process survived" >&2; exit 1; } || true
ls -l "$out"
