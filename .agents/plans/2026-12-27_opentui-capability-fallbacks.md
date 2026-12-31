---
title: OpenTUI fallback views and capability boundaries
date: 2026-12-27
description: Keep rich messages and versioned surfaces readable in a terminal while isolating grants, renderer knowledge and client code.
tags: [opentui, capabilities, renderers, architecture, testing]
---

# OpenTUI fallback views and capability boundaries

Implemented on `main` on 2026-12-27. The live OpenTUI client supersedes the first read-only milestone. The investigation and baseline line numbers below refer to `1fc413b`. See the [terminal controls](../../README.md#terminal-chat) and [plugin authoring guide](../../docs/plugin-authoring.md#terminal-alternatives) for current usage.

**Store the content once.** A capability controls what a duck may produce. The package that understands the content supplies a simpler representation. The client decides what it can display. A message must remain readable after its author loses a grant, subject to the reader's current access. Opening it must never grant a tool or wake a duck.

## Live terminal and host permissions

`bun run tui` uses the authenticated local pipe. The [host](../../packages/core/src/client/connection.ts) refuses terminal sessions on the browser transport. There is no browser identity, private attachment ticket or direct store access. The [operation definitions](../../packages/contracts/src/operation.ts) and [local session test](../../packages/app/src/local.test.ts) define and check the current permissions.

| View | Authority and limits |
| --- | --- |
| Chat | `room.list`, `duck.list`, `room.create`, `message.list`, `message.post`. `Ctrl+D` then `N` opens the room creator. Choose ducks with `Enter` before naming the room. The [composer](../../apps/tui/src/composer.ts) keeps drafts by room and thread. `@` and `/files` add public references. A post includes a send ID and log epoch, so a retry can recover the receipt without appending twice. A post may wake ducks. Reading the room never does. |
| Files | `workspace.list`, `workspace.open`, `workspace.browse`, `workspace.change`, `file.read`, `watch.get`. `watch.set` can remove legacy entries. Link an existing item by full path or reuse a saved folder. The [panel](../../apps/tui/src/files.ts) browses linked directories and previews text on request. `Space` changes a watch and `m` toggles quiet mode for a watched file. A new link starts with no watches or grants. Duck access belongs to a room, a renamed label applies across chats, and confirmed unlinking leaves the file on disk. No editor, debugger, file writes, moves or deletion. |
| Pages | `tab.list`, `surface.list`, `surface.read`, `surface.versions`. Read published content in the selected room at an explicit version. A Markdown tab can supply text directly. Other tabs without surfaces supply labels. Display alternatives have no client handle or action dispatch. |
| Settings | `settings.public`, `settings.update`. Choose an available model and edit only defaults declared in `Capability.publicSettings`. The [host](../../packages/core/src/operations/public-settings.ts) filters schemas and groups, checks the revision and merges the validated public draft with hidden fields. `s` saves and `r` reloads. Provider keys, private settings and existing grants stay outside this form. |

The following commands use the same authenticated session. The host checks their inputs and limits what each response can reveal. A display alternative cannot invoke any command.

| After `Ctrl+D` | Scope |
| --- | --- |
| `I` · [Manage room](../../apps/tui/src/rooms.ts) | `room.roster.add` invites the selected duck without replaying messages. `room.roster.remove` cancels its turn and revokes room access. Save a validated `room.settings.set` patch for the description, parallel turns or channel agent. `room.read` marks the room read. `room.clear` resets messages and conversations. Removing a member, clearing and `room.delete` require distinct confirmation words. The terminal cannot request file deletion. |
| `D` · [Duck workshop](../../apps/tui/src/ducks.ts) | `duck.get`, `duck.save`, `duck.versions`, `duck.rollback`, `duck.memory.get` and `duck.memory.set` use public definitions and version checks for edits. The workshop reuses the settings controls for public grant fields. The host verifies the exact confirmed grant changes and retains private configuration. `prompt.resolve` previews the prompt. `routine.run`, `replay.list` and `replay.run` use a room. Running a routine or replay can use a model. |
| `T` · Threads | Search loaded history, load earlier messages and reply with the original `threadRoot` through `message.post`. |
| `A` · Activity | `reactions.list` shows status, reason, token usage and cost for this room. |
| `L` · Library | `library.list` shows library items. `library.link` attaches or detaches a file in a room and `library.read` previews a linked file. No content writes or deletion. |
| `M` · Marketplace | `market.list` and `market.inspect` review catalog IDs. `market.install`, `market.update` and `market.uninstall` require a reviewed revision. `skill.list` and `skill.create` use public metadata. |
| `E` · [Export](../../apps/tui/src/exports.ts) | `save.targets` lists registered destinations. `save.run` takes a room, a current message or a published page version, and a destination ID. The host resolves the content and file location. |
| `V` · [Providers](../../apps/tui/src/providers.ts) | `providers.list` shows public status and models. The panel offers `providers.scan`, `providers.registry.search` and `providers.checkUpdate` only when the source advertises them. `providers.registry.install` and `providers.registry.remove` address one registry entry. `providers.restart` requires a specific provider in the terminal. Credentials and raw diagnostics stay on the host. |
| `B` · Manage pages | `page.update` edits page metadata. `surface.comment` and `surface.action` require an explicit command for a room and published version. These commands can wake ducks. Viewing a fallback cannot. |

The default leader is `Ctrl+D`. Use `Settings → TUI preferences` to save an override in `~/.config/Ducc/config.yaml`. Press the leader, release it, then choose `1` through `4` for Chat, Files, Pages or Settings. Use `[` or `]` after the leader for the previous or next room, `R` to refresh, `H` for keyboard help or `P` for the command palette. `F1` opens the palette directly. Type to filter, move with `↑` and `↓`, and press `Enter` to choose. `Esc` cancels the leader or palette.

In navigation, plain digits switch views and `:` opens the palette. In the message box they type normally. `Esc` leaves text entry and `i` returns to writing. The [terminal](../../apps/tui/src/terminal.ts) polls for new messages while composing. Public display alternatives remain pure and independent of these commands.

## Offline chat and settings preview

The [interactive mock](2026-12-27_opentui-chat/app.ts) follows the web shell on `f4acc46`. Build it from the repository root and open the resulting HTML locally.

```sh
bun .agents/plans/2026-12-27_opentui-chat/build.ts /tmp/ducc-shared-chat.html
```

Start in the message box. Use `@` to mention a duck and `/files` to open Files or attach a reference. Try switching channels with a draft in progress. Open **Files** to manage watches and workspaces. Adding and removing files changes links only. The terminal design excludes file editing and debugging. In **Settings**, try changing the Canvas renderer, saving, then switching views and coming back.

The web app, live terminal and mock use three modules from `@duck/client`.

| Shared behavior | What each client supplies |
| --- | --- |
| [Drafts](../../packages/client/src/drafts.ts) track messages, references, retries and acknowledgements per room and thread. | Each client owns a store. Web and terminal clients post to the core. The mock validates messages and appends them to an in-memory conversation. |
| [Composer](../../packages/client/src/composer.ts) handles matching, key actions and replacements up to the cursor. | The renderer supplies text offsets, focus, selection and the visible file and duck lists. |
| [Capability settings](../../packages/client/src/capability-settings.ts) derive fields, groups, validation and reset behavior from the advertised schema. | The renderer supplies controls. The [preview build](2026-12-27_opentui-chat/build.ts) extracts Canvas, HTML and Markdown definitions. Other app preferences use sample values. |

The preview resets on page reload. It has no live session. Neither a fallback view nor a form definition conveys permission to execute an operation.

## What the terminal should show

The [HTML mock](duck-inbox/mock.html#L1718) shows two outcomes. I reproduced `one item → seen before? → skip → shelve` in the [prototype](duck-inbox/poc/open-tui/src/views/thread.ts#L74) at 120, 96 and 70 columns. The [web fixture](../../apps/web/src/connection/fixture.ts#L571) already has the correct edges and an adjacent surface reference. Use that message as the first acceptance case.

```text
│ one item → seen before?
│   yes → skip it
│   no  → shelve it
│ Canvas · v1   [Enter] inspect
```

Show the key only when the target is available. Keep the [prototype's gutter, keyboard hints and responsive panes](duck-inbox/poc/open-tui/README.md). Measure the inner pane in cells. At 120 columns the conversation gets about 65. Keep state intelligible without color or hover.

| Content | When the rich view cannot draw it |
| --- | --- |
| Image or SVG | Show alt text and a distinct caption. With neither, say “Image · no description supplied”. Never fetch or print the image payload. |
| Diagram or Mermaid | Print labeled edges and isolated nodes. Use a flat edge list for cycles. Without usable edges, list known nodes without implying order. Show Mermaid as inert source. |
| Video, slides, deck | Show title, provider and duration, slide position and text, or progress, question and choices. Label unavailable interactions. |
| Table, stats, grid and the six layouts | Keep headers, headings, warnings and child order. Stack labeled values when columns no longer fit. Preserve access to every row. |
| Text, summary, warning, code, edit, source, file and tool status | Wrap prose. Keep severity, line notes, hunk signs, citations, filenames and media types. Show public tool name and state only. |
| Hidden content | Show title and optional promise. Expand exactly once on `e`. A collapsed subtree contributes no preview, search result, copy text or surface request. Folding controls display only. |
| Surface or panel | Read the referenced version. Render Markdown as text and canvases through the same catalog. For published HTML show title, version and page status. For an external frame show a safe origin. For browser-only panels show their public label and availability. |

## Implementation order

### 1. Repair ownership before adding another client

Run these checks independently. Each change gets its own regression test.

- **Grants.** [grantsFor](../../packages/core/src/ducks/grants.ts#L60) drops unavailable grants. [mountsFor](../../packages/core/src/ducks/resolve.ts#L195) checks the saved `workspace` ID. An in-memory probe with an empty registry produced zero grants and both `/work` and `/home`. This demonstrates inconsistent resolution. It does not establish a file read. Derive mount eligibility from the same active grants in `resolveDuck` and [the tool pipeline owner](../../packages/core/src/core.ts#L292). Declare required logical mounts on the workspace capability, with the host retaining authority over allowed roots and physical paths. Test missing, revoked and restored grants, independent skill mounts and first-grant tool precedence.
- **Element identity.** [surface.read](../../packages/core/src/operations/surfaces.ts#L70) searches arbitrary `id` fields. On validated OpenUI and JSON Render canvases it returned `[]` where [canvas_read](../../plugins/capabilities/src/canvas/read.ts#L30) returned `root, intro`. For a diagram it returned `inner` instead of `chart`. Inject the live renderer lookup and use `Renderer.elementIds` in both paths. Keep the reply shape, return no IDs when the renderer is absent, and retain readable metadata. Replace the [misleading Markdown test](../../packages/core/src/core.test.ts#L1516). IDs describe addresses only. Traverse reachable children from the root and never infer actions from IDs.
- **Version identity.** [PartView](../../packages/ui/src/catalog.tsx#L133) passes the version. [Both web callbacks](../../apps/web/src/App.tsx#L1329) discard it. [An unversioned read can return a draft](../../packages/core/src/rooms/surfaces.ts#L239). Carry the reference through the inline view and its read. Keep live tabs distinct. Move HTML sizing into its view and replace silent missing views with an explicit unavailable state. Prove v1 stays v1 while v2 and a draft exist.
- **Catalog ownership.** Use [catalogPartType and the Zod schemas](../../packages/contracts/src/catalog.ts#L261) for one checked leaf conversion. Replace divergent `partOf` implementations in [JSON Render](../../plugins/render-json-render/src/view.tsx#L43) and [OpenUI](../../plugins/render-openui/src/view.tsx#L46). Keep positional decoding in OpenUI. Derive [post_block guidance](../../plugins/capabilities/src/blocks/post-block.ts#L39) from the catalog, including `data-edit` and `file`. Derive [canvas title keys](../../plugins/capabilities/src/canvas/config.ts#L4) from `CANVAS_RENDERERS`. Move real renderer integration cases from the capability unit suite to `packages/app` and inject fakes locally. Include plugin source tests in `check:capabilities`.

### 2. Add one fallback path for each piece of content

Follow [ARCH](duck-inbox/ARCH.md#L68), [DESIGN §6](duck-inbox/DESIGN.md#L805), the [renderer spike](duck-inbox/poc/spike-renderers/RESULT.md) and [plugin authoring guide](../../docs/plugin-authoring.md). Keep the four stored formats, existing grants, prompts' meaning and wire data. OpenTUI stays in the proposed `apps/tui`. No extra model output, persisted preview, renderer ID or terminal flag on a duck.

- Export pure alternatives beside `plugins/capabilities/src/blocks` through a separate package entry that loads no tools. Each receives only its validated part and returns existing simple catalog parts such as text, summary or code. The host retains the original identity. Keep disclosure and surface resolution outside these functions. Do not reuse [Markdown export](../../plugins/save-markdown/src/markdown.ts#L73), which expands hidden content and can emit SVG and tool output.
- Let each renderer expose a pure view entry for its own format. Reuse `SpecSchema` and `openuiLibrary` with their existing parsers. Pass validated leaves and ordered layout children to the client through a small typed visitor in `packages/contracts`. Keep Markdown with its owner and HTML with `render-html`. No renderer imports a peer or loads browser code in Bun.
- Compose contributions explicitly in the app, keyed by existing part type or renderer. Reject duplicate ownership before activation. Resolve each visible element independently, including nested leaves. Try a supported native view, then its owner's simple alternative, then a labeled unavailable row. Draw alternatives directly with guaranteed text primitives so a failed fallback cannot recurse. Preserve siblings on failure. A wire schema mismatch gets a compatibility error at decoding, never an unchecked cast or raw object dump. Adding a view for a known type changes its contribution alone. A new wire type still requires contract compatibility work.

### 3. Connect a read-only slice (historical, superseded)

This initial scope established the display boundary before the host authorized the live controls above.

Use the [shared operation plan](2026-12-24_01-48-shared-operation-core.md#L79) and [headless startup plan](2026-12-24_13-50-zero-setup-ducc.md). Today [SurfaceClientSchema](../../packages/contracts/src/operation.ts#L47) has web, CLI and MCP, and [openClient](../../packages/app/src/runtime.ts#L98) accepts CLI or MCP. Add an explicit TUI session with only `room.list`, `message.list`, `surface.list`, `surface.read` and `surface.versions` exposed initially. Reuse `OperationClient`, the local session lifecycle and existing handlers. No browser identity, private tickets or direct store access.

The controller checks published room membership before following a reference and verifies room, ID and version on reply. Enforce access in the host. Apply application limits to parallel visible reads, deduplicate identical requests and ignore late results after folding, switching rooms or disconnecting. Bound nesting and detect reference cycles. Key focus and disclosure by room, message and part path or surface, version and element. Sanitize terminal controls before measuring or drawing, including in labels and errors. Pass no socket, grant config, private context or raw error into an alternative. No automatic file, URL, HTML or command execution.

### 4. Prove the boundaries

- Generate cases from all 18 leaves, six layouts, tool states and four surface formats. Exercise the same leaf in chat, nested hidden content and both canvases. Test missing plugins, invalid props, repeated references, stale reads, inaccessible rooms, malicious control sequences and no-description images. Assert that rendering issues no writes and that private operation data stays out of frames, logs and diagnostics. Check imports and built dependency graphs for peer, browser and terminal leaks.
- Use [headless frame capture](duck-inbox/poc/open-tui/scripts/frames.ts#L8) for the [five comparison scenes](duck-inbox/poc/compare.html), narrow widths, wide glyphs, monochrome, resize, non-TTY and teardown. Reproduce and fix the [folded canvas case](duck-inbox/poc/open-tui/src/views/panels.ts#L44) in the new path. Today “reads per item” is visible above its folded label in the mock. Require zero occurrences closed and one open. Preserve order, `v` for diffs and `[` / `]` for history.
- Run `bun run check:operations`, the explicit plugin and UI suites, the new TUI tests and `bun run typecheck`. After web changes run `bun run build:web` and verify the bundle served by the running app. Extend `docs/plugin-authoring.md` with one contribution example and its failure tests.

**Baseline checked.** 396 capability checks, 60 operation checks, 284 focused plugin/UI tests including `packages/ui/src/blocks/blocks.test.tsx` and two focused `surface.read` tests passed. The locked OpenTUI 0.9.9 prototype typechecked and rendered in a temporary copy. Passing suites leave the reproduced gaps above.

## Implementation and verification

The [application](../../packages/app/src/alternatives.ts) loads bundled display functions. [The reader](../../apps/tui/src/reader.ts) requests published versions only when the user opens a reference. Installed renderer code stays out of the terminal. Unknown views keep their labels. Navigation and disclosure are local, actions remain inert, and `r` reloads the snapshot.

The [bundle test](../../packages/app/src/alternatives.test.ts) checks transitive dependencies. The local session test now checks the live operation list, receipt retries, file isolation between rooms, refusal of file writes and stale settings saves. The [Files](../../apps/tui/src/files.test.ts) and [Settings](../../apps/tui/src/settings.test.ts) suites cover confirmation, cancellation and failed reads or saves.

**First read-only milestone, superseded.** The original local policy permitted five reads plus `tab.list`. On 2026-12-27, `bun run check:operations` passed 888 tests and workspace typechecks passed. The full suite with `TMPDIR=/private/tmp` passed 1,335 tests and skipped the real keychain and live agent checks. OpenTUI frames covered narrow and wide layouts, disclosure, version selection and monochrome. A live terminal exited cleanly. Chrome loaded the rebuilt bundle from a temporary production session with sample data and showed a pinned v1 next to the current v2. Older independently installed browser views can ignore the optional inline version input.
