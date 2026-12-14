---
title: Build duck — durable pair-programming buddy TUI
date: 2026-12-05
description: Phase plan for a Bun-compiled TypeScript TUI on pi-durable (deepseek-v4.1 via aihub) that researches source files, skills and URLs, authors living HTML pages under .rubber-duck, and serves them from a React home page embedded in the binary.
tags: [duck, pi, pi-durable, pi-tui, bun, tui, react, sqlite, rubber-duck]
---

# Build `duck`

## Context

`/Users/yuri/Workdir/Yuri/rubber-duck` is empty. Target: one Bun-compiled binary `duck` that opens a
pi-based TUI; talks to deepseek-v4.1 through the `aihub` gateway (`AIHUB_API_KEY`); survives kills
without losing a turn; and maintains a versioned library of generated HTML "pages" in `.rubber-duck`,
one per provenance (watched file, skill, URL), browsable from a React home page served by the same
process and embedded in the binary.

Verified facts this plan rests on (checked on this machine, pi 1.8.0 packages, 2026-12-05):

- `@earendil-works/pi-durable@1.8.0` is published; `Harness.open(storage, options, context)`,
  `harness.root(ctx, {agent:{model,cwd}})`, `harness.signal`, `harness.inspect`, `harness.scanDocuments`,
  `harness.submissionByRequest`, `root.submit({type:"input",content,requestId},ctx)`, `root.watch(ctx)`,
  `defineExtension`, `section`, `defineTool`, `defineDocFamily`, `defineTask`, `createRegistry`,
  `createModels`, `CodingTools` (`@earendil-works/pi-durable/tools`) all exist as exported types.
- `@earendil-works/pi-tui@1.8.0`: `TuiMainScreen(new ProcessTerminal())`, `ui.start()`, `ui.addChild`,
  `ui.setFocus`, `ui.showOverlay(component, opts)`, `Editor`, `Markdown`, `SelectList`, `VStack`, `Text`.
- `@earendil-works/pi-ai@1.8.0`: `createModels()`, `createProvider()`, `envApiKeyAuth()` in
  `auth/helpers`, `providers/faux` for tests.
- aihub: base URL `https://aihub-gateway.fbrai.dev/v1`, OpenAI-compatible, `Authorization: Bearer
  $AIHUB_API_KEY`; model id `aihub/deepseek-v4.1-flash-1017` (verified: 200 + assistant content "OK";
  echoes `reasoning_content`/`thinking_blocks`, handled by pi's openai-completions API).
- `chord` SQLite storage uses `node:sqlite`; Bun 1.4.4 installs it, so `openNodeSqliteStorage(path)` is
  the storage backend. `pi-durable`'s root entry does not import native/wasm modules; `pi-tui` is pure JS
  (no native imports in `dist`), so `bun build --compile` is viable — retire this risk in Phase 0.
- Reference implementations to copy shapes from (fetch into `docs/refs/`, do not depend on them at
  runtime): pi-durable `test/examples/25-coding-agent.ts` (models, registry, settings, env, root),
  `24`/`13` (watch, submit), `26-plan-mode.ts` (doc + task + section), `13-chat.ts` (faux provider).

## Architecture decisions

1. **Durability lives in pi-durable, not in a hand-rolled journal.** `.rubber-duck/duck.db` (SQLite) is
   the source of truth; every model turn, tool call, and page version is a committed entry/doc before
   it is rendered. Startup reopens the same conversation; a SIGKILL mid-turn loses nothing.
2. **Model calls happen through conversation submissions, not ad-hoc HTTP.** Page work is a chain of
   durable submissions per turn (distill → blind render → review → optional revision) with
   `requestId = <pageKey>:<sourceHash>:
   <phase>`; `harness.submissionByRequest` makes re-runs after a crash return the existing receipt
   instead of a duplicate turn. This uses only confirmed APIs in pi-durable 1.8.0.
3. **Pages are a session-scoped document family** `duck.page` keyed by provenance key, with
   `history: "rewindable"`; HTML bodies live in the doc (capped history of 50) and are mirrored to
   `.rubber-duck/pages/<omp-style slug>/` so the web server is a filesystem reader and rebuilds are
   trivial. Doc commit first, mirror write second, reconcile from DB at boot.
4. **Heartbeat is host-side and policy-driven:** recursive `fs.watch` + debounce for `file` provenances,
   a 30-min sweep, URL re-checks with ETag/Last-Modified. It compares a sha256 of the source and only
   submits work when it differs from what was last published.
5. **TUI re-renders committed state on watch notifications** (bounded re-read of the newest entries)
   rather than replaying Chord ops; `watch` is used as the change signal. Simpler and sufficient; no
   token-level streaming (pi-durable emits none).
6. **Web app is boring:** Vite + React + TS, no router library (hash route), no UI kit, system fonts,
   poll `/api/pages` every 2s. Build output is inlined into one HTML string by a small script and
   imported as a TS constant — no asset loader assumptions inside `bun build --compile`.
7. **Generated pages are untrusted HTML:** served only from `/p/<slug>/<n>` with a restrictive CSP and
   rendered in the app inside `<iframe sandbox>` (no `allow-same-origin`, no scripts). Markdown/Meta
   strings from the model are escaped in React, never `dangerouslySetInnerHTML`.
8. **The page never names its source.** Generation is two-stage: a *distiller* reads the provenance and
   writes a concept brief — what to teach, which syntax to annotate, which questions to ask, in the
   abstract; a *blind renderer* receives only that brief and writes the HTML, never the path, symbols or
   surrounding code. The page reads like a field note about ideas the code needs ("I think this'll be
   useful — here's `for … range`, explained"), not a report about the code. The interaction budget is one
   CSS-only hidden layer (`<details>`) for the "this might be useful too — what is a hash map?" deep dive.
   A lint rejects output containing the source path/basename, identifiers declared in the source, test
   cases, or the phrase "the file".
9. **Visual target:** `preview/pocket-notes.html` is the bar for generated pages — suggestion cards with
   annotated syntax and variants, one italic-free `<details>` deep dive with an inline SVG model, zero
   scripts, zero external requests.

## File layout

```
package.json  tsconfig.json  .gitignore  README.md
scripts/build-web.ts        # vite build -> inline into src/generated/web-assets.ts
scripts/build-binary.ts     # bun build --compile
src/main.ts                 # boot: config -> storage -> harness -> heartbeat -> web -> tui|headless
src/cli.ts                  # util.parseArgs: default tui, `web`, `doctor`, `pages`; --cwd --port --no-web
src/config.ts               # paths, MODEL_ID, BASE_URL, port, page policy; env resolution
src/model.ts                # aihub provider + model catalog + faux switch for tests
src/durable/storage.ts      # openNodeSqliteStorage, .rubber-duck init, self-ignoring .gitignore
src/durable/harness.ts      # Harness.open, settings, env (NodeExecutionEnv), recovery, shutdown
src/durable/registry.ts     # createRegistry + install Duck extension + CodingTools
src/durable/extension.ts    # defineExtension Duck: prompt sections, tools, entries, tasks
src/durable/skills.ts       # SKILL.md discovery, skills index section, read_skill tool
src/pages/provenance.ts     # Provenance union, pageKey(), mirrorSlug(), hashSource()
src/pages/docs.ts           # PageDoc family + PageVersion/Question/Answer types
src/pages/mirror.ts         # atomic mirror writes, meta.json, reconcile(), readIndex()
src/pages/heartbeat.ts      # watcher, debounce, sweep, dedupe, task creation
src/pages/turn.ts           # PageTurnTask definition (phases over submissions)
src/pages/tools.ts          # propose_page, review_page, publish_page, ask_contributor
src/pages/server.ts         # Bun.serve routes, CSP, Host check, answers POST
src/tui/app.ts              # TuiMainScreen wiring, focus, quit/suspend, resize
src/tui/transcript.ts       # committed entries -> components; tool call/output rendering
src/tui/prompt.ts           # Editor + submit/steer/abort keybindings
src/tui/palette.ts          # Ctrl+P overlay (SelectList) + command dispatch
src/tui/commands.ts         # /model /skills /pages /watch /new /resume /abort /rewind /web /expand
src/tui/status.ts           # model, cwd, usage, pending tasks, web URL
src/generated/web-assets.ts # generated: one inlined index.html string
src/web/                    # index.html, main.tsx, App.tsx, PageView.tsx, api.ts, styles.css
test/unit/*.test.ts
test/e2e/*.test.ts
docs/refs/                  # pinned copies of the pi-durable examples read during Phase 0
```

## Steps

### Phase 0 — Risk retirement spike (no product code)

1. `bun init -y`; pin deps: `@earendil-works/pi-durable@1.8.0`, `pi-ai@1.8.0`, `pi-tui@1.8.0`,
   `pi-schema@1.8.0`, `@earendil-works/chord@1.8.0`; dev: `typescript`, `@types/bun`, `vite`,
   `@vitejs/plugin-react`, `react`, `react-dom`. `tsconfig` with `module: "preserve"`,
   `moduleResolution: "bundler"`, `strict`, `target: "es2023"`, `types: ["bun-types"]`.
2. Fetch the four reference examples listed in Context into `docs/refs/`.
3. Spike `spike.ts`: build the aihub provider, `createModels()`, open `MemoryStorage` + `Harness` with
   `CodingTools`, submit one input, print the answer; separately `new TuiMainScreen(new
   ProcessTerminal())` with a `Text` child to prove pi-tui boots.
4. `bun build spike.ts --compile --outfile /tmp/duck-spike` and run it: proves bundling of
   durable + pi-tui + `node:sqlite` (open a real `SqliteStorage` in the spike too).
5. Verify `CreateProviderOptions`/`Model` field names against `pi-ai/dist/providers/deepseek.js` and
   `pi-ai/dist/models.d.ts:222-263`; copy that provider's literal shape rather than guessing.
6. Record findings in `docs/refs/NOTES.md` (exact option names, sqlite path handling, any missing
   exports) — the implementation phases read this first.

**Gate:** `/tmp/duck-spike` prints a real deepseek answer through the harness and an empty TUI screen
mounts; `node:sqlite` file created; single-file binary produced.

### Phase 1 — Skeleton, config, doctor

1. `src/config.ts`: resolve `projectRoot` (cwd or `--cwd`), `stateDir = <root>/.rubber-duck`,
   `dbPath = stateDir/duck.db`, `pagesDir = stateDir/pages`, port (`DUCK_PORT` or ephemeral),
   model id (`DUCK_MODEL`, default `aihub/deepseek-v4.1-flash-1017`), api key chain
   `DUCK_API_KEY ?? AIHUB_API_KEY` (fail fast with the exact missing var name), page policy
   (`DUCK_PAGES=auto|daily|off`, default auto).
2. `src/model.ts`: `createProvider({...})` with base URL `https://aihub-gateway.fbrai.dev/v1`,
   `api: "openai-completions"`, `auth: { apiKey: envApiKeyAuth("aihub", ["AIHUB_API_KEY", "DUCK_API_KEY"]) }`,
   one model entry with `reasoning: true`, `limit: { context: 200000, output: 32000 }`,
   `input: ["text", "image"]`. `createModels()` + `setProvider`. `DUCK_FAUX=1` swaps in
   `registerFauxProvider()` for tests.
3. `src/durable/storage.ts`: `openNodeSqliteStorage(dbPath)`; create `.rubber-duck/` and
   `.rubber-duck/.gitignore` containing `*` on first run.
4. `src/durable/harness.ts`: `Harness.open(storage, options, BACKGROUND_CONTEXT)` with `models`,
   `registry` (Phase 1: empty + `CodingTools`), `settings`, `env` built like
   `examples/25-coding-agent.ts` (cwd-following `NodeExecutionEnv`), `onReport` → in-memory log;
   `harness.resume()`; `harness.root(ctx, { agent: { model: {provider:"aihub", modelId}, cwd },
   init: { } })`; expose `shutdown()` that aborts in-flight work and closes storage cleanly.
5. `src/cli.ts` + `src/main.ts`: `duck` (tui), `duck web`, `duck doctor`, `duck pages`. `doctor`
   checks: state dir writable, sqlite opens, model resolved, `AIHUB_API_KEY` present, gateway answers a
   1-token completion within 10s, pi-tui terminal detected; prints a table of resolved config.
6. `README.md`: install, env vars, quickstart, `.rubber-duck` layout.

**Gate:** `bun run doctor` → all green with a real gateway call; `duck --cwd /tmp/x doctor` creates
`.rubber-duck/duck.db` there; `bunx tsc --noEmit` clean.

### Phase 2 — Durable chat TUI

1. `src/durable/extension.ts`: `defineExtension({ name: "duck", sections: [section("preamble", ...),
   section("environment", cwd/os/date), section("skills", ...), section("pages", ...)], tools: [] })`.
   Preamble = pair-programming buddy: inspect before answering, small steps, explain tradeoffs, ask when
   the request is ambiguous, never paste whole files, cite paths.
2. `src/tui/app.ts`: `TuiMainScreen`, root `VStack` = transcript `ScrollView` + status `Text` + prompt
   `Editor`; `ui.start()`; SIGINT twice to quit; on quit print "run in flight — safe to quit; `duck`
   resumes" when `harness.inspect` shows live work; `SIGTERM` clean shutdown.
3. `src/tui/transcript.ts`: on `root.watch(ctx)` value events, re-read the newest 200 entries
   (`root.entries({}, 200, undefined, ctx)`) and map: user → `Text`; assistant → `Markdown`; tool call →
   one line `name(arg-summary)`; tool result → 2 lines truncated with `/expand` toggle; custom entries →
   styled notice. `PageUp` loads 200 older via cursor, prepended.
4. `src/tui/prompt.ts`: `Editor` with Enter submit, Shift+Enter newline, Esc abort
   (`root.abort`), busy policy `whenBusy: "follow-up"` (typing while busy queues). On submit:
   `root.submit({ type: "input", content, requestId: crypto.randomUUID() }, ctx)` — requestId survives
   accidental double-submit.
5. `src/tui/status.ts`: model id, cwd, `harness.usage(ctx)` tokens/cost, live tasks via
   `harness.watchTaskGraph(ctx)`, web URL. Refresh on commit + a 750ms `inspect` poll only while busy.
6. `src/tui/palette.ts` + `src/tui/commands.ts`: Ctrl+P overlay `SelectList`; commands `/model`
   (SelectList of catalog models → `root.configure({ agent: { model } }, ctx)`), `/skills`, `/pages`,
   `/watch <path>`, `/new`, `/resume`, `/abort`, `/rewind <n>`, `/expand`, `/web`, `/doctor`, `/quit`.
   `/` in the editor opens the same palette filtered.

**Gate:** `duck` in a real project: ask a question that forces a `read` tool call, get an answer, then
`kill -9` the process mid-answer, restart: the aborted turn resumes from committed state, transcript
intact, no duplicated user message. `/model` switching changes the model in the next turn's transcript.

### Phase 3 — Pages: doc family, mirror, heartbeat

1. `src/pages/provenance.ts`: `Provenance = {kind:"file",path} | {kind:"skill",name,path} |
   {kind:"url",url}`; `pageKey()` (`file:<rel>`, `skill:<name>`, `url:<url>`); `mirrorSlug()` — files use
   the omp path mirror (`--Users-yuri-x-src-a.ts--`), skills `skill--<name>--`, urls
   `url--<host>-<sha8>--`; `hashSource(bytes)` = sha256 hex.
2. `src/pages/docs.ts`: `defineDocFamily<PageState, string>({ kind: "duck.page", version: 1,
   scope: "session", history: "rewindable", fork: "asOf", initial })` with
   `PageState = { provenance, slug, sourceHash, current, versions: PageVersion[] (cap 50), status:
   "idle"|"generating"|"awaiting_contributor"|"failed", questions, answers, conversationId?,
   lastTaskId?, lastError?, updatedAt }`, `PageVersion = { n, createdAt, sourceHash, title, summary,
   html, review: { verdict, notes, rounds }, entryId }`. Unknown `provenance.kind` is rejected by a
   throwing `initial`-adjacent validator so old state never half-loads.
3. `src/pages/mirror.ts`: atomic writes (`tmp` + rename) of `pages/<slug>/versions/<n>.html`,
   `index.html` (copy of current), `meta.json` (everything except `html`); `readIndex()` for the server;
   `reconcile(harness)` at boot scans `duck.page` docs (`scanDocuments({ scope: "session", at: <latest>,
   kind: "duck.page" }, ...)`) and rewrites any missing/stale mirror file.
4. `src/pages/heartbeat.ts`: track = existing pages ∪ `duck.watchlist` session doc. `fs.watch(root,
   {recursive:true})` with 750ms per-path debounce, ignore `.git`, `node_modules`, `.rubber-duck`,
   `dist`, `build`, `.worktrees`, plus `.duckignore` globs; 30-min sweep for URL/skill pages and missed
   events; each candidate: hash source (file text ≤128KB, skill `SKILL.md` ≤64KB, URL fetch ≤512KB +
   ETag) → if equal to `PageState.sourceHash`, skip → else create a `PageTurnTask` **if none live**:
   one `root.commit` sets `status:"generating"`, `pendingHash`, `lastTaskId` and creates the task
   (`tx.createTask`, ownership conversation = the page's dedicated conversation, created lazily via
   `harness.createConversation`). Superseded input aborts the old task via `harness.abortTask`.
5. `src/pages/turn.ts`: `defineTask` `name: "duck.page-turn"`, `version: 1`; phases:
   `collect` (read evidence, persist it trimmed in the checkpoint) → `distill` (a distiller conversation
   turns the evidence into a **concept brief**: 2–3 suggestions in teaching order, the syntax to
   annotate, variants, one hidden deep dive, open questions — no paths, no declared identifiers, no test
   cases) → `render` (the blind renderer conversation receives **only** the brief, the HTML contract and
   the voice rules; its registry has no `read`/`bash`/`grep`) → `review` (rubric: does it teach, is each
   syntax annotation correct, does it feel like a field note, leak lint clean) → `revise` (only when
   verdict `revise`, max 1 round) → `contributor_prompt` (commit `status:"awaiting_contributor"` +
   questions, then `runtime.commit` returning `{status:"sleeping", until: now+7d,
   checkpoint:{phase:"publish"}, signals:[PageAnswer]}`) → `publish` (commit doc version + `sourceHash`,
   then `mirror.write`) → terminal. Every phase enters with `submissionByRequest(conversationId, reqId)`
   so a rerun reuses the committed receipt and never duplicates a turn; `abort()` commits a terminal
   `failed` outcome and clears `status`.
6. `src/pages/tools.ts`: tools installed for the page conversations: `propose_page` (title/summary/html
   draft, committed as a doc draft so the reviewer reads it from state; renderer-only), `review_page`
   (verdict + notes), `ask_contributor` (question list → signal-backed park), `publish_page` (only
   callable in `publish` phase: rejects unless review verdict is `pass`). Tools validate HTML limits
   (≤512KB, no `<script>`, no external URLs) and run the leak lint (source path/basename, declared
   identifiers, "the file", test-case names) before committing.

**Gate:** `duck` + `/watch src/foo.ts` + edit the file: exactly one new version appears under
`.rubber-duck/pages/--…--/versions/1.html`, meta.json current=1, doc history shows 1 incarnation;
edit again with no semantic change → hash equal → no new version; `kill -9` during `render` then
restart → task resumes and publishes exactly one version; a review-rejected draft yields 2 versions and
the notes recorded; the published HTML contains no path, basename or declared identifier, names no test
cases, and reads as a concept page about syntax the code implies.

### Phase 4 — Web server + React home

1. `src/web/`: `App.tsx` lists pages from `GET /api/pages` (title, provenance, current version,
   updatedAt, status, "awaiting you" badge), hash route `#/p/<slug>` shows versions and a sandboxed
   iframe to `/p/<slug>/<n>`, form for pending questions posting `POST /api/pages/<slug>/answers`.
   `styles.css` only: system font stack, `color-scheme: light dark`, one accent, no external assets.
2. `src/pages/server.ts`: `Bun.serve({ hostname: "127.0.0.1", port })`; routes: `/` (embedded HTML),
   `/api/pages`, `/api/pages/:slug` (meta + version list), `/api/pages/:slug/:n` (meta+html),
   `/p/:slug/:n` (raw HTML, `text/html; charset=utf-8`), `POST /api/pages/:slug/answers`
   (validate `content-type: application/json` + `x-duck: 1` header, body `{answers:[{questionId,text}]}`,
   then `harness.signal(taskId, PageAnswerKey, "answers", value, ctx)`; 409 when no live task).
   Headers on every response: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`;
   pages additionally `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline';
   img-src data: blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`. Reject requests
   whose `Host` is not `127.0.0.1[:port]`/`localhost[:port]` (DNS-rebind guard). In dev,
   `bun run dev:web` runs Vite with a proxy to the API port.
3. Print the URL at boot in the TUI status line; `duck web` runs the server + heartbeat headless and
   keeps running until SIGINT (that is the "duck web starts the webserver" path for scripts/tests).

**Gate:** `duck web` in a repo with 2 pages: browser shows both, versions render inside the sandboxed
iframe, answering a parked question resumes the task and produces the next version within one poll;
`curl -H 'Host: evil.example' localhost:PORT/` → 403; `duck` (TUI) also serves the same page.

### Phase 5 — Binary, e2e, polish

1. `scripts/build-web.ts`: `vite build` → read `web/dist/index.html` + its CSS/JS → inline into one
   string → write `src/generated/web-assets.ts`. `scripts/build-binary.ts`:
   `bun build src/main.ts --compile --minify --target=bun --outfile=dist/duck`.
   `package.json`: `build`, `build:web`, `dev`, `test`, `test:e2e`, `typecheck`.
2. `test/unit`: provenance keys + mirror slugs, `hashSource`, HTML validation (script/src rejection),
   leak lint (path, basename, declared identifiers, "the file", test-case names), CSP header builder,
   meta.json shape, `.duckignore` matching, `readIndex` sorting, answer payload validation.
3. `test/e2e` (faux provider, tmp dirs, no network, no repo side effects): full run — tmp project file →
   heartbeat → task (distill, render, review revise, publish) → mirror + `/api/pages` shows version 2 →
   edit file → version 3; unchanged edit → still 3. Crash test: spawn the app as a child,
   `DUCK_TEST_CRASH_AT=render` triggers `process.kill(pid, "SIGKILL")`, reopen, assert resume and exactly
   one published version. Parked-answer test: POST answers → publish.
4. README: binary build, env vars, page policy, `.rubber-duck` layout, security note (page content is
   sent to the gateway; `.rubber-duck` is git-ignored by default).

**Gate:** in a clean tmp dir: `./dist/duck doctor` green, `./dist/duck web` serves the home page, one
real deepseek generation produces a page, `bun test` and `bun run typecheck` green, `ls -lh dist/duck`
shows a single file with no sibling runtime files.

## Verification

Per-phase gates above are the checks. Final proof set, run once after the last edit:

- `bunx tsc --noEmit` — clean.
- `bun test` — unit + e2e green, including the SIGKILL resume test and the no-duplicate-version test.
- `bun run build && ./dist/duck doctor` in a fresh tmp project — green with a real gateway call.
- `./dist/duck web` + open `http://127.0.0.1:<port>/` — page list with ≥2 provenance kinds, sandboxed
  rendering, version switch, one answered question producing a new version.
- TUI evidence: drive `./dist/duck` in a PTY (`tui-testing` skill), capture frames for: normal answer,
  `/pages`, Ctrl+P palette, busy status, quit-with-live-run notice; then `kill -9` and resume.
- `duck doctor` output pasted into the final report as the "single binary works standalone" evidence.

## Risks & mitigations

- **`createProvider` / `Model` field drift** (1.8.0 experimental): Phase 0 copies the literal shape from
  a shipped provider and proves a real call before any product code.
- **`bun build --compile` + `node:sqlite`**: proven in Phase 0. Fallback: durable's
  `@earendil-works/pi-durable/storage/store` (blob store) or `jsonl` backend; storage is behind
  `src/durable/storage.ts`, one file to swap.
- **No token streaming in pi-durable**: accepted; UI shows a busy indicator and re-renders on commit.
  If needed later, `harness.inspect`/watch gives progress granularity, not deltas.
- **Cost/regeneration storm**: only tracked pages, hash-gated, debounced, `DUCK_PAGES=off|daily|auto`,
  sweep every 30 min, abort superseded tasks.
- **Generated page quality**: two-step draft→review with explicit rubric in the review prompt, max one
  revision; versions are cheap to inspect and the contributor can force a regeneration via `/watch`
  re-add or the web "regenerate" endpoint if added later.
- **`.rubber-duck` growth**: version cap 50 per page + SQLite vacuum on request; mirror prunes to the
  current 50.
- **Generated HTML as an attack surface**: CSP + `sandbox` iframe + no script tags allowed at write time
  + loopback-only bind + Host/header checks.

## Out of Scope

- Token-level streaming, multi-model routing UI, OAuth/login flows (single gateway key only).
- Human page editing in the web UI (answers only), diff view, SSE, semantic search over pages.
- Cloudflare Durable Objects / remote deployment; Windows support; notarization/packaging beyond the
  local `bun build --compile` artifact.
- MCP, sub-agents, LSP tooling, additional TUI features beyond the listed palette/commands (later work
  per the request).
- Auto-watching every file in a repo; watching is opt-in per page and persisted.
