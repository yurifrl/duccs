# Spike: `@earendil-works/pi-durable` 1.8.0 on Bun + a REAL model provider

**Verdict: works.** All six checks pass on Bun 1.4.4 against a real OpenAI-compatible gateway over the network (`https://aihub-gateway.fbrai.dev/v1`, model `deepseek-v4.1-flash-1017`) — no Node shim, no patching of the package, no `bun:sqlite` adapter.

Reproduce everything: `AIHUB_API_KEY=... bash run-all.sh` in this folder (writes `RUNLOG.txt`; ~45 s).

Provider wiring is 39 lines (`provider.ts`): `createProvider` + `openAICompletionsApi()` + `envApiKeyAuth`, then `models.setProvider(provider)`; the harness takes `{ provider: "aihub", modelId: "deepseek-v4.1-flash-1017" }`.

## Checks

| # | Check | Result | Evidence |
|---|-------|--------|----------|
| 1 | Real model completes one turn, calls a defined tool, answers using its result | **pass** | `bun check1.ts` → `[tool add ran] 391847 + 582914 = 974761` / `toolResult: add "sum=974761 marker=MARK-04647440"` / `assistant: "sum=974761 marker=MARK-04647440"` / `check1: PASS \| toolCalled=true \| markerInAnswer=true \| sumInAnswer=true`. Entry kinds: `pi.user,pi.system,pi.assistant,pi.tool-result,pi.assistant` |
| 2 | Timings: submit→first partial, submit→settled, three runs | **pass** | `bun check2.ts` → `run 1: settled=done/input settledMs=1847 firstGenerationMs=809 firstTextMs=1750 partialUpdates=8`; `run 2: settledMs=1534 firstGenerationMs=419 firstTextMs=1297`; `run 3: settledMs=1457 firstGenerationMs=672 firstTextMs=1025` |
| 3 | `watch()` yields partial answer text while streaming, and at what cadence | **pass** | `bun check3.ts` → `valueCalls: 49 generationFrames: 46 settledMs: 8117` / `gaps: n=45 min=101ms median=130ms max=199ms` / `text-bearing frames=6, first at 7344ms` / `check3: PASS \| everyFrameIsGrowingPrefix=true \| medianCommitGap=130ms \| commitsPerSecond=5.7` |
| 4 | Are partial **tool-call arguments** visible in watch before the entry commits? | **pass (answered)** | Real gateway: **no** — `check4.ts` → `generation frames: 4 \| frames with a toolCall: 0` / `first partial toolCall at: none` / `max partial html chars: 0`, while the call itself is complete: `committed toolCall: name=render htmlChars=2025`, `toolResult: render [{"type":"text","text":"rendered chars=2025"}]`. Cause is upstream, proven at the wire: `wire4.ts` → `sse chunks: 658` / `chunks carrying tool-call arguments: 1` / `argument piece lengths: [925]`. The harness *does* expose growing arguments when the stream chunks them: `check4b.ts` (same tool, local OpenAI-compatible SSE server) → 6 frames `htmlLen=143,295,447,599,751,897`, `html grew across frames: true`, `check4b: PASS \| partial tool arguments visible and growing` |
| 5 | `kill -9` while a slow tool runs; reopen in a fresh process | **pass** | `bash crash.sh` → `killed producer pid=97505` / `marker at kill time: start resume` / `recovered in 1275 ms` / `toolResult: stamp "receipt resume"` / `answer: " receipt resume"` / `marker before resume = ["start resume"]` / `marker after resume = ["start resume","rerun resume"]` / `check5: PASS \| toolResultCommitted=true \| receiptInAnswer=true \| toolExecutions=2`. The run resumed, replayed the interrupted tool (`replay: "safe"`), and settled — the tool executed twice in wall-clock terms, once per process |
| 6 | Two conversations concurrently, disjoint tool sets + system prompts, same model | **pass** | `bun check6.ts` → `conversation 1 tools = alpha \| instructions = "You are the ALPHA agent..."`, `conversation 2 tools = bravo \| instructions = "You are the BRAVO agent..."` / `both settled: done / done in 1583 ms (concurrently)` / `answer 1: " alpha-ONE\n\nI am the ALPHA agent."`, `answer 2: " bravo-TWO — I'm the BRAVO agent."` / `system 1 = {"model":[{"role":"system","content":"","sections":{"instructions":"<instructions>\nYou are the ALPHA agent..."},"toolsAdded":[{"name":"alpha"...` / `check6: PASS \| alphaOnlyInFirst=true \| bravoOnlyInSecond=true \| crossed=false \| ownTokens=true \| crossTokens=false \| ownSystem=true \| crossSystem=false` |

Not one of the six, but needed to answer check 4 honestly: `check4b.ts` and `wire4.ts` are the two supporting probes (chunked stream vs raw SSE chunk counts).

Every quoted line is copied from `RUNLOG.txt` in this folder, which the last `run-all.sh` wrote. Markers (`MARK-…`, `pid=…`, token values) and latencies are random per run; the assertion lines (`checkN: PASS …`) are what must match.

## Timings

Full `run-all.sh`: **45 s**.

| Section | Elapsed |
|---|---|
| check1 (one tool round) | 1 s |
| check2 (3 runs) | 5 s |
| check3 (streaming + cadence) | 9 s |
| check4 (real gateway, 46 s worth of model thinking in an earlier run; 5 s here) | 5 s |
| wire4 (raw SSE) | 19 s |
| check4b (local chunked stream) | 1 s |
| check5 (kill + resume) | 4 s |
| check6 (two conversations) | 2 s |

Model-side latency dominates and varies with how long the model thinks: settle time per single-tool-round turn was 1209 ms (check1), 11784 ms / 5114 ms (check4 across runs), 1275 ms for the resume's retried request. Time to first committed *generation* partial was 363–809 ms; time to first committed *text* was 1025–7344 ms because this model emits reasoning before prose.

## Workarounds

1. **`agent.tools` takes tool objects, not names.** `tools: ["alpha"]` stores `[undefined]` and the commit throws. Pass the `defineTool(...)` values: `tools: [alpha]`. (The stored document is then `["alpha"]`, which is what the runtime filters on — so the declared `readonly ToolRegistration[]` is correct and the names appear after serialization.)
2. **`registry.install()` takes an extension, not tools.** `registry.install(lucky, add)` silently installs nothing usable; the model then invents a text-mode call. Correct: `registry.install(defineExtension({ name: "spike", tools: [alpha, bravo] }))`.
3. **A tool's `execute` must return `{ output: [...] }`.** Returning a bare string is accepted by the types but produces an *empty* tool result — no error, the model just sees nothing and says "The stamp tool returned no output." Every tool in this folder returns `{ output: [{ type: "text", text: ... }] }`.
4. **The system prompt is not in the system message's `content`.** `instructions` lands in `pi.system` → `model[0].sections.instructions`, and `model[0].content` stays `""`. Reading `view.messages` for a `system` message gives `""`; the evidence must be read from the entry record itself.
5. **`EntryRecord` has no `.data` for `pi.system`.** `entry.data` is `undefined`; the record itself carries `model`. Reading from `view.messages` is the portable route.
6. **After a `kill -9`, delete `-wal` and `-shm` too, not just the db.** Removing only `crash.sqlite` leaves a stale `crash.sqlite-wal` and the next `openNodeSqliteStorage` dies at migration time. `crash.sh` removes `"$db" "$db-wal" "$db-shm"` and `check5a` also does `rmSync` on all three.
7. **Kill the actual `bun` process, not the launcher.** A first attempt read an empty pid file and killed nothing, so the "killed" producer kept running and the resume found a finished run — a false pass. `crash.sh` starts `bun` directly in the background and `wait`s on it after `kill -9`.
8. **Generate enough tokens.** With `maxTokens: 20` the gateway returns `finish_reason: "length"` after reasoning alone. `maxTokens: 4096` is used here.
9. **Reasoning models need `reasoning: false` + compat flags** on this model definition (`supportsDeveloperRole: false`, `supportsReasoningEffort: false`) or the request shape drifts; `reasoning_content` is still mapped to `thinking` blocks by pi-ai, which is why partial frames are mostly `thinking`.

## Errors (quoted)

- `TypeError: Value contains a non-JSON undefined; expected strict JSON` — `createConversation({ agent: { tools: ["alpha"] } })`; strings have no `.name`, so the change document stored `undefined`.
- `error: disk I/O error` / `errcode: 522, errstr: "disk I/O error"` at `BEGIN IMMEDIATE` inside `openNodeSqliteStorage` — stale `-wal`/`-shm` after a `kill -9` whose db file was deleted but whose sidecars were not.
- `TypeError: undefined is not an object (evaluating 'JSON.stringify(entry.data).slice')` — `pi.system` records carry `model`, not `data`.
- `error: Cannot find module './provider.ts' from '/private/tmp/dump5.ts'` — a probe script placed outside the folder cannot resolve the relative import.
- Model output before the tool wiring was fixed: assistant text `"\n\n<tool_call>\n{\"name\":\"lucky\",\"arguments\":{}}\n</tool_call>"` — the model imitating a tool call as prose because no native `tools` array reached the request. Direct `curl` to the same endpoint returned `"finish":"tool_calls","msg":{...,"tool_calls":[{"id":"call_4480...","function":{"name":"lucky","arguments":"{}"}}]}` for the same prompt, which is how the missing-tools cause was isolated.
- Check 5's first attempt reported a false pass: the "killed" process survived (`marker lines = ["start resume","finish resume"]`, `recovered in 0 ms`). Fixed by killing the real pid. The recorded run shows the honest state: `marker at kill time: start resume`, i.e. killed inside the tool.

## What I could not test, and why

- **Partial tool arguments against a provider that streams them.** The only real gateway available sends the whole argument blob in a single SSE delta (`chunks carrying tool-call arguments: 1`, 925 chars), so incremental arguments cannot be observed live there. The harness path was proven with a local OpenAI-compatible SSE server (`check4b.ts`) that chunks the arguments — real HTTP, but over loopback, not the internet.
- **A second real provider.** No Anthropic/OpenAI/Bedrock credentials on this machine; only one gateway and one model were exercised.
- **`progress.partialIntervalMs` tuning.** The default 100 ms throttle was observed (min gap 101 ms), but changing it needs a complete `HarnessSettings` object and was out of scope.
- **`replay: "unsafe"` under a real crash.** Check 5 uses `replay: "safe"`, where replay is allowed. The unsafe path (tool not re-run, marked failed) was not exercised here.
- **Process-level claim that the killed tool "may have partially run".** Unverifiable by construction; only the marker file's `start` without `finish` is evidence.
- **Linux/glibc `node:sqlite`.** Platform: macOS arm64 (Apple M4 Pro) only.
- **The package's own test suite.** Node-oriented; not run under Bun. This is a behavioural spot-check, not a conformance run.
