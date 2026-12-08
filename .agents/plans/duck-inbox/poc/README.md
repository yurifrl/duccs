# POC — the duck inbox, five builds

Five render mocks of `.agents/plans/duck-inbox/mock.html` (the reference web UI), plus the page that
compares them. Same fixture content; no pi, no durable store, no network — state lives in memory.

| | stack | surface | frame | check |
|---|---|---|---|---|
| `ink/` | Ink 6 + React 19 | terminal | 120×40 | `bun run check`, `bun run smoke` |
| `open-tui/` | `@opentui/core` 0.9.9 | terminal | 120×40 | `bun run check` |
| `ratatui/` | `ratatui` 0.29 + `crossterm` 0.29, stable Rust | terminal | 120×40 | `cargo check` |
| `gpui-kit/` | GPUI Kit 0.12 (Zed's GPUI) | native window | 1350×900 (capture 2700×1800) | `cargo check` |
| `tauri/` | Tauri v2 + SolidJS + Vite 7 + Tailwind v4 | native window | 1280×853 | `bun run check`, `bun run build`, `cargo build` |

All three terminal builds print the same 120×40 grid, so their frames are directly comparable cell for
cell. Each folder's README carries its design notes, keymap and capture command.

## Status

- `ink/` — the first translation and the **negative baseline**: it reproduces the mock's regions as
  boxes. Kept on purpose, so the difference between a port and a translation is visible.
- `open-tui/` — **reworked** into a terminal-native translation: tree rail / conversation / context at
  25·65·28 columns, single-glyph separators, inverted selection, overlay pickers, footer affordances,
  glyphs that exist in a stock terminal font. Its README lists the 14 common terminal elements and the
  mock decisions it discarded.
- `ratatui/` — translation in Rust: dark ink rail beside a paper reading column, one heavy rule under
  the header, no boxes around messages, footers as key hints.
- `gpui-kit/` — the native counterpoint: real font shaping, fixed pane splits, hover and inline images
  the way a window can use them; truncated conversations, no cell grid.
- `tauri/` — the fidelity test: the mock's markup inside a native webview (Solid + Tailwind), so the
  design is not translated at all. Mean luma difference against the mock stills: 6.7–8.1/255 per state,
  i.e. antialiasing and JPEG noise; captures are reproducible via `tauri/scripts/capture.sh`.

## Ground rules (every POC in this folder)

These are render mocks, not the product. Code that could pass for a real implementation is a defect.

- Data comes from a hand-written fixture (`src/data.ts` / `src/data.rs` / `src/fixture.json` /
  `src/fixtures/mockData.ts`); no durable store, no SQLite, no pi-durable harness, no sessions on disk.
- No network of any kind: no HTTP, WebSocket, model/aihub calls, no auth, no daemon.
- No subprocess dispatch, no real file watching, no patch application, no config loading.
- Interactive state is local and throwaway: tab/chat selection, scroll, collapsed/expanded, overlay,
  composer text. Sending a message appends it to the in-memory fixture and nothing else.
- Artifact writers are the only allowed side effect: frame dumps (`/tmp/duckcaps/…`), snapshot files,
  screenshots. They exist to feed `compare.html`, not the app.

## Keys

Keymaps are per build and live in each README. The terminals overlap on `j`/`k`, `g`/`G`, `tab` for
views, `1`–`8` for chats, `?` for help and `q` to quit; the composer key and the diff/hidden toggles
differ (`/` in Ink, `i` in the reworked OpenTUI), so read the build's own map. GPUI reuses the same
bindings where keyboard focus makes sense and adds hover; the Tauri window is pointer-first like the
mock it renders.

## Comparison page

`compare.html` is generated and self-contained (no external assets). Five cases — thread top, thread
bottom, canvas, catalog, page — and each case shows both halves of the question:

- **terminal · 120×40** — a picker with the three terminal builds (Ratatui is the default; Ink and
  OpenTUI are one click away), so each design is read whole instead of squeezed side by side;
- **native · window captures** — a GPUI/Tauri picker over one draggable wipe against the HTML mock at
  the same view (the Tauri capture overlays the mock 1:1 at 1280×853).

Rebuild with:

    bun build-compare.ts

Inputs it reads:

- `/tmp/duckcaps/ink/*.ansi` — `bun ink/scripts/frames.tsx` (ANSI truecolor, 120×40)
- `/tmp/duckcaps/ot/*.json` — `bun open-tui/scripts/frames.ts` (span JSON, 120×40)
- `/tmp/duckcaps/ratatui/*.json` — `ratatui/scripts/frames.sh` (span JSON, 120×40)
- `/tmp/duckcaps/gpui/*.png` — `gpui-kit/capture.sh` (window render, 2700×1800)
- `/tmp/duckcaps/tauri/*.png` — `tauri/scripts/capture.sh` (window capture, 1280×853)
- `/tmp/duckcaps/html/*.jpg` — browser stills of `mock.html` at 1280×853

## What is mocked or reduced

- The terminals omit the mock's pointer-only surfaces (comment pins/tooltips, reactions, agent sheet,
  marketplace, thread panel, chat popovers). GPUI fakes some; the Tauri build renders them literally,
  because it runs the mock's own markup in a webview.
- Canvas/files/explain/page content for chats other than `one-pass` is condensed.
- Data is a hand-written fixture in each build, not the durable store.
- Only the Ink build ships an assertion suite (`bun run smoke`); the others are checked by
  type-check/build plus their printed frames (`--dump`, frame dumps, `capture.sh`).
