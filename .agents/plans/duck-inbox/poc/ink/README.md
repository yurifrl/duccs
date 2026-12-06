# duck. — Ink proof

A terminal proof of the duck inbox: the three-column page from the mock, rebuilt with
[Ink](https://github.com/vadimdemedes/ink) and React. Static data only — no backend, no
network, no agent loop. The rail, the chat list, the thread, the duck-owned tabs and the
composer are all rendered from handcrafted rows.

## Run

```sh
cd .agents/plans/duck-inbox/poc/ink
bun install
bun run start
```

Requires Bun 1.4 and a truecolor terminal at least 80×24. The layout is designed around
120×40; smaller screens scroll the thread and pages.

## Keys

The keys navigate from the start. `/` puts the cursor in the composer.

| Key | What it does |
| --- | --- |
| type | write a message in the composer |
| `⏎` | send the message into the active thread |
| `esc` | leave the composer (closes a card first, if one is open) |
| `1`–`5` | open a chat from the sidebar |
| `h` / `l` | previous / next tab |
| `tab` / `shift+tab` | next / previous tab |
| `j` / `k` | scroll the thread or page by three lines |
| `↑` / `↓` | scroll by one line |
| `g` / `G` | top / bottom |
| `/` | focus the composer and start a slash command |
| `?` | keyboard card |
| `q` | quit |

Inside the composer:

- `/files` opens the file-watcher tab.
- `/files name.md` attaches the file to the message and opens the watch list.
- `@` also focuses the composer; a mention is plain text once you are inside (`@ syntax`, `@ duck`).

Messages sent from the composer are appended to the active thread locally. They are not
persisted, and the sidebar counts do not move.

## What is real vs mocked

| Surface | Status |
| --- | --- |
| inbox data | handcrafted fixtures in `src/data.ts` |
| thread, shelf figure, diff cards | real Ink rows, real wrapping and clipping |
| duck-owned tabs | four handcrafted pages driven by the fixture data |
| composer | local state; appends a message and clears the draft |
| file chips | generated locally from the slash command, no filesystem access |
| chats, library, market rail | visual only; chats are reachable with `1`–`5` |
| duck replies | static text; no model, no worker, no network |
| file watcher | static toggle states from the fixture |
| persistence | none |

The app never reads or writes project files, never opens a socket, and never spawns a
process. `q` or `ctrl+c` quits.

## Snapshots and smoke

```sh
bun run snapshot # frame.txt (ANSI), snapshot.txt (plain), snapshot.html (truecolor)
bun run smoke    # renders through ink-testing-library and asserts the screens
bun run check    # tsc --noEmit
```

`frame.txt` is the raw 120×40 terminal frame. `snapshot.html` converts the same ANSI into
spans so the colors can be read in a browser. No screenshots are taken.

## Layout

- `src/App.tsx` — state, keyboard, resize, clipping, and composition
- `src/data.ts` — chats, messages, tabs, watched files, page copy
- `src/theme.ts` — paper palette, agent accents, tab names
- `src/lib/rows.ts` — row/segment primitives, wrapping, boxes, rules
- `src/lib/chrome.ts` — rail, sidebar, header, composer, keyboard card
- `src/lib/thread.ts` — message renderers, diff cards, variants, bubbles, hidden strips
- `src/lib/figures.ts` — the shelf diagram
- `src/lib/pages.ts` — canvas, files, explain, and page tabs
