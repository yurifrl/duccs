# duck — a native GPUI reading surface

A desktop translation of the duck inbox mock: same five rooms, same thread, same
canvas / files / explain / page panels, same copy. Built on
[GPUI Kit](https://gpui-kit.com) 0.12 (which re-exports Zed's GPUI as
`gpui-pre` 0.3.15).

**Render mock, not the product.** All data is a hand-written fixture
(`src/data.json`, lifted verbatim from `../open-tui/src/data.ts`, which came from
`../../mock.html`). Nothing is persisted, fetched, indexed or watched. No pi, no
store, no network, no agent loop. The only side effect in the whole crate is the
`--capture` path, which writes one PNG and quits.

| | |
|---|---|
| binary | `target/debug/duck-gpui` |
| window | 1350 × 900 pt content, pinned at (60, 60), transparent titlebar, traffic lights over the dark rail |
| font | New York (display serif), system sans (prose), SF Mono (metadata, code) — system fonts only |
| capture | 2700 × 1800 px (2× display), rendered offscreen by the app itself |

## Run

```sh
cargo run                      # windowed, thread-top, live keyboard
cargo run -- --state canvas    # open straight into a state
```

## Capture

```sh
./capture.sh                   # writes /tmp/duckcaps/gpui/{thread-top,thread-bottom,canvas,files,page,catalog}.png
./capture.sh ./shots           # or into a directory of your choice
```

Each run opens the window at (60, 60), lets it lay out, calls
`Window::render_to_image()` and saves the frame. That path is GPUI's own
offscreen renderer (`test-support` feature), so it does not need Screen
Recording permission, does not steal focus, and cannot catch another app or the
Cmd-Tab HUD in the shot — which is exactly what `screencapture -R60,60,1350,900`
did on the first attempts. `capture.sh` still guards every run with a kill and
then checks `pgrep -f 'duck-gpui --state'`, so no process survives.

## Key map

| key | action |
|---|---|
| `j` / `↓` | scroll down |
| `k` / `↑` | scroll up |
| `g` | top |
| `G` (`shift-g`) | bottom |
| `h` / `l` | previous / next tab |
| `1`…`5` | jump to chat |
| `[` / `]` | canvas version back / forward |
| `e` | expand the hidden strip under the cursor of the thread |
| `v` | toggle every diff card |
| `/` | focus the composer |
| `enter` | send (appends a "you" message to the room in memory) |
| `?` (`shift-/`) | key map overlay |
| `esc` | leave the composer, close the overlay |
| `q`, `⌘W`, `⌘Q` | quit |

Tab row, chat rows, file `add` / `stop`, the canvas version arrows, the diff
toggle and the hidden strip are all clickable too. Focus is visible: the
composer shows its caret and the kit focus ring, and every clickable row has a
hover state.

## Typography and layout

- One reading column: 720 pt, centred in the main area; chrome (crumb, `#room`,
  tabs) sits at the panel edge, the prose is narrower than the tab rule — the
  same offset the mock uses.
- Serif 30–34 pt for `#room`, panel titles and canvas comp lines; sans 15.5 pt /
  1.6 line-height for prose; mono 10–11 pt uppercase + 0.08–0.1 em tracking for
  kickers, meta, tabs, diffs, code.
- Cards only where the product needs an object: the duck's written page (edit
  card), code, the glance card, the page's response block. Prose has no border,
  no background.
- `#2e6a4e` appears on: the unread dot, the active tab underline, diff
  additions, the working-strip bullet, the active rail tile, canvas versions.
  Nothing else.
- Chrome is one crumb + room head, one tab row with a 2 pt active underline, one
  working strip, one status line. No window title, no fake browser chrome.

## Kit components vs raw GPUI

| surface | how |
|---|---|
| tab row | kit `TabBar` (underline variant, animated indicator, `selected_index`, `on_click`) + kit `Tab` |
| composer | kit `Input` + `InputState` (real editing: caret, selection, undo, IME) |
| status line | kit `StatusBar` (`left` / `right`) |
| key caps in the help card and the hidden strip | kit `Kbd` |
| rail + file rows icons | kit `Icon` (`IconName::*`, lucide set shipped with `gpui_kit::assets`) |
| palette into widgets | kit `Theme` / `ThemeColor` — the paper palette is written into the global theme so tabs, input, kbd and status bar inherit paper / ink / rule / accent instead of shadcn defaults |
| scroll extent | raw GPUI `ScrollHandle` + `overflow_y_scroll()` + `track_scroll` |
| everything else | raw GPUI: `div()` flex trees, `Styled` text (family / size / weight / line-height / ellipsis / align), `StyledText` runs, key bindings + actions, `WindowOptions` + `TitlebarOptions`, hover/active/selected states, and hand-drawn figures (the two-lane diagram, the shelf, the diff rows, the params table, the page frame) |

Deliberately **not** used: `gpui-shell` capability extensions, `DockArea`,
`Table`, `VirtualList`, dialogs, sheets, notifications, persistence. The kit is
used for widgets and theme only; the app is a renderer.

## What did not survive the translation, and why

- **The real HTML page.** The mock renders the HTML Duck's page inside a
  sandboxed frame with commentable elements. A native app has no document model
  here, so the `page` tab renders the fixture's page *as data* — hero, method +
  path, params table, response block, rate note, figure — in native type. The
  frame URL survives as mono metadata. Commenting on an element is gone with it.
- **The right-hand thread panel, the agent sheet, the marketplace, the message
  popovers.** Pointer-only surfaces of the web mock that the terminal POCs also
  dropped; they need a second pane and a routing model, not a renderer.
- **The per-tab composer.** The mock keeps the composer inside the thread panel,
  so it only exists on the chat tab. The native build does the same: `chat` has
  composer + hint, the other tabs end in the working strip.
- **A collapsed diff by default.** The mock shows `view diff +` and expands on
  click; the captures can't click, so diffs start open (`v` collapses them). The
  collapsed state is one key away.
- **Badges as separately coloured spans in the tabs.** Kit `Tab` takes one label,
  so `chat 8` / `canvas v3` are single mono strings; the count is not tinted.
- **The ASCII figures.** A text grid made the terminal POCs redraw the mock's SVG
  as ASCII art. Native type has no grid, so the two-lane figure and the shelf are
  laid out as real rows of values on a rail — the diagram's *reading* (items
  above, position and value below, one read per step) rather than its glyphs.
- **The rail's wordmark tile and the mock's hover tooltips.** The rail carries the
  room monograms instead of the single `d` glyph, because a 72 pt rail under the
  traffic lights has room for five real targets; tooltips were cut for scope.

## Honest evaluation of GPUI for this product

**Layout.** Flexbox only — no grid, no `gap`-free shorthand for a 4-column value
rail, no CSS. It is fast and predictable, but every figure is arithmetic on
`px()`, and a flex child that must scroll needs `min_h(px(0.))` or it will push
its siblings out of the window. Coming from the web mock this is the biggest
translation cost: you rebuild rhythm by hand. The terminal POCs had the same
problem with a coarser unit (cells); GPUI at least lets you use real margins.

**Text.** The strongest argument for GPUI over a terminal. New York, system sans
and SF Mono shape properly at any size, line-height is a multiplier, ellipsis and
centring work, and `StyledText` runs give inline mono inside prose. What it does
not give you is a rich inline flow: there is no inline-block, so a sentence with
a code chip or a reference chip is a row of separate text elements, and a
"paragraph with a link in the middle" has to be modelled as runs. Hyphenation and
justification are absent. Still: this is the first of the three POCs where the
hierarchy reads as designed rather than as boxes.

**Scroll.** `ScrollHandle` + `track_scroll` is easy; `scroll_to_bottom` only
applies on the next paint, so programmatic scroll needs a `notify`. The kit's
`overflow_y_scrollbar()` (a `Scrollable` wrapper) silently collapsed the scroll
extent in a `flex_col` — `max_offset()` came back `0` and the thread could not
move, while the same tree with raw `overflow_y_scroll()` reported 793 pt. That is
a real finding, not a preference; the POC uses raw scrolling and draws no
scrollbar (macOS overlay scrollbars are the native expectation anyway).

**Capture.** Offscreen `render_to_image()` is better than screen capture for a
POC: deterministic pixels, no permission prompt, no focus stealing, no risk of
photographing the user's browser. It requires the `test-support` feature (and
therefore a rebuild of GPUI), and it renders the *scene*, so anything drawn by
the platform (traffic lights, window shadow) is absent from the PNG — which is
what you want for a design review.

**Against the terminal stacks.** Ink and OpenTUI had to translate the mock into
character cells: borders became glyphs, colour became ANSI, and the result reads
as a diagram of the design. GPUI lets the same content be typeset, so the
translation is of intent — hierarchy, rhythm, one accent — and it lands much
closer to `mock.html`. The price is real: ~3 minutes for the first build of the
GPUI dependency tree, a 42 MB debug binary, a large API surface to learn, and no
text grid to fall back on. For duck's actual surface (a page the duck writes,
read in a column, with tabs and a composer) that price buys the one thing the
terminal could not: typography.

## Files

```
src/main.rs    app init, key bindings, window options, --state/--capture
src/app.rs     state, actions, composition, capture timer
src/data.rs    serde types + embedded fixture (src/data.json)
src/theme.rs   palette, agent accents, kit theme install
src/ui.rs      text/rule/card/code/table primitives, the two figures
src/shell.rs   rail, sidebar, room head, tabs, working strip, composer, status bar, help
src/thread.rs  messages, edit cards, diffs, hidden strip, every block kind
src/panels.rs  canvas (heading + glance + comps), files, explain, page
capture.sh     one run per state, kill-guarded, pgrep-checked
```
