# duck mock — instruction log

Every instruction given for the `pocket-notes` prototype, checked against `mock.html`. One line per behavior,
grouped by theme, no repetition. Full detail and tooltip inventory: `PLAN.md`.

## Identity & layout
- [x] 1. Page title is the file name only (`main.go`).
- [x] 2. Inbox of chats: messages are file edits with a description; the diff opens on click; message lines never print code.
- [x] 3. Sidebar groups chats IRC-style, ducks as people.
- [x] 4. Chats are named by behavior (`one-pass`, `the-shelf`, …), never by file name.
- [x] 5. Edit cards show the changed file name in the message line.
- [x] 6. Icon rail: chats / library (edit + add ducks) / marketplace.
- [x] 7. No "watching … files" chip in the room header.
- [x] 8. No `/files` button in the sidebar (files are picked from the composer).

## Ducks
- [x] 9. Syntax and data-structure ducks post what to learn from each edit.
- [x] 10. Add/remove ducks in the interface.
- [x] 11. Duck editor + creator and a marketplace of ready-made ducks.
- [x] 12. Editor fields: name, title, description; knows instructions, memories, skills; capabilities.
- [x] 13. Capabilities include canvas, files, markdown (explainer tab); example explainer duck.
- [x] 14. Canvas tooltip says an agent manages it, like every duck.
- [x] 15. Duck settings are a side sheet, not a panel tab.
- [x] 16. Marketplace with ducks and skills: sub-nav, search, filters, featured ducks, add buttons.
- [x] 17. All agents are ducks. System ducks (pair programmer, syntax, data structure, canvas, explainer, file watcher) ship bundled; algorithm ducks (tracer, edge, archivist, typesetter, critic, narrator) install from the marketplace — shown installed.
- [x] 18. Docs Duck: documentation URLs configured in its sheet; posts a source card that quotes the passage inline, well formatted, URL kept as the source line.

## Chats & messages
- [x] 19. Composer sends a message into the chat; a file can be attached to the message.
- [x] 20. Hidden message type: the whole message hides, expanding into an attached-note explainer.
- [x] 21. Explainer style: figures, captions, code — in the chat and in the canvas, both, never moved.
- [x] 22. Messages carry beautiful inline elements (figures, syntax cards).
- [x] 23. Canvas comments: select an element, write a note; it lands in the chat referencing the element.
- [x] 24. Hidden elements name their sending duck (strip, opened card, canvas component).
- [x] 25. `messages-catalog` chat: one example of every block — diff, code, user with/without a file, rendered mermaid, rendered svg, hidden, and hidden-explains-hiding; each block's tooltip shows its Vercel JSON part.
- [x] 26. Hidden messages keep the normal message head (avatar, duck, role, blind tag); only content folds.
- [x] 27. Chats (not threads) + Slack-style message threads: reply to any message, side panel with parent, replies, composer.
- [x] 28. Duck pages start with a metadata bar before the title, collapsible, with a "generated" line marking everything below as duck-written.
- [x] 29. Messages catalog shows blocks standing alone: six bare one-block messages, one bare two-block, three text+one, one text+two — a message can be only elements.
- [x] 30. `@` mentions ducks (autocomplete, rendered as a pill); files use `/files` (watch list) or `/files name.md` (autocomplete, attaches).

## Duck-owned tabs
- [x] 31. Per-chat tabs; canvas is the canvas duck's versioned output.
- [x] 32. Hidden element never spoils the concept (never says "hash map").
- [x] 33. Canvas consolidates visual components (diagrams, code, notes); never a summary.
- [x] 34. Files tab sits alongside canvas as another duck's output.
- [x] 35. Canvas is unnumbered, a consolidated custom page — an integrated dashboard refactored by the canvas duck, not a linear aggregator.
- [x] 36. Explainer duck's `explain` tab: one markdown page per chat (prose, lists, inline code; no diagrams), versioned.
- [x] 37. New tab type `page`: HTML Duck renders a self-contained HTML page; every element is commentable.
- [x] 38. Duck-managed tabs show the duck's bubble (avatar pin) and a dynamic metadata block first; versioning lives there.
- [x] 39. Tabs have no green active underline; a green dot marks new duck output only.
- [x] 40. Word "frontmatter" removed; meta bar is collapsible, first, before any title, with a generated-content line.
- [x] 41. Page comments are an overlay/tooltip over an iframe-like frame: click to comment, add reactions — never page chrome.
- [x] 42. Meta annotations are the user's own: distinct blueprint identity, apart from the design, as open notes or tooltips, with traces outlining annotated elements.

## Meta notation & process
- [x] 43. Tooltips are documentation, visually attached to what they explain; ducks are blind — one instruction in, one message out.
- [x] 44. Tooltips sit on top of something and look like they belong to it.
- [x] 45. `/files` configures watching inline, connected to the input bar — never a popup.
- [x] 46. Append every instruction here; check it off; finish listed work before picking new instructions.

## Status

All 46 instructions are represented in `mock.html`. Verbatim tooltip inventory: `PLAN.md` §11.

## POC artifacts

- [x] 47. `poc/compare.html` — one page comparing five builds: Ink, reworked OpenTUI and Ratatui terminal prints (a per-case picker) over a GPUI ↔ HTML-mock wipe, regenerated by `poc/build-compare.ts`.
