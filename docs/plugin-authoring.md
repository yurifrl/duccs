# Writing a plugin

A plugin is a folder with a `plugin.json` and one module that returns what it registers. The host
loads it whole or not at all: every registration is checked before one of them is committed, so a
plugin that returns one bad entry registers nothing and the load report says why.

```
plugins/watcher/
  plugin.json
  src/index.ts          # default export: (services: CoreServices) => PluginRegistrations
  src/task.ts           # the durable task that watches the disk (§5)
  src/complete.ts       # the hook that completes a typed path from the disk (§6, §7)
```

## The manifest

```json
{
  "id": "watcher",
  "name": "Watcher",
  "version": "0.1.0",
  "appVersion": ">=0.0.0"
}
```

`appVersion` is a semver range checked with `Bun.semver.satisfies` against the build's version; a
build that does not satisfy it refuses the plugin. `view` is optional and names the prebuilt browser
module relative to the folder. Nothing else in the manifest gates anything.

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
    tabTypes: [{ id: FILES_TAB_TYPE, title: "files", channel: true }],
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
| `tools` | `Tool` | the model needs a new verb (§5) |
| `capabilities` | `Capability` | tools, prompt text and tab types that travel together (§3) |
| `drivers` | `DuckDriver` | a duck with `driver: "<id>"` runs without the engine (§3) |
| `renderers` | `Renderer` | a canvas renderer's core half: structure, patch, validate (§6) |
| `tabTypes` | `TabType` | a tab a client can open, optionally drawn by a renderer (§6). `channel: true` makes it a tab every channel has by itself, with no duck behind it; clients draw those before the ducks' tabs |
| `triggers` | `TriggerKind` | a new reason to wake a duck (§3) |
| `promptSections` | `PromptSection` | prompt text at a fixed place in the order (§2, §3) |
| `saveTargets` | `SaveTarget` | somewhere a finished card can be filed (§9) |
| `marketSources` | `MarketSource` | where the market lists and installs from (§9) |
| `providers` | `ProviderSource` | where models come from: each provider names the driver a turn on it runs (§3) |
| `hooks` | `HookSubscription` | you observe or rewrite something the core does (§2) |
| `tasks` | `TaskDefinition` | durable background work with a start/stop (§5) |

A id already held by another plugin is a refusal, not a silent overwrite. Hook names are the
exception: several plugins may register the same hook.

## Tools

```ts
export const echo: Tool = {
  name: "echo",
  description: "Repeat the text back.",
  parameters: z.object({ text: z.string() }),
  afterCrash: "rerun",
  async execute(args, ctx) {
    const { text } = args as { text: string }
    return { output: text, part: { type: "text", text } }
  },
}
```

- `parameters` is validated before the call runs; a call that does not fit is answered with the
  reason and never reaches `execute`.
- `afterCrash` is the one rule the engine and the core both read: `"rerun"` may run again after the
  process died mid-call, `"interrupt"` is reported instead.
- `output` is the short text the model reads next; `part` is what the room shows. Both land in one
  commit, so a block and its output are never apart.
- Return `park` to hold the call across a restart: `{ park: { wait: "my_key", until?: epochMs } }`.
  The call holds no process; `services.engine.signal(wait, value)` answers it later, and
  `ctx.progress(part)` streams a part into the room while the turn still runs.

`ctx` carries `roomId`, `duckId`, `conversationId`, `callId`, the `mounts` the duck earned (mount
path to absolute folder) and `services`.

## What `CoreServices` gives you

| member | what it is |
| --- | --- |
| `ids` | the ids your plugin registered, per kind |
| `log` | the core's log, with the scope already set to your plugin's id (§11) |
| `engine` | the engine port: conversations, entries, signals, commits |
| `watch` | the watch tables behind the watcher (§4) |
| `ducks` | the room's roster, and `call` to ask another duck (§3, §5) |
| `turns` | admits a turn for a driver and reads back what it wrote (§3 step 5) |
| `surfaces` | the version store behind a canvas (§6) |
| `pages` | URLs for your files and published pages, and `publish` (§6, §9) |
| `unload` | unregisters this plugin, idempotently (§2) |

No member hands you the database, the router or a transaction. A table you need is a table the core
owns and exposes; if one is missing, that is a contract change, not a private table.

## Hooks

A handler gets the payload plus the draft and returns the fields it changes (or nothing, to
decline). Handlers may be async. Several plugins may register the same hook; they run in
registration order and each sees the previous one's draft.

| hook | payload | draft you may return |
| --- | --- | --- |
| `files.changed` | `change`, `rooms` | `wake`, `line` |
| `files.complete` | `prefix` | `choices` |
| `room.message.posted` | `message`, `room` | `wake` |
| `duck.wake` | `spec`, `event`, `input` | `drop`, `input`, `wake` |
| `duck.turn.settled` | `duck`, `outcome`, `tokens`, `costUsd` | `wake` |
| `prompt.build` | `spec`, `sections` | `sections` |
| `tool.before` | `name`, `args`, `duck` | `args`, `wait` |
| `tool.after` | `call`, `result` | `output`, `part` |
| `surface.published` | `surface`, `message` | `wake` |
| `surface.action` | `surfaceId`, `version`, `elementId`, `name`, `params` | `outcome` |
| `surface.comment` | `comment`, `element` | `wake`, `line` |
| `app.opened` | `cursor`, `awayMs` | `wake` |

There is no deny path: `tool.before` rewrites the arguments or parks the call. `duck.wake` is the
one hook that can stop a turn — `drop: true` means the wake never runs. `prompt.build` receives the
sections so far and returns the section it adds.

## Views

A view is one browser ES module. Build it with `bun build` against the browser target:

```sh
bun build src/view.tsx --outdir dist --target browser --format esm \
  --external react --external react-dom --external react/jsx-runtime \
  --external @duck/ui --external @duck/contracts
```

Name the result in `plugin.json` as `view`, and register at least one `tabType`: a view that draws
no tab is never offered, because nothing would import it. The watcher ships no view: its `files` tab
is the channel's own, and the app draws it from `watch.get`, so its manifest names none.

The app serves the folder at `/plugin/<pluginId>/<path>`, so a view can fetch its own assets by a
relative path. It receives the room, the ducks and the wire — the same socket the app itself uses —
and holds no data of its own. The built module is loaded with `import()` on first use.

## Published pages

`services.pages.publish(surfaceId, version, files)` writes a version's folder under the project's
`/page/<roomId>/<surfaceId>/<version>`, from the version's own folder, so an older version stays
readable after a newer one lands.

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
expect(result.part).toEqual({ type: "text", text: "hi" })
expect(core.commits).toHaveLength(1)
```

For a plugin that talks to real core ports, `@duck/core`'s testing module has `fakeServices()`,
`fakePages()` and `fakeSurfaces()` (a store with nothing behind it), `scriptedEngine()` for a
conversation you can park calls in, `testHost()` for a real in-memory SQLite host, and `testSocket()`
for the wire. `fakeServices()` returns a full `CoreServices`, so a host-side test can pass it
straight to your `register()`.

Test the behaviour, not the wiring: the parts a call produces, the commit it makes, the wake it
raises, the refusal it gives. Do not assert on the shape of a registration the host already
validates.
