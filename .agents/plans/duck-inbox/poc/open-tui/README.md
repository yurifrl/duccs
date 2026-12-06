# duck inbox — OpenTUI proof of concept

A terminal-native rendering of the duck pair-programming inbox, built with
[OpenTUI](https://opentui.com) (`@opentui/core` 0.9.9, imperative API).
**Fixture-only, render-only:** `src/data.ts` is the hand-written content and is
untouched; there is no store, no network, no agent loop. UI state (scroll,
expanded diffs, folded blocks, open overlay, composer text) lives in memory for
the session; sending a message appends to the in-memory fixture only. The frame
dump to `/tmp/duckcaps/ot` is the one side effect.

This is a reimagining, not a port of `mock.html`. The mock is treated as a
content and behavior inventory; see *What the mock got wrong for a terminal*.

## Run

```sh
bun install
bun run start          # live TUI (120x40 is the reference frame)
bun run check          # tsc --noEmit
bun run dump           # one headless frame, #one-pass / chat
bun run frames         # five comparison frames -> /tmp/duckcaps/ot/*.json
```

`scripts/frames.ts` writes the same five keys and the same span schema the
comparison page parses (`thread-top`, `thread-bottom`, `canvas`, `catalog`,
`page`; each `{cols, rows, lines: [[{t,f,b,a}]]}`).

`prints/` holds real `tmux` captures at 120x40 of each state (`*.txt` plain,
`*.ansi` with colour), plus `overlay-help`, `overlay-files`, and
`narrow-96` / `narrow-70` for the collapse decision.

## Design rules applied

1. **No boxes around panes.** Separators are a single `│` rule column and a
   one-row `─` rule under the header. Nothing is framed to look like a browser
   card.
2. **One inverted selection.** The active room is a full-width row with the
   accent as background; everything else uses the paper/ink ramp.
3. **Tree rail, not a menu.** Section caps, `├─` / `└─` connectors, counts on
   the right edge, unread/read glyph at the far right.
4. **Message flow, no per-message chrome.** Coloured two-letter author marker,
   bold name, dim inline time, body wrapped full width under a 3-cell indent.
5. **Quoted replies are one dim line each**: `> author  excerpt`.
6. **Code, diffs, tables and figures share one dim `│` gutter** and flow full
   width; no box, no tinted panel.
7. **Pickers are overlays**: centred single-line popup, title in the top
   border, inverted selected row, inner scrollbar column, key hints in the
   bottom border.
8. **Composer** is one bordered line with a `>` prompt and dim hints in the
   bottom border; it spans the conversation column only.
9. **Two one-line footers**: contextual keys on the left, global help on the
   right, both dim; a separate status line carries room/tab/counts.
10. **Colour discipline**: accent fill only for selection; per-duck colour only
    for the author marker and duck names in the rail; active tab gets one `▍`
    marker. Add/del colours are reserved for diff lines and warnings.
    No rounded corners, gradients, shadows, or card chrome.
11. **Keyboard-first**: `j/k/g/G` scrolling, `1-5`/`tab` views, `ctrl+n/p`
    rooms, `/ @ : ?` overlays, `v` diffs, `e` folded blocks.

## Terminal elements, and where duck uses them

These are the recurring primitives in discordo, opencode, brothy and hopchat;
the second column is where this screen satisfies each one.

| common terminal element | in duck |
| --- | --- |
| one-line identity header over a hairline rule | `duck. pair-programming inbox` / `.rubber-duck` |
| list/tree rail with caps sections and connectors | 25-col `INBOX` + `DUCKS` rail, `├─`/`└─`, counts right-aligned |
| full-width inverted row as the only selection | active room; overlay selection |
| single vertical rule between regions | rail │ conversation │ context |
| one scrollbar column per scrollable region | conversation and context; a dim `│` track with a short `┃` thumb, never a native block bar |
| author marker + name + dim timestamp, body full width | every message; no message frames |
| quoted reply as one dim `> name excerpt` line | fixture replies |
| dim gutter for code/diff/table/figure | `blocks.ts` `gline` |
| modal picker: centred, titled top border, inverted row, inner scrollbar | `/files`, `@`, `:`, `?` |
| one-line composer with a prompt | `>` input; hints in bottom border |
| two dim footer bars (context keys left, global right) | status line + footer line |
| caps micro-labels instead of headings with fills | `PLAN`, `NOTES`, `THIS ROOM`, `WATCHING`, `AGENTS` |
| state through glyphs, not colour | `●` unread, `▸/▾` fold, `▍` active tab, `↳` |
| key hints rather than mouse affordances | `?` help overlay; footer changes with focus |

Sources consulted, and used for the rules above:

- **opencode** (`git clone --depth 1 https://github.com/sst/opencode`):
  `packages/tui/src/ui/dialog.tsx` (dialog title row, muted close label),
  `packages/tui/src/ui/dialog-select.tsx` (list selection, row insets,
  scroll-into-view, filter), `packages/tui/src/theme/assets/opencode.json`
  (step ramp, border/borderActive/borderSubtle tokens),
  `packages/tui/src/routes/session/index.tsx` (message flow, top/bottom hairline
  rules, table style), `packages/tui/src/feature-plugins/sidebar/footer.tsx`
  (one-line key hints), `packages/tui/src/component/prompt/*` (prompt surface,
  grapheme-aware input).
- **discordo** (`/tmp/discordo-ref`): `internal/ui/tree/tree.go` (tree markers,
  inverted selection), `internal/ui/chat/messageslist/message.go` and
  `embed.go` (author/time inline, body wrapping), `internal/config/theme.go`
  (tree line colours, `plain.Reverse(true)` as selection),
  `internal/ui/chat/keymap.go` (focus-aware keys).
- **brothy** (`/tmp/brothy-ref`): `src/app/Chrome.tsx` (one-row hint footer with
  `space-between`), `src/app/Overlays.tsx` (modal panel with title and scroll),
  `src/app/status.ts` (`hintSpans` shrink-to-fit hints), `src/ui/theme.ts`
  (role-based colour tokens).
- **hopchat** (`/tmp/hopchat-ref`): `src/ui/render.rs` (vertical
  `[hud 1, body, footer 1]`, sidebar `Borders::RIGHT` over a panel background,
  composer `Block` with a title on the top border, `Mode` keymaps per overlay),
  `src/ui/picker.rs` (centred file picker), `src/ui/theme.rs` (two themes, dim
  vs normal text).
- **discordo screenshots** supplied with the brief (tree rail, inverted channel
  row, message flow, titled popup with a `>` input).

The layout at 120x40 is exactly:

```
row 0      one-line header (hairline rule on row 2)
row 1      room title + view tabs (▍ active)
rows 3-33  rail 25 │ conversation 65 │ context 28   (rules at cols 25 and 91)
row 34-36  composer, conversation column only
row 37     status line: #room · view · counts · local
row 38     footer: contextual keys (left), global help (right)
```

## Narrow widths

Decision, implemented in `src/app.ts` (`RAIL_MIN = 76`, `CONTEXT_MIN = 112`):

- **≥ 112 cols** — rail + conversation + context (reference 120x40).
- **76-111 cols** — the context column is hidden. It holds plan/notes/context,
  the least urgent region; hiding it gives the conversation the width back
  instead of squeezing all three. Nothing is lost: notes and rules also live in
  the explain view, watchers in the files view, versions in the status line.
  `prints/narrow-96.txt` shows this.
- **< 76 cols** — the rail is also hidden and the conversation takes the full
  width. Rooms remain reachable with `ctrl+n`/`ctrl+p`, so the app stays usable
  without the rail. `prints/narrow-70.txt` shows this.

The same widths govern the room bar (`buildRoomBar`): the room tagline is
dropped below 104 cols, and below 60 cols only the active view label remains,
so the view tabs never collide with the room name.

The context column is not converted to an overlay: a persistent reference
column is the point of that region, and an overlay you must summon would make
it a pane you open, not context you glance at.

## What the mock got wrong for a terminal

- **Cards for every message and block.** A terminal pays 2 border columns and
  2 border rows per card, plus nested frames; on a 40-row screen the content
  budget collapses. Replaced by one flow with a 3-cell author indent and a dim
  gutter for non-prose blocks.
- **Rounded 1px borders, soft shadows, pale fills.** Rounded corners do not
  exist in cell space; a full border is a row and a column of glyphs. Pale
  fills (`#f8ece9`, `#f2efe6`, card white on paper) read as *selection* in a
  terminal, not as grouping. Replaced by rules, gutters and spacing.
- **Hover tooltips.** There is no hover. Block identity is carried by the caps
  label + note line; the full Vercel-parts tooltip inventory stays in
  `PLAN.md` §11 and is intentionally not rendered.
- **Click-to-open diffs / folded blocks.** Replaced by `v` and `e` with a
  visible `▸` affordance and a footer that teaches the keys.
- **Tab pins, dots and version chips inside tab labels.** Replaced by one `▍`
  active marker and the version (`v3`) in the status line.
- **A hoverable `/files` configurator attached to the input.** The behavior
  survives as the `/files` overlay picker; choosing a row opens the files view.
- **A three-column icon rail with a four-line wordmark.** Vertical space is the
  scarcest axis; identity is one header line, and the rail is content (rooms /
  ducks), not decoration.
- **Paper-white page inside a page frame.** The page view is a document flow
  whose frame is a labelled hairline, not a simulated browser chrome.

## Implemented vs dropped primitives

Implemented:

- three-region wide layout with single-rule separators, responsive collapse;
- tree rail with caps sections, connectors, right-aligned counts, inverted
  active row, unread glyphs;
- message flow (system divider, you, edits, agents), inline author + dim time,
  edit file/stat extras, quoted replies, `▸/▾` folded blocks, full-width diff
  with `@/±/space` signs, variants as gutter lines, source cards as flow;
- block vocabulary: summary, video, deck, image, table, stats, diagram,
  mermaid, grid, slides, code, warning, hidden body, figure (shelf/loop ASCII);
- canvas / files / explain / page views as full-width flows, version filtering
  for canvas, all four chat fixtures;
- overlays for `?` help, `/files`, `@` mentions, `:` command palette: titled
  border, inverted selection, inner scrollbar, bottom-border hints, filter-free
  keyboard selection;
- composer with prompt, placeholder, in-border hints; status + footer bars;
- narrow-width collapse.

Dropped or not expressible, with reasons:

- **Hover tooltips / reactions** — no pointer and no reaction data in the
  fixture. Not invented; the tooltip inventory remains documented in
  `PLAN.md`.
- **Alpha scrim behind overlays** — the renderer paints opaque cells; a solid
  scrim would hide the context the popup refers to, and cell alpha is not a
  reliable composite. The popup separates by its border and title instead.
- **Two-colour border titles** — OpenTUI exposes one `titleColor` per box (and
  no `bottomTitleColor`), so the label and hints share the border's tone.
- **A native thin-line scrollbar** — OpenTUI's scrollbar draws a solid `█`
  per thumb cell and only exposes colours. The scrollbars are therefore drawn
  by hand: `scrollPane()` in `src/ui.ts` hides the native bar, reserves one
  column, and paints a dim `│` track with a short `┃` thumb, re-synced on
  `CliRenderEvents.FRAME`. The thumb is muted ink on a line-coloured track — a
  scrollbar, not a filled pane band.
- **Mouse selection / click targets** — out of scope for a render mock.

## OpenTUI 0.9.9 notes

- `truncate: true` inserts a middle `...` marker in the default foreground
  colour. The views therefore hard-clip (`wrapMode: "none"`, no truncate) and
  use `clip()` where an ellipsis is wanted in a string.
- Background-only boxes fill every cell (a 1-col `backgroundColor` box is a
  filled stripe, not a rule), so the pane separators are `TextRenderable`s of
  `│` / `─` glyphs.
- `InputRenderable` has no height option (single line by design); the composer
  height comes from its border box.
- `ScrollBoxRenderable` owns its scrollbar column and paints it with a
  hard-coded `█` block; the glyph is native and not configurable. Setting
  `verticalScrollbarOptions.visible = false` collapses the column, so the
  custom strip is a sibling in a row and the surface uses `width: "auto"`.
  `scrollHeight` is readable after layout; the thumb math runs in
  `afterLayout` / on each renderer frame.
- A scrollbar inside a popup uses the same hand-drawn strip at the popup's
  inner right edge.

## Files

- `src/theme.ts` — duck palette (paper/ink ramp + one colour per duck),
  styled-text helpers; accents are used only for authorship, selection and the
  active tab.
- `src/ui.ts` — renderable wrappers (`box`, `column`, `row`, `text`, `scroll`),
  the `│`/`─` rules, `clip`/`fit` cell helpers.
- `src/views/shell.ts` — header, room bar/tabs, rail, context column, composer,
  status and footer bars; width thresholds.
- `src/views/thread.ts` — message flow and every message kind.
- `src/views/blocks.ts` — shared gutter lines, tables, hidden bodies, ASCII
  figures.
- `src/views/panels.ts` — canvas / files / explain / page flows.
- `src/views/overlays.ts` — overlay models (items) and the popup builder.
- `src/app.ts` — composition, focus, overlays, keys, resize, frame API
  (`open`, `panel`, `showOverlay`) used by `scripts/frames.ts`.
- `src/data.ts` — the untouched fixture.
- `src/index.ts` — live entry and `--dump`.
- `scripts/frames.ts` — five-state span JSON for the comparison page.

## Keys

| keys | action |
| --- | --- |
| `ctrl+n` / `ctrl+p` | next / previous room |
| `1` – `5`, `tab` | chat / canvas / files / explain / page |
| `i`, `esc` | focus / leave the composer |
| `j/k`, arrows, `pageup/pagedown`, `space` | scroll the open view |
| `g` / `G` | top / bottom |
| `[` / `]` | cycle canvas versions |
| `v` / `e` | expand diffs / unfold hidden blocks |
| `/files` + `⏎` | open the files overlay (or `/` when blurred) |
| `@`, `:` | mentions / command palette overlays |
| `?` | key help overlay |
| `⏎` | send (appends a `you` message to the fixture) |
| `q`, `ctrl+c` | quit |
