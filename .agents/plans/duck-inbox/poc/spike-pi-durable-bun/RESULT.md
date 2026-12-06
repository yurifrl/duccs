# Spike: `@earendil-works/pi-durable` 1.8.0 on Bun + SQLite

**Verdict: works.** All seven checks pass on Bun 1.4.4 with the *shipped* Node SQLite adapter — no `bun:sqlite` adapter, no Node fallback, no patching of the package.

Reproduce everything: `bash run-all.sh` in this folder (writes `RUNLOG.txt`; ~9 s).

## Checks

| # | Check | Result | Evidence |
|---|-------|--------|----------|
| 1 | `node:sqlite` + shipped `openNodeSqliteStorage` under Bun | **pass** | `bun --version` → `1.4.4`. `bun check1.ts` → `node:sqlite OK exports: DatabaseSync,Session,StatementSync,backup,constants,default` / `roundtrip: [{"id":1,"v":"hi"}]`. `bun check1b.ts` → `storage opened: SqliteStorage` / `closed ok`, exit 0 |
| 2 | `bun:sqlite` adapter fallback | **not run** | Not needed — check 1 passed. No adapter was written |
| 3 | One turn: model calls a defined tool, then answers | **pass** | `bun check3.ts` → `faux model = faux faux-1`, `[tool ran] hello bun`, `settled: done input`, `kinds = pi.user,pi.system,pi.assistant,pi.tool-result,pi.assistant` |
| 4 | `kill -9` mid-tool, reopen, `harness.resume()` | **pass** | `safe`: process killed (exit 137), marker `start safe t1` before, `start safe t1 rerun t1` after → tool **re-executed**, `tool-result = {"diagnostics":[]}`, transcript complete `pi.user,pi.system,pi.assistant,pi.tool-result,pi.assistant`. `unsafe`: **not** re-run (marker unchanged), result carries `{"severity":"error","code":"interrupted","message":"Tool slow was interrupted and may have partially run"}`; the model still answered, conversation consistent |
| 5 | Park on signal, exit process, deliver signal from a new process | **pass** | `bun check5a.ts` → `[parking] 12`, `kinds = pi.user,pi.system,pi.assistant` (no tool-result), `harness.wake() = {"active":false}`; new process `bun check5b.ts` → `signal result = "delivered"`, `after signal: …,pi.tool-result,pi.assistant`, tool saw the value: `tool text = [{"type":"text","text":"person said yes, 42"}]` |
| 6 | `conversation.watch` partial output during a run | **pass** | `bun check6.ts` → 12 `kind:"value"` callbacks in 1223 ms; live doc `pi.live.tools[0].output` grows `"chunk 1 w1\n"` → `"chunk 1 w1\nchunk 2 w1\n"` → `"…chunk 3 w1\n"` while `status: running`, then `done`. Payload one line: `{conversation:{id}, entries:[…], docs:{"pi.agent":{},"pi.live":{run,generation,tools:[{status,output}]},"pi.inbox":{items},…}}` |
| 7 | `bun build --compile` a binary that opens storage | **pass** | `bun build --compile entry7.ts --outfile spike-bin` → `[24ms] bundle 140 modules / [165ms] compile spike-bin`; `./spike-bin` → `done pi.user,pi.assistant`, exit 0; running it again on the same file → `pi.user,pi.assistant,pi.user,pi.assistant`, exit 0 (durable across binary restarts) |

Model path for checks 3–7: the built-in **faux provider** (`fauxProvider()` from `@earendil-works/pi-ai/providers/faux`) — no network, deterministic, no `AIHUB_API_KEY` touched.

## Workarounds needed

None in the engine. Every fix below was to *my* spike code, not to pi-durable:

1. **`context` must be a real chord Context.** I passed `{}`; commits then threw `TypeError: this.#parent.value is not a function`. Fix: `BACKGROUND_CONTEXT` from `@earendil-works/chord/context`. Same for `submission.wait({})` → `TypeError: undefined is not an object (evaluating 'context.abortSignal')`.
2. **A conversation's model must be set at `harness.root()`** or runs end `unanswered` with `reason:"no_model"`: `root(context, { agent: { model: { provider: faux.provider.id, modelId: faux.getModel().id }, tools: [tool] } })`. Note `tools` here is an array of tool *objects*.
3. **Faux tool calls need `stopReason: "toolUse"`**, otherwise the tool is never invoked and the model answers immediately: `fauxAssistantMessage(fauxToolCall("slow", {tag:"w1"}), { stopReason: "toolUse" })`.
4. **`TaskId` is a plain number at runtime**, so `writeFileSync(path, api.taskId)` throws; persist with `String(...)` and pass `Number(...)` to `harness.signal()`.
5. **No `conversation.transcript()`**; read history with `root.entries({order:"ascending"}, n, undefined, context)` (records are `{id, conversationId, kind, model}`, not `{entry:{kind}}`), or `new ConversationTranscript(...)` for paged views.
6. **Watch value shape** is `{conversation, entries, docs}`, not `{items}`; live state lives in `docs["pi.live"]`.
7. My shell PID capture for `kill -9` was wrong once (`kill: invalid usage`, tool ran to completion) — fixed in `run-all.sh`; not an engine issue.

Note on the README hint: the portable core (`pi-durable/storage/sqlite`) was never exercised with a hand-written facade, because Bun's `node:sqlite` is good enough that the `node` adapter runs unchanged. That removes the whole adapter workstream.

## Errors hit (quoted)

- `TypeError: root.transcript is not a function` (API guess)
- `TypeError: undefined is not an object (evaluating 'r.entry.kind')` (record shape)
- `TypeError: this.#parent.value is not a function` at `chord/dist/context/index.js:42` (my `{}` context)
- `TypeError: undefined is not an object (evaluating 'context.abortSignal')` at `chord/dist/context/index.js:91` (same cause)
- `TypeError: The "data" argument must be of type string…` writing `api.taskId` to a file
- `ENOENT: no such file or directory, open './parked-task-id.txt'` (consequence of the line above)
- `settled … "status":"unanswered","reason":"no_model"`
- `"errorMessage":"No more faux responses queued"` (faux script exhausted — model call after a tool with only one scripted response)
- `kill: invalid usage` (my shell bug)

## Not tested / limits of this evidence

- **Real provider over the network** (gateway `aihub-gateway.fbrai.dev`): not exercised; faux only. Nothing in the checks depends on the transport, but streaming partials from a real SSE stream were not observed.
- **Concurrency**: one process, one connection at a time. Two processes writing one SQLite file, and Bun-side write contention/locking, were not tested.
- **Scale**: DBs are kilobytes; no large-transcript or migration-perf measurement.
- **Package's own test suite** was not run under Bun (it is Node-oriented); this is a behavioural spot-check, not a conformance run.
- Check 4's `unsafe` path proves the *diagnostic* is recorded and the tool is not re-run; the process-level claim "may have partially run" is by design unverifiable.
- Platform: macOS arm64 (Apple M4 Pro) only. No Linux/glibc `node:sqlite` check.
