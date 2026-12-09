# duck inbox — Tauri render mock

The mock's own markup and CSS in a native Tauri v2 window: SolidJS + Vite 7 + Tailwind v4 over a
Rust shell. Because the reference is HTML/CSS, this build does not translate the design — the webview
renders it 1:1: same three-column shell, same paper/ink palette, same 1280×853 composition.

**Fixture-only, render-only.** `src/fixtures/mockData.ts` is the hand-written content; there is no
store, no network, no daemon, no file watching, no model call. UI state lives in memory and sending a
message appends to the in-memory fixture. The Rust side opens a window and nothing else
(`src-tauri/src/lib.rs`); capabilities are `core:default` only and no plugins are installed.

## Run

    bun install
    bun run check                 # tsc --noEmit
    bun run tauri dev             # window against vite on 127.0.0.1:5199
    bun run build && (cd src-tauri && cargo build)

## Capture — the five comparison states

    ./scripts/capture.sh [outdir]        # default /tmp/duckcaps/tauri

`scripts/capture.sh` builds the frontend and the binary, then for each state launches
`src-tauri/target/debug/duck-inbox` with:

- `DUCK_CAPTURE=1` — an undecorated 1280×853 window at 0,0 (`src-tauri/src/lib.rs`);
- `DUCK_STATE="ch=…&tab=…&scroll=bottom"` — parsed by `App.tsx` (`ch`, `tab` ∈ thread|canvas|files|
  explain|page, `scroll=bottom`).

It resolves the window by CGWindowID (`scripts/window-id.swift` + `screencapture -l`), downscales the
Retina frame to 1280×853, and kills the process after each state — no leftover servers or windows.

States: `thread-top` (defaults), `thread-bottom` (`scroll=bottom`), `canvas` (`tab=canvas`), `catalog`
(`ch=messages-catalog`), `page` (`tab=page`).

## Fidelity against the mock stills

Luma difference at 1280×853 (mean abs /255, and share of pixels differing by more than 24):

| state | mean abs diff | share > 24 |
|---|---|---|
| thread-top | 7.70 | 7.15% |
| thread-bottom | 6.65 | 5.44% |
| canvas | 8.04 | 6.79% |
| catalog | 7.80 | 7.44% |
| page | 8.14 | 6.91% |

What is left is text antialiasing (WKWebView vs Chromium) and JPEG noise in the stills; geometry,
type scale, palette and copy line up.

## Scope

Renders the mock's whole surface: chat shell and rail, room header and tabs, meta bars, thread with
edit/comment/hidden cards and code/diff/deck/figure blocks, canvas with components and comments, files,
explain, the page frame with notes rail and tooltips, duck settings sheet, library and marketplace,
thread panel, and the composer with `@` mentions and `/files`. Interaction is the mock's own event
delegation (click/change/input/keydown on the root), so folding, opening cards, switching chats and
tabs, pinning tooltips and appending messages all work — no product logic behind them.
