# Spike: json-render + OpenUI Lang, one catalog, two renderers

Throw-away. Everything below was run; `./run-all.sh` reproduces it (`out/run-all.log` is one such run, exit 0).

## Installed versions (scripts/05-versions.ts)

| package | version | declared peers |
|---|---|---|
| `@json-render/core` | 0.23.2 | `zod@^4.0.0` |
| `@json-render/react` | 0.23.2 | `react@^19.2.3` |
| `@openuidev/lang-core` | 1.2.0 | `@modelcontextprotocol/sdk@>=1.0.0`, `zod@^3.25.0 \|\| ^4.0.0` |
| `@openuidev/react-lang` | 1.2.0 | `@modelcontextprotocol/sdk@>=1.0.0`, `react@*`, `react-dom@*`, `react-native@*`, `zod@^3.25.0 \|\| ^4.0.0` |
| `react` / `react-dom` | 19.3.1 | `react-dom` → `react@^19.3.1` |
| `zod` | 4.6.7 | — |

Names in the brief were all real, but not every API name was as guessed (see Surprises).

## Claim 1 — one Zod catalog, two renderers, same React components

**Verdict: holds with adapter.** Both renderers produced the *same markup* from the same three `ComponentDef`s.

Evidence (`scripts/01-claim1-render.tsx`):

```
=== same markup after unwrapping OpenUI runtime divs? === true
=== same visible text? === true
```

OpenUI wraps output in `<div aria-busy=…><div style=…>`; json-render emits the component tree directly. After stripping those two wrappers the HTML is byte-identical.

Structural constraints the adapter encodes:
- **OpenUI props are positional, in Zod key order**: `Card(title, children)`, `Stats(items)`, `Code(lang, lines)`. The prompt and parser derive this from `z.object` key order, so prop order is part of the contract.
- **Children must be declared as a prop of component refs**: `props.extend({ children: z.array(z.union([Stats.ref, Code.ref])) })`. Leaves are therefore defined first, containers second (forward refs to not-yet-defined components are unavailable).
- Container views get `renderNode` (not rendered nodes) and must map values through it; json-render hands over `children: ReactNode` already rendered.
- json-render needs `<JSONUIProvider registry=…>` around `<Renderer>` or `useVisibility` throws; the registry must come from `defineRegistry(catalog, { components, actions: {} })` — a raw `Record<string, Component>` receives `{element, emit, on, …}`, not `{props}`.
- `createCatalog`/`defineRegistry` type-require `actions: {}` even with no actions; the runtime-derived component map needs one boundary cast (`as unknown as Components<typeof catalog>`) because the catalog is built with `Object.fromEntries`.

## Claim 2 — prompt generation

**Verdict: holds.** Both emit a system prompt for the same three components.

Evidence (`scripts/02-claim2-prompts.tsx`, files in `out/`):

```
json-render catalog.prompt(): 15590 chars
OpenUI generateSystemPrompt(): 2611 chars
```

≈6.0× size difference, same component set. json-render's prompt describes the JSONL / RFC 6902 SpecStream output format plus state, bindings and actions; OpenUI's is mostly a syntax spec (`id = Component(args)`).

## Claim 3 — editing an existing body without re-emitting it

**Verdict: holds on both sides, no own implementation needed.**

3a, json-render ships the patch path (`applySpecPatch`, `applySpecStreamPatch`, `parseSpecStreamLine`, `compileSpecStream` in `@json-render/core`). `scripts/03-claim3-edit.tsx`:

```
parseSpecStreamLine → {"op":"replace","path":"/elements/stats/props/items/0/value","value":"38 ms"}
validateSpec (structure) → {"valid":true,"issues":[]}
catalog.validate (props) → ok
patched HTML: …<span class="value">38 ms</span>…
HTML after 2 ops: …data-lang="tsx"…bun run typecheck…
```

`applySpecPatch` mutates in place and returns the same object. `parseSpecStreamLine` parses a SpecStream line into a JSON Patch op.

3b, OpenUI ships `mergeStatements(existing, patch, rootId?)`. Re-emitting only `stats = …` replaced that statement, kept everything else, and a statement no longer reachable from `root` was garbage-collected:

```
root = Card("Release 2.4", [stats, code])
stats = Stats([{"label": "p50", "value": "38 ms"}, {"label": "p99", "value": "210 ms"}])
code = Code("bash", ["bun install", "bun test"])
```

## Claim 4 — structured, model-consumable validation errors

**Verdict: holds for OpenUI; does *not* hold for json-render.**

OpenUI (`scripts/04-claim4-validation.tsx`) returns typed per-error objects with stable codes, component, JSON path and the offending signature:

```json
{"code":"unknown-component","component":"Bogus","path":"","message":"Unknown component \"Bogus\" — not found in catalog or builtins. Available components: Stats, Code, Card"}
{"code":"missing-required","component":"Card","path":"/children","message":"missing required field \"/children\" — signature: Card(title*: string, children*: array)"}
{"code":"type-mismatch","component":"Card","path":"/title","message":"field \"/title\" expects string but got number"}
```

(`no-root` is reported as `severity: "warning"` and still renders the first statement.)

json-render:
- `validateSpec(spec)` is **structural only** — an unknown component returns `{"valid":true,"issues":[]}`; the unknown type is caught by `catalog.validate()` as `{"code":"invalid_value","values":["Stats","Code","Card"],"path":["elements","card","type"]}`.
- **Prop schemas are not checked at all once the catalog has more than one component.** Missing required prop, wrong type, and wrong shape all returned `accepted`; the bad shape only failed at render time as a raw thrown `ZodError`.
- Cause, confirmed empirically (`scripts/06-props-guard.ts` and the library source): `@json-render/react`'s own spec schema uses `props: propsOf("catalog.components")`, and `getPropsFromPath` falls back to `z.record(z.string(), z.unknown())` when the path resolves to more than one props schema. With 1 component it returns that component's Zod object.

```
1 component catalog: missing required 'lines' -> rejected
2 component catalog: missing required 'lines' -> ACCEPTED (prop not checked)
propsOf zod type, 1 component : object
propsOf zod type, 2 components: record
```

- Element ids of a valid body: json-render `["card","stats","code"]`; OpenUI statement names `["root","stats","code"]` — OpenUI's `ParseResult` exposes `statementCount`, `orphaned`, `unresolved` and `root.statementId`, but no statement-name list, so names were extracted with `^(\w+)\s*=` over the source.

## Adapter code size

`scripts/loc.ts` (code lines, blank/comment-only excluded):

```
catalog.tsx      66   (shared ComponentDefs: Zod props + views)
json-render.tsx  40
openui.tsx       69
```

175 code lines total: 66 shared, 109 of two-way adapter. Type-clean: `bunx tsc --noEmit` exits 0 (`run-all.sh` runs it).

## Surprises

1. **json-render silently disables prop validation with ≥2 components** (above). It is the single biggest finding: `catalog.validate()` looks like the safety net and is not one.
2. OpenUI's renderer logs React `Each child in a list should have a unique "key" prop` when a container has children (`scripts/07-openui-key-warning.tsx`); json-render's does not. Cosmetic only.
3. `actions: {}` is type-required by both `createCatalog` and `defineRegistry` even when the catalog declares no actions, despite the d.ts comment saying it is optional then.
4. `elementTreeSchema` is deprecated in favour of `schema`; `catalog.prompt()` exists (brief's guess was right), but OpenUI's prompt comes from `generateSystemPrompt({ library: library.toSpec() })`, not from the library object.
5. `@modelcontextprotocol/sdk` is a declared peer of both `@openuidev` packages, is not installed, and the render/parse/prompt path works without it.

## Not tested, and why

- Real model output quality / retry loops — no LLM calls were made; prompts were generated and inspected only.
- Streaming mid-chunk rendering — rendered final strings with `isStreaming: false`; `Renderer.Content` remount behaviour untested.
- Actions, state bindings (`$bindState`), visibility conditions, slots, OpenUI queries/tools — out of scope for the three claims.
- Browser/DOM interactivity — server-rendered markup only (`react-dom/server`).
- Whether the 1-vs-many prop-validation fallback is intentional in 0.23.2 or a bug — only the behaviour is established.
