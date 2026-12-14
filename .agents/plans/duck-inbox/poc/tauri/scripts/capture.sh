#!/usr/bin/env bash
# Rebuild the Tauri POC and capture its five comparison states as 1280x853 PNGs.
#
#   scripts/capture.sh [outdir]      # default /tmp/duckcaps/tauri
#
# The window is created by src-tauri/src/lib.rs: with DUCK_CAPTURE=1 it is
# undecorated at 1280x853; DUCK_STATE feeds the query string that App.tsx reads
# (ch, tab, scroll). The CGWindowID is resolved with scripts/window-id.swift so
# the grab is window-only (no menu bar, no shadow), then downscaled from 2x.
set -euo pipefail
cd "$(dirname "$0")/.."

out="${1:-/tmp/duckcaps/tauri}"
mkdir -p "$out"

bun run build >/dev/null
(cd src-tauri && cargo build --quiet)
bin="src-tauri/target/debug/duck-inbox"

helper="$(mktemp -d)/window-id"
swiftc -O scripts/window-id.swift -o "$helper"

states=(
  "thread-top|"
  "thread-bottom|scroll=bottom"
  "canvas|tab=canvas"
  "catalog|ch=messages-catalog"
  "page|tab=page"
)

for entry in "${states[@]}"; do
  name="${entry%%|*}"
  query="${entry#*|}"

  DUCK_CAPTURE=1 DUCK_STATE="$query" "$bin" >/dev/null 2>&1 &
  pid=$!

  wid=""
  for _ in $(seq 1 80); do
    if wid="$("$helper" "$pid" 2>/dev/null)" && [ -n "$wid" ]; then break; fi
    sleep 0.1
  done
  if [ -z "$wid" ]; then
    kill "$pid" 2>/dev/null || true
    echo "no window for $name" >&2
    exit 1
  fi

  sleep 1.6 # let Solid render and the scroll=bottom loop settle
  screencapture -x -o -l"$wid" "$out/$name.png"
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true

  # Retina grab is 2560x1706; the page compares at logical 1280x853.
  sips -z 853 1280 "$out/$name.png" --out "$out/$name.png" >/dev/null
  echo "$name  $(sips -g pixelWidth -g pixelHeight "$out/$name.png" | tail -2 | tr -d ' \n')"
done

rm -rf "$(dirname "$helper")"
