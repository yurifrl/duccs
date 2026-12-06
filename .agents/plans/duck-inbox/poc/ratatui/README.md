# duck-ratatui

A terminal translation of the `duck` inbox — a pair-programming room where a duck
watches files and writes a page — built with stable Rust, `ratatui` 0.29 and
`crossterm` 0.29. It is a port of the fixture in `../open-tui/src/data.ts`, not a
reimplementation of a durable store.

## Run

```sh
cargo run
```

The live TUI needs a TTY. It opens on `#one-pass`, newest line first.

| key | action |
| --- | --- |
| `j` / `k`, arrows | scroll down / up |
| `g` / `G` | top / bottom |
| `1`–`5` | select a chat |
| `h` / `l`, `tab` / `shift+tab` | cycle tabs (chat, canvas, files, explain, page) |
| `v` | open / close the hidden strip in the thread |
| `f` | fold / unfold page frontmatter |
| `x` | toggle the context column (width ≥ 104) |
| `/` | focus the composer |
| `⏎` | send the composer line into the thread (session only) |
| `esc` | leave the composer, close help |
| `?` | key help |
| `q` | quit |

The composer is a single-line box; sent lines are appended to the room as `@ you`
messages and disappear when the process exits.

## Dump a frame

The headless renderer writes the same span shape as the OpenTUI capture driver, so
the comparison build can consume either POC:

```sh
cargo run -- --state thread-top --out /tmp/thread-top.json
cargo run -- --state all --out /tmp/duckcaps/ratatui
./scripts/frames.sh              # build + all six frames, one summary line each
```

`--out` is a file for a single state and a directory for `--state all`. With no
`--out`, frames go to `/tmp/duckcaps/ratatui`. `--width` / `--height` override
120×40. The six states are `thread-top`, `thread-bottom`, `canvas`, `files`,
`page`, `catalog`.

Frame JSON:

```json
{ "cols": 120, "rows": 40,
  "lines": [[{ "t": " text ", "f": [r,g,b,a], "b": [r,g,b,a], "a": 0 }]] }
```

Each line concatenates to exactly `cols` cells; adjacent cells with the same
style are merged into one span. Attribute bits follow the terminal convention used
by the OpenTUI frames: bold `1`, dim `2`, italic `4`, underline `8` (plus the rest
of the standard mask).

## What is mocked

- `src/fixture.json` is a checked-in snapshot of the five chats, page and repo
  metadata, generated once from `../open-tui/src/data.ts`. Copy is kept verbatim.
- There is no watcher, daemon, durable store, pins, reactions, popovers or block
  commenting. The thread is the fixture plus whatever the composer appends.
- `canvas` promotes the fixture's hidden `glance` body above the figure so the
  decision summary fits a 40-row terminal; its title is fixed copy from the brief.
- The thread's closed hidden strips (the only folded block in the fixture) are
  collected at the end of the thread so `thread-bottom` can show `⋯ 8 more lines — show`.
- The files tab shows the room's two watched files plus one referenced, not-watched
  repo file; it is labelled `available`, not `watching`.
- Non-`#one-pass` tabs condense to the fixture data available for that room: no
  invented versions, agents or file states.

## Layout

At 120 columns: a 28-column ink rail — wordmark, a flat `CHATS` list with
right-aligned counts and one preview line under the active room, then `THIS ROOM`
(tag and tagline) and `WATCHING` (the room's files); the rail's last two rows pin
the `context`/`keys` affordances. One vertical rule, then the flow. The flow is
one line of room header, one line of tabs, one heavy rule, the reading column
capped at 84 cells, a working strip, a single-border composer, a hint line and a
one-line status strip. There are no cards, no nested borders, no rounded corners
and no third rule.

The right context column is off by default; `x` opens it at ≥ 104 columns. Under
100 columns the rail and rule collapse so the thread keeps its measure
(rtg-style single-column fallback), and under 48×12 the app prints a size notice.

The thread uses one typographic hierarchy throughout: agent · time in micro
faint, title in bold ink, prose in muted ink, code and diff as full-width
`#efeadf` bands with a numbered gutter, tables without rules, the ASCII
two-column figure in a single block, and the working strip pinned to the bottom
of the flow. Accent is reserved for the unread dot, active tab marker, diff
additions and the composer caret.

## Evaluation

**What survived from the web design:** the paper-and-olive palette, serif-free
display hierarchy made from size/weight contrast, the reading rhythm (title,
prose, one object), full-width code/diff bands, the ascii figure, the unread
dot, and the fixture's voice. The frame contract matches the other terminals:
120×40, the same six states, the same span/attribute JSON.

**What did not survive, and why:** the mock is a spatial browser layout. Rounded
cards with shadows, hover-only comment affordances, per-component comment badges,
images/avatars, a side-by-side canvas, and block-level pins have no terminal
equivalent that is worth the cells; they became either plain flow or were
dropped. The business-card hero is now frontmatter key/value lines plus the
`GET /walk` block, with `f` folding the frontmatter. Tables are cell-aligned but
not word-wrapped; rich inline text is approximated with spans for refs, variants
and diff lines. The third watched-file row is a referenced repo file labelled
`available` rather than a fabricated `watching` state.

**References read, and the one pattern used from each:**

- **[concord](https://github.com/chojs23/concord)** — precompute wrapped lines,
  then slice the viewport and clamp scroll against total lines minus visible
  height. That is exactly the `views` + `dump` split here.
- **discordo** (user screenshots) — the screen class: tree column, flow column,
  context column separated by a single vertical rule, section headers, tree
  guides, two-line room rows and a boxed composer. Implemented, with the third
  column toggled because 120 columns cannot hold all three comfortably.
- **[basalt](https://github.com/erikjuhani/basalt)** — markdown rendered as
  borderless terminal flow; used for the thread's prose/code/table blocks.
- **[rtg](https://github.com/bercly0b/rtg)** — a width threshold flips to a
  single-column layout instead of shrinking both columns; used at < 100 columns.
- **[superchat](https://github.com/Noctis-Labs/superchat)** — separate small
  keymap/runtime modules for a vim-like nested surface; the app/views split and
  `h`/`l` tab cycling follow it.
- **[tele](https://github.com/erikjuhani/tele)** — looked at for the
  headless/dump and live entry point sharing one renderer; the CLI flags and
  dump mode follow that separation.

**Against the Ink and OpenTUI POCs in this repo:** both reproduce the browser's
boxed layout inside a terminal — nested borders, card-in-card, stacked rules.
They render the same fixture and palette, but the chrome eats the reading area
and every message reads as a widget rather than text. This port keeps their key
map, palette and JSON contract while replacing the boxes with one rule, one
reading column and typographic hierarchy. At 120×40 it shows more prose per
screen than either POC, at the cost of the affordances the browser mock can show
visually (pins, comment counts, images).
