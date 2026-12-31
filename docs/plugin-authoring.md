# Writing a plugin

A plugin is a folder with a `plugin.json` and one module that returns what it registers. The host
loads it whole or not at all: every registration is checked before one of them is committed, so a
plugin that returns one bad entry registers nothing and the load report says why.

```
plugins/watcher/
  plugin.json
  src/index.ts          # default export: (services: CoreServices) => PluginRegistrations
  src/production.ts     # what the production server registers instead: only the files tab
  src/task.ts           # the durable task that watches the disk
  src/complete.ts       # the hook that completes a typed path from the disk
```

## The manifest

```json
{
  "id": "watcher",
  "name": "Watcher",
  "version": "0.1.0",
  "production": "src/production.ts",
  "appVersion": ">=0.1.0"
}
```

`appVersion` is a semver range checked with `Bun.semver.satisfies` against the build's version; a
build that does not satisfy it refuses the plugin. `production` is optional and names the
registration module compiled into the production server; a plugin without it is local only. `view`
is optional and names the prebuilt browser module. Both paths are relative to the folder.

The host reads the first module file that exists, in this order: `src/index.ts`, `index.ts`,
`index.js`, `src/index.js`. Installed folders load before bundled ones, and a folder name that
sorts earlier loads earlier. Loading is `await import()`, so a plugin's top level runs once at
startup — keep it cheap and side-effect free.

## The module

```ts
export default function register(services: CoreServices): PluginRegistrations {
  return {
    tasks: [createWatcherTask()],
    capabilities: [filesWatch],
    tools: watchTools,
    ...registerFiles(), // the files tab, from src/production.ts
    hooks: [filesCompleteHook(services), filesPickHook(services)],
  }
}
```

The function may be async. Whatever it returns is the plugin's whole surface; the `services` it was
handed is also what each of its tools runs with, so a tool sees only the ids its own plugin was
granted.

`services.unload()` unregisters everything the plugin registered. The host calls it when the plugin
is replaced or uninstalled, and your own teardown may call it too — a second call must do nothing.

## What you can register

Every kind is a table keyed by id, except tools, which are keyed by the name the model calls.

| kind | shape | use it when |
| --- | --- | --- |
| `tools` | `Tool` | the model needs a new verb |
| `capabilities` | `Capability` | a grant with tools, instructions, settings and optional client views |
| `drivers` | `DuckDriver` | a duck with `driver: "<id>"` runs without the engine |
| `renderers` | `Renderer` | a canvas renderer's core half: structure, patch, validate |
| `tabTypes` | `TabType` | a tab a client can open, optionally drawn by a renderer. `channel: true` makes it a tab every channel has by itself, with no duck behind it; clients draw those before the ducks' tabs |
| `triggers` | `TriggerKind` | a new reason to wake a duck |
| `promptSections` | `PromptSection` | prompt text at a fixed place in the order |
| `saveTargets` | `SaveTarget` | somewhere a finished card can be filed |
| `marketSources` | `MarketSource` | where the market lists and installs from |
| `providers` | `ProviderSource` | where models come from: each provider names the driver a turn on it runs |
| `hooks` | `HookSubscription` | you observe or rewrite something the core does |
| `tasks` | `TaskDefinition` | durable background work with a start/stop |

The host refuses IDs already held by another plugin. Several plugins may register the same hook.

## Capability settings

Put the configuration schema on the capability. The host validates its defaults and the
configuration saved for each duck. A new grant starts with a copy of the current defaults.
Changing the defaults leaves existing grants alone.

The built-in form follows the schema. To group related fields, declare `groups` with an
`id`, a `title` and a list of top-level `fields` for each group. A field belongs to at most
one group. List the operations granted by the capability in `actions`. For a custom form,
set `settingsEditor` to a key in the browser module's `settings` export. See the
[coding capability](../plugins/coding/src/index.ts) and its
[selection editor](../plugins/coding/src/view.tsx).

A settings component receives a `SettingsView`. Its `scope` distinguishes `"defaults"` from
`"grant"`. Use `duckId` when describing an individual grant. Read the draft from `value`,
show field errors from `errors` and pass the complete next value to `onChange`, preserving
unrelated fields. The host owns the save. If the module is unavailable, the saved grant can
still be revoked.

If a capability needs the duck's own folders, declare the logical roots on the capability.
The [workspace grant](../plugins/capabilities/src/workspace/index.ts) uses
`mounts: [WORK_MOUNT, HOME_MOUNT]`. The host resolves the active grants, chooses the physical
paths and supplies the resulting mounts to the tool. A saved grant for a missing plugin earns
no mount. Reading a message that the duck posted earlier requires none of its grants.

## Tools

```ts
export const echo: Tool = {
  name: "echo",
  description: "Repeat the text back.",
  parameters: z.object({ text: z.string() }),
  afterCrash: "rerun",
  async execute(args) {
    const { text } = args as { text: string }
    return { output: text, part: { type: "text", text } }
  },
}
```

- `parameters` is validated before the call runs; a call that does not fit is answered with the
  reason and never reaches `execute`.
- `afterCrash` is the one rule the engine and the core both read: `"rerun"` may run again after the
  process died mid-call, `"interrupt"` is reported instead.
- In an ordinary turn the model reads `output` and the room sees `part`. Both land in one commit.
- Return `park` to hold the call across a restart: `{ park: { wait: "my_key", until?: epochMs } }`.
  The call holds no process; `services.engine.signal(ref, value)` answers it later, with the
  `WaitRef` that `services.engine.reader.pending(conversationId)` lists for it.
- `ctx.progress(part)` streams a part into the room while the turn still runs.

`ctx` carries `roomId`, `duckId`, `conversationId`, `callId`, the duck's earned `mounts` and
`services`. Use `ctx.capabilityId` and `ctx.config` together. They identify the grant that supplied
the tool and its parsed configuration, even when more than one grant offers the same name.
`ctx.turnId`, `ctx.signal` and `ctx.origin` come from the running turn. The host omits the origin
for blind ducks and replays. Use `ctx.signal?.throwIfAborted()` before an expensive operation
and again after any wait, especially before publishing a result.

A tool with `protected: true` runs only in an authorized private turn. It may read the approved
input or perform an explicit publication such as adding a review to the room. The host checks
the live grant before and after execution. Check the scope of each operation inside your tool
too. The model can choose arguments, but it cannot choose its sender, grant or turn.

For a protected call, the model sees `output`. The host skips the ordinary tool hooks, progress
parts and stored result parts. Keep the input and result out of logs, durable state, error
details and follow-up wakes. The room can see a query name and outcome, the final answer and
any explicit publication. A review is a published room message. Use a stable `actionKey` for the
same logical action across retries, and check `expectedRevision` for changes to its lifecycle.

## What `CoreServices` gives you

| member | what it is |
| --- | --- |
| `ids` | the ids your plugin registered, per kind |
| `log` | the core's log, with the scope already set to your plugin's id |
| `engine` | the engine port: conversations, entries, signals, commits |
| `watch` | the watch tables behind the watcher |
| `ducks` | the room's roster, and `call` to ask another duck |
| `turns` | admits a turn for a driver and reads back what it wrote |
| `harness` | opens an ordinary driver turn with the granted tools |
| `commands` | registers handlers for existing commands or defines typed operations |
| `state` | durable key-value storage scoped to the plugin |
| `access?` | binds a live workspace, resolves current grants and subscribes to permission changes |
| `messageContext?` | reads the room log epoch and registers a private context provider |
| `reviews?` | appends authorized, anchored review actions to the room log |
| `surfaces` | the version store behind a canvas |
| `pages` | URLs for your files and published pages, and `publish` |
| `unload` | unregisters this plugin, idempotently |

[`CoreServices`](../packages/contracts/src/plugin.ts) declares the rest.

No member hands you the database, the router or a transaction. A table you need is a table the core
owns and exposes; if one is missing, that is a contract change, not a private table.

## Hooks

A handler receives the payload and a draft. Return only the fields you change, or return
`undefined` to leave the draft alone. Handlers may be async. They run in registration order
and each sees the previous draft. Array fields accumulate.

| hook | payload | draft you may return |
| --- | --- | --- |
| `files.changed` | `change`, `rooms` | `wake`, `line` |
| `files.complete` | `prefix` | `choices` |
| `files.pick` | `roomId` | `paths`, `error` |
| `room.message.posted` | `message`, `room` | `wake` |
| `duck.wake` | `spec`, `event`, `input` | `drop`, `input`, `wake` |
| `duck.turn.settled` | `duck`, optional `event`, `outcome`, `tokens`, `costUsd` | `wake` |
| `prompt.build` | `spec`, `sections` | `sections` |
| `tool.before` | `name`, `args`, `duck` | `args`, `wait` |
| `tool.after` | `call`, `result` | `output`, `part` |
| `surface.published` | `surface`, `message` | `wake` |
| `surface.action` | `surfaceId`, `version`, `elementId`, `name`, `params` | `outcome` |
| `surface.comment` | `comment`, `element` | `wake`, `line` |
| `app.opened` | `cursor`, `awayMs` | `wake` |

Return `{ drop: true }` from `duck.wake` to stop the selected turn. A replacement `input` changes
the public instruction. For message turns the core adds only the file context the duck still
holds when it runs. A blind duck gets the generic wake notice, including when a hook supplies
replacement text. Mentioning a blind duck can wake it but never shares the post with it.

`room.message.posted` observes a newly committed public message once. It can request additional
recipients with `wake: [{ duckId, input }]`. The core skips ducks already selected for this post.
The hook runs alongside the direct deliveries, so use `duck.wake` for changes to a selected
duck's input. Follow-up wakes obey the room roster, chain depth and fan-out limits. They carry
public text only. The optional event on `duck.turn.settled` identifies the originating wake.
No hook receives the private ticket, captured buffer or private tool output.

`tool.before` can rewrite arguments or park an ordinary call. Use the tool's own authorization
checks for permissions. A `prompt.build` handler returns the sections it adds. Each handler has
a deadline defined by `HOOK_DEADLINE_MS`. The system file dialog in `files.pick` has its own
deadline so a person can choose a path.

## Posting messages

`message.post` takes `roomId` and `text`. Optional `refs` are an ordered array of
`{ kind, id }` with kind `file`, `duck` or `surface`. To reply, include `threadRoot` from this
room. Passing an existing reply ID resolves to its root. A missing parent fails with `stale`.

A client that needs receipts supplies both `sendId` and `logEpoch`. Create the UUID once for
the draft. A workspace view exposes the current epoch, also available in the room log index
(`0` when absent). An ordinary public post from a workspace can use this pattern.

```ts
import type { WorkspaceView } from "@duck/contracts"

function preparePost(view: WorkspaceView, text: string) {
  const post = { roomId: view.room.id, text, sendId: crypto.randomUUID(), logEpoch: view.logEpoch }
  return async () => {
    const receipt = await view.send("message.post", post)
    if (receipt?.logEpoch !== post.logEpoch) throw new Error("Delivery unconfirmed")
    return receipt.messageId
  }
}
```

The returned function can retry an unchanged draft after a lost reply. The core records the
receipt with the public message. A retry in the same room and epoch returns the same
`{ messageId, logEpoch }` without appending, reserving or waking ducks again, even after a
restart. Changing text, ordered refs, thread argument or `contextId` under that ID fails with
`conflict`. Clearing a room advances its epoch. Keep the draft on `stale` and let the user
review it before starting a new send. Older callers omit both fields and get `null` on success.

A receipt confirms the append. Model work continues independently. Clear only the accepted
draft, keeping edits made while awaiting the reply. Read the posted message's `deliveries`
for each selected duck. A `pending` delivery settles as `replied`, `silent`, `blocked`, `busy`,
`revoked`, `interrupted` or `failed`. A reply can include `replyId`. A restart marks unfinished
deliveries interrupted. Each conversation queues up to `MAX_PENDING_MANUAL_TURNS` questions in
order beyond the active turn. A full queue reports `busy` for that duck without losing the post.

## Private operations and attachments

Define a plugin operation with `services.commands.define(id, definition, handler)`. The definition
supplies Zod input and output schemas, a description, an effect and the exposed surfaces.
Use `expose: ["web"]` and `browserOnly: true` for an operation that requires a live app window.
The host supplies `context.sender` only for an authenticated app-origin browser socket. A
claimed surface, a pipe or a caller-supplied ID cannot grant that identity.

The default execution policy orders calls on one connection. Use `execution: { key: "roomId" }`
to order writes by a validated field, `"parallel"` for independent operations, and `"control"`
for answers, cancellation and release that must still work when work slots are full. Stop
on `context.signal` and release resources on `sender.signal`. The latter ends on disconnect or
plugin unload. The browser calls `view.invoke(id, input, signal)` and checks the returned
`ok` flag. The request and answer byte limits live in `@duck/contracts`.

A handler can use `sender.send({ pluginId, type: "plugin.request", payload })` for a request
to the owning window. Its workspace receives the event via `view.onPrivate(handler)` and
answers through a typed operation. Match the request and original sender before accepting
an answer. Reject duplicate or late answers once a request has settled. Use `plugin.cancel`
to stop outstanding work. Private events are scoped to that plugin and socket, so no room
subscription can replay them.

For a selection, use `view.compose(context)` to attach an in-memory `ComposerContext` to the
ordinary draft. Only the public question and references belong in its text and refs. The
first send includes the opaque `contextId` and single-use `ticket`. A receipt lookup needs
the original `contextId` but can omit the ticket. The digest excludes credentials.

Include the label, optional detail, `claimBy` deadline and revocation `signal` with the capture.
Supply `onRelease` for cleanup. An expired selection can still have a receipt for an earlier
attempt. Let the user retry that send, replace the capture or explicitly send the public draft
alone under a new ID. Keep captures out of local storage.

The host accepts one `MessageContextProvider` through `services.messageContext.register`.
The coding plugin supplies it in the bundled app. Its `reserve` checks the sending window,
room, capture and eligible recipients before the append. `bind(messageId)` associates a
successful reservation with the committed post. `turn(duckId)` gives an authorized recipient
a `ProtectedTurn` whose `authorize` rechecks access and whose `instruction` reads the approved
input on demand. Abort a revoked turn and make `release` idempotent. The preview supports
public receipts only. Use a real local app socket to test private sharing.

A driver opts into private turns by implementing `transient(turn)`. Return a fresh session
with `run(input)` and asynchronous `close()`. Use the supplied system prompt, model,
filtered tools, `turn.call` and `turn.signal`. Return only text intended for publication.
Discard prompts, tool results and provider state on close, including cancellation. A driver
without this isolated path cannot handle a protected turn.

## Views

A view is one browser ES module. Build it with `bun build` against the browser target:

```sh
bun build src/view.tsx --outdir dist --target browser --format esm \
  --external react --external react-dom --external react/jsx-runtime \
  --external @duck/ui --external @duck/contracts
```

Name the built module in the manifest's `view` field. A normal tab uses `tabTypes` and the
module's default export. A capability can also declare `settingsEditor`, `panels` and
`editorExtensions` without introducing another tab type. Each panel supplies `id`, `title`,
a `view` key and an optional numeric `order`. The keys refer to the module's `settings`,
`panels` and `editorExtensions` exports. The watcher has a channel tab drawn by the app,
so its manifest needs no view.

A module's optional `workspace(view)` returns the controller shared by its panels and editor
extensions in one window, room and plugin generation. Use `view.editor` to read the linked
workspace, current buffer and selection. Return extensions for the existing editor. Subscribe
to changes through the editor port and dispose workers and listeners when `view.signal`
aborts. Release outstanding leases and detach subscriptions when the room, connection or
plugin generation changes. Moving a panel keeps the controller alive. `view.activate(capabilityId, panelId)`
selects a contributed panel without relying on the room's current layout.

The app imports the built module on first use. A view receives the room, the ducks and the
same socket the app uses. Load assets relative to the module URL so they follow the current
plugin release.

### Inline surfaces and live tabs

A `data-surface` part names a published `{ surfaceId, version }`. The browser host checks
that the surface belongs to this room and passes that version's read as `view.inline`.
Use `useCanvas(view, "json-render")` or `useCanvas(view, "openui")` from `@duck/ui` for
canvas content. For metadata alone, use `usePluginSurface(view, renderer)`. The same hooks
follow room updates in a live tab. Opening an old message must keep showing v1 while the
duck drafts or publishes v2. Show an unavailable state if that version cannot be read.

## Terminal alternatives

The [OpenTUI client](../README.md#terminal-chat) can post public messages, create rooms,
manage workspace links, watches and duck access, and save public defaults. The host checks
each operation against its [terminal input schema](../packages/contracts/src/operation.ts).
A display function receives none of those permissions. Opening a reference cannot run a
surface action, post a message, start a watch or grant a duck access to a file.

Keep the block or surface the duck wrote. The terminal reads that same content. For example,
a diagram carries nodes, labeled edges and SVG. The text view can show `seen? · yes → skip`
and `seen? · no → shelve`. If the edges are missing, list the nodes. Joining them in array
order would turn a choice into a sequence.

For a catalog block, add a function to
[`blockAlternatives`](../plugins/capabilities/src/blocks/alternatives.ts). It receives one
validated block and returns a `TextPart`. Key the entry by the wire type that `catalogPartType`
assigns to the component. A diff uses `data-edit` and an attachment uses `file`.

The terminal tries its native view first. A table that exceeds the available width, for
example, falls back to labeled rows. The client draws the resulting text directly or shows
an unavailable line for that element. The client owns folding and navigation. A closed
`data-hidden` strip must never consult its children or start a surface read.

Register a canvas renderer through `renderers` and its tabs through `tabTypes` in the plugin
module. Export a `SurfaceAlternative` separately through the package's `/alternatives` entry.
A simpler format such as Markdown can supply text directly.

```ts
import type { SurfaceAlternative } from "@duck/contracts"

export const markdownView: SurfaceAlternative = {
  renderer: "markdown",
  visit(source, visitor) {
    if (typeof source !== "string") return visitor.unavailable("markdown")
    visitor.leaf("markdown", { type: "text", text: source })
  },
}
```

For a canvas, start at the root. Pass each container's ID, catalog name, checked props and
a callback to `visitor.layout`. Visit children in source order only when the callback runs.
Use `catalogPart(name, props)` for each leaf and pass its original ID to `visitor.leaf`.
Keep language-specific decoding in the renderer, as in
[OpenUI](../plugins/render-openui/src/alternatives.ts). Use `visitor.unavailable(id)` for
an incompatible element and keep its siblings. `Renderer.elementIds` lists addresses,
including unattached elements. It cannot tell you what to draw or authorize an action.

The [application](../packages/app/src/alternatives.ts) selects bundled alternatives and
supplies them through `@duck/app/runtime`. Each renderer has one owner. A duplicate fails
composition. Installing a plugin or naming a browser `view` in its manifest does not load
terminal code. A new wire type still needs a contract change.

Keep these exports free of tools, peer plugins, React and OpenTUI. They receive no socket,
private turn context or grant configuration. Never fetch a URL, run markup, dispatch an
action or include raw payloads and parser errors in a description. The HTML alternative
shows page status or a checked external origin. Only the client handles a reader's request
to inspect another published version.

### Public defaults in the terminal

On the `Capability`, list the top-level `configSchema` fields that a local terminal may
read and change in `publicSettings`. Omit the list to keep every field private to the
regular settings flow. For example, [Canvas](../plugins/capabilities/src/canvas/index.ts)
declares `publicSettings: ["renderer", "titles"]`. The form follows the selected fields
and their `groups`. A custom browser editor never runs in the terminal.

Choose only fields whose entire value, defaults, choices and descriptions are safe to
share. Keep credentials, private paths and arbitrary user data out of this list. Publishing
an object includes its declared children. The [core](../packages/core/src/operations/public-settings.ts)
accepts strings, numbers, booleans, enums and fixed objects of those fields, including
optional and defaulted values. A free-form record has no publishable field boundary.

`settings.public` supplies available model IDs, the default model, the selected schemas,
visible defaults and a revision. `settings.update` submits the full public draft with that
revision. The host rejects stale revisions and undeclared fields, merges changes with the
saved private fields and validates the result. Existing grants keep their configuration.
Test both a successful round trip and refusal of a stale save. Include a private sibling
and verify that it survives the update without appearing in either terminal reply.

## Published pages

`services.pages.publish(surfaceId, version, files)` writes each version to a folder of its own,
served at `/page/<roomId>/<surfaceId>/<version>`, so an older version stays readable after a newer
one lands.

Every page answers on an origin of its own: a host derived from its surface's identity, on the port
the core's pages listener picks at start — never the app's origin. A surface's versions share that
host, because the version is not part of it, so a page keeps its own storage and cookies across the
versions it has, and shares them with no other page and with nothing of the app's. The launch URL
the core prints carries the pages listener as the `pages` parameter, a view receives it as
`pagesOrigin`, and a page's address is built from it in `@duck/contracts`.

The policy is minted from `page.json` at request time and frozen per version:

```json
{ "connectSrc": ["https://api.example.com"], "frameSrc": ["https://video.example.com"] }
```

Each entry must be an origin — scheme, host and optional port, `http` or `https`, no wildcards and no
path — and a `page.json` with anything else is refused when the page is published. A page reaches
its own files (`connect-src 'self'`) and the origins its manifest declares; a page without the file
reaches its own files and nothing else. `frame-ancestors` names the app's origin, so only the app
frames a page. Anything else the folder needs is a change to the manifest, never a runtime request
for permission.

A market preview is content nobody has installed: it answers on a host of its own too, and its
policy is fixed at `connect-src 'self'` and `frame-src 'none'`, whatever its `page.json` declares.

## Testing a plugin

Run your tools directly against a fake core instead of a whole app. `plugins/capabilities/src/test-support.ts`
shows the shape: a `fakeCore()` that records commits, calls and turns and keeps documents in a map,
plus `callContext(core, overrides)` to build the `ToolContext` a test needs.

```ts
const core = fakeCore()
const result = await echo.execute({ text: "hi" }, callContext(core, { roomId: "room-1" }))
expect(result.output).toBe("hi")
expect(result.part).toEqual({ type: "text", text: "hi" })
expect(core.commits).toHaveLength(0)
```

A direct call to `echo.execute` returns the part. During a normal turn the host commits it.
Only a tool that explicitly requests a commit through its services writes to this fake core.

The core's own tests use [`testing.ts`](../packages/core/src/testing.ts), which `@duck/core` does
not export: `fakeServices()` returns a full `CoreServices`, `scriptedEngine()` is a conversation
you can park calls in, and `testHost()` is a real in-memory SQLite host.

Test the capability with an injected renderer. Keep tests that combine real plugins in the
[application suite](../packages/app/src/canvas.test.ts). It checks the catalog in both canvas
languages, including nested layouts, unreachable leaves and malformed siblings. For a new
alternative, test a missing description, a narrow pane and a folded block containing a
surface reference. Verify the closed block causes no read and a pinned browser view ignores
later drafts. Run `bun run check:capabilities` for the renderer and client suites and
`bun run check:operations` to include the session and package boundary checks.

Test the parts a call produces, the commit it makes, the wake it raises and the refusal it
gives. For end-to-end examples, [the message tests](../packages/core/src/core.test.ts)
exercise posting and retries. [The coding tests](../packages/app/src/coding.test.ts) and
[load tests](../packages/app/src/coding-load.test.ts) exercise real window identity,
revocation, interrupted sessions and capacity limits. The
[Chrome scenario](../packages/app/scripts/coding-scenario.ts) uses two isolated profiles with
different drafts of the same file. Run `bun run check:coding:web --fixture` after a web build
to check that each profile receives the correct review, including after a grant change.
