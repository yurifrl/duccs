#!/usr/bin/env bash
# Build the TUI and dump all six comparison frames as span JSON.
set -euo pipefail
cd "$(dirname "$0")/.."
out="${1:-/tmp/duckcaps/ratatui}"
mkdir -p "$out"
cargo build --quiet
./target/debug/duck-ratatui --state all --out "$out"
