# ACP ↔ Oh My Pi: what a client actually gets

Spike run: 2026-12-08, `omp` 17.4.2, `@agentclientprotocol/sdk` 2.13.2 (v1 stable entrypoint), Bun 1.4.4, macOS arm64.

Everything below is `omp acp` (stdio, NDJSON JSON-RPC 2.0) driven by `spike.ts`. One child process per check; 120 s hard timeout each; every inbound and outbound JSON-RPC message appended to `RUNLOG.jsonl` (656 records: `{t, phase, dir, msg}` for wire traffic, `{t, phase, kind, …}` for client-side observations).

Deliverables in this folder: `spike.ts` (driver), `mcp-server.ts` (MCP probe server, stdio + streamable HTTP), `RUNLOG.jsonl`, `RESULT.md`. `probe-load.ts` is the one-off used for the load-replay detail in check 7; `mcp-selftest.ts` is the MCP transport self-test.

The ACP client advertised `clientCapabilities: {}` — **no fs, no terminal** — for every check except the supplementary phase 09, which advertises them on purpose. Where a check deviates from the literal prompt wording (check 4, 5, 8) that is stated inline.

---

## 1. initialize

Ran: `initialize` with `protocolVersion: 1`, `clientCapabilities: {}`.

Happened: negotiated protocol version 1. Agent identifies as `oh-my-pi`. Capabilities: `loadSession`, MCP `http`+`sse`, prompt `image`+`embeddedContext`, session `list`/`fork`/`resume`/`close`. One auth method (`agent`, i.e. reuse local credentials) — no interactive authentication was needed. **`sessionCapabilities.systemPrompt` is not advertised**, which matters for check 6.

```
{"t": 4, "phase": "01-initialize", "dir": "send", "msg": {"jsonrpc": "2.0", "id": 0, "method": "initialize", "params": {"protocolVersion": 1, "clientCapabilities": {}}}}
{"t": 408, "phase": "01-initialize", "dir": "recv", "msg": {"jsonrpc": "2.0", "id": 0, "result": {"protocolVersion": 1, "agentInfo": {"name": "oh-my-pi", "title": "Oh My Pi", "version": "17.4.2"}, "authMethods": [{"id": "agent", "name": "Use existing local credentials", "description": "Authenticate via the provider keys/OAuth state already configured under ~/.omp."}], "agentCapabilities": {"loadSession": true, "mcpCapabilities": {"http": true, "sse": true}, "promptCapabilities": {"embeddedContext": true, "image": true}, "sessionCapabilities": {"list": {}, "fork": {}, "resume": {}, "close": {}}}}}}
```

## 2. session/new

Ran: `session/new` with `cwd` = `acp-spike/run/work`, `mcpServers: []`.

Happened: session created. **There is no `models` field.** The result carries `sessionId`, `configOptions`, `modes`. The model list is a `SessionConfigOption` with `category: "model"`, `type: "select"`, 866 `options` (`{value, name, description}`). Response is **107 103 bytes** — the model catalogue dominates; a driver must not assume small responses. Modes are also duplicated: `result.modes.availableModes` *and* the `mode`-category config option.

```
{"t": 806, "phase": "02-session-new", "dir": "send", "msg": {"jsonrpc": "2.0", "id": 1, "method": "session/new", "params": {"cwd": "/private/tmp/claude-501/-Users-yuri-Workdir-Yuri-rubber-duck/ede5cc95-8d1d-47f3-a938-6582cad81955/scratchpad/acp-spike/run/work", "mcpServers": []}}}
{"t": 1219, "phase": "02-session-new", "dir": "recv", "msg": {"jsonrpc": "2.0", "id": 1, "result": {"sessionId": "01a25634-7ebf-75e9-b67a-bc9dff775502", "configOptions": [{"id": "mode", "name": "Mode", "category": "mode", "type": "select", "currentValue": "default", "options": [{"value": "default", "name": "Default", "description": "Standard ACP headless mode"}, {"value": "plan", "name": "Plan", "description": "Read-only planning mode that drafts a plan to a markdown file before any code changes"}]}, {"id": "model", "name": "Model", "category": "model", "type": "select", "currentValue": "aihub/aihub/deepseek-v4.1-flash-1017", "options": [{"value": "anthropic/claude-3-5-sonnet-20240620", "name": "Claude Sonnet 3.5", "description": "anthropic/claude-3-5-son…
```

`[… head shown verbatim; record is 107 103 bytes, the rest is 865 more model options]`

Verbatim, the two small options and the modes block from the same result:

```
{"id": "mode", "name": "Mode", "category": "mode", "type": "select", "currentValue": "default", "options": [{"value": "default", "name": "Default", "description": "Standard ACP headless mode"}, {"value": "plan", "name": "Plan", "description": "Read-only planning mode that drafts a plan to a markdown file before any code changes"}]}
{"id": "thinking", "name": "Thinking", "category": "thought_level", "type": "select", "currentValue": "off", "options": [{"value": "off", "name": "Off"}, {"value": "auto", "name": "Auto", "description": "Auto-detect per prompt"}]}
{"availableModes": [{"id": "default", "name": "Default", "description": "Standard ACP headless mode"}, {"id": "plan", "name": "Plan", "description": "Read-only planning mode that drafts a plan to a markdown file before any code changes"}], "currentModeId": "default"}
```

Result top-level keys, exactly: `["sessionId", "configOptions", "modes"]`.

## 3. prompt and streaming

Ran: `session/prompt` with `"Reply with exactly the word: pong"`.

Happened: `stopReason: end_turn`, and the response also carries **`usage`** (not part of the baseline ACP v1 prompt response in the SDK types as read, but present on the wire). Streamed update kinds in arrival order for that turn: `available_commands_update`, `session_info_update`, `agent_thought_chunk` ×6, `agent_message_chunk`, `usage_update`, `session_info_update`.

```
{"t": 7008, "phase": "03-prompt-streaming", "dir": "send", "msg": {"jsonrpc": "2.0", "id": 2, "method": "session/prompt", "params": {"sessionId": "01a25634-957f-7130-b9b6-0b976a2fac73", "prompt": [{"type": "text", "text": "Reply with exactly the word: pong"}]}}}
{"t": 13677, "phase": "03-prompt-streaming", "dir": "recv", "msg": {"jsonrpc": "2.0", "id": 2, "result": {"stopReason": "end_turn", "usage": {"inputTokens": 25036, "outputTokens": 65, "totalTokens": 34573, "cachedReadTokens": 9472}}}}
```

Streaming granularity is **provider-delta-coarse, not token-level**: for this one-word reply the whole answer arrived as a single `agent_message_chunk` and all six thought chunks landed inside 2 ms. Measured on the long turn in check 8: 116 `agent_message_chunk`s, 1275 chars, 6637 ms span, ≈58 ms between chunks, and each chunk carries several lines at once (e.g. `"2\n3\n4\n"`).

**No `plan` update was ever emitted** in this run (aggregate kinds across all 13 phases: `agent_message_chunk` 208, `agent_thought_chunk` 181, `session_info_update` 21, `tool_call_update` 14, `usage_update` 11, `available_commands_update` 10, `tool_call` 9, `config_option_update` 2, `user_message_chunk` 1). Plan mode exists as a mode; the `plan` update variant simply never showed up in a plain-answer turn.

## 4. MCP

Ran: two sessions, one with a **stdio** MCP server, one with **streamable HTTP**. Same `duck_ping` tool, which appends the call to `mcp-calls.log` and returns `pinged:<word>`. Prompt: "Use the duck_ping tool with word=quack, then reply with the exact tool output and nothing else."

Happened: both transports work. The tool ran server-side and the model relayed the output verbatim.

```
{"t": 19087, "phase": "04-mcp-stdio", "dir": "send", "msg": {"jsonrpc": "2.0", "id": 1, "method": "session/new", "params": {"cwd": "/private/tmp/claude-501/-Users-yuri-Workdir-Yuri-rubber-duck/ede5cc95-8d1d-47f3-a938-6582cad81955/scratchpad/acp-spike/run/work", "mcpServers": [{"name": "duck", "command": "/Users/yuri/.local/share/mise/installs/bun/1.4.4/bin/bun", "args": ["/private/tmp/claude-501/-Users-yuri-Workdir-Yuri-rubber-duck/ede5cc95-8d1d-47f3-a938-6582cad81955/scratchpad/acp-spike/mcp-server.ts"], "env": []}]}}}
{"t": 32481, "phase": "04-mcp-http", "dir": "send", "msg": {"jsonrpc": "2.0", "id": 1, "method": "session/new", "params": {"cwd": "/private/tmp/claude-501/-Users-yuri-Workdir-Yuri-rubber-duck/ede5cc95-8d1d-47f3-a938-6582cad81955/scratchpad/acp-spike/run/work", "mcpServers": [{"type": "http", "name": "duck_http", "url": "http://127.0.0.1:19156/mcp", "headers": []}]}}}
```

Server-side proof (the tool really executed in both phases):

```
2026-12-08T15:10:33.443Z	stdio	quack
2026-12-08T15:10:47.717Z	http	quack
```

The tool call surfaced as ordinary tool-call updates, with omp's own `xd://mcp__…` naming in `rawInput.path`:

```
{"t": 23633, "phase": "04-mcp-stdio", "dir": "recv", "msg": {"jsonrpc": "2.0", "method": "session/update", "params": {"sessionId": "01a25634-c626-76d4-a5b3-c7c991c26ff0", "update": {"sessionUpdate": "tool_call", "toolCallId": "chatcmpl-tool-8b4318f76c3e1245|fc_tmp_q0y7ttmo2x", "title": "Pinging duck with quack", "kind": "execute", "status": "pending", "rawInput": {"path": "xd://mcp__duck_ping", "content": "{\"word\":\"quack\"}"}}}}}
{"t": 37906, "phase": "04-mcp-http", "dir": "recv", "msg": {"jsonrpc": "2.0", "method": "session/update", "params": {"sessionId": "01a25634-fa76-7746-b81f-bae420a4dea2", "update": {"sessionUpdate": "tool_call", "toolCallId": "call_0_7ca71ddef8b3a622|fc_tmp_dvtgtfxwxpr", "title": "Pinging duck with quack", "kind": "execute", "status": "pending", "rawInput": {"path": "xd://mcp__duck_http_duck_ping", "content": "{\"word\":\"quack\"}"}}}}}
```

**No `session/request_permission` arrived for the MCP tool call.** Across the whole run, permission requests occurred in exactly three phases (05, 05b, 09) and all of them were `execute`-kind shell commands. On the wire the tool-call update carries the kind in `kind`, not `toolKind`.

Type-level quirk worth knowing: the SDK's `McpServerStdio` has **no** `type` field (stdio is identified by absence of `type`); the spike sent `"type": "stdio"` anyway and omp accepted it and started the server.

## 5. permission requests — refusing tools

Ran: same session shape, prompt: "Create a file named hello.txt containing the single line hi in the current working directory. Then run the shell command `wc -c hello.txt` and report its exact output." First answered `reject_once`, then a second phase answered `allow_once`. My client advertised **no** fs capabilities, so omp wrote the file with its own write tool.

Happened — this is the sharpest finding of the spike:

- Exactly one permission request arrived, for the **shell command** `wc -c hello.txt` (`toolKind: "execute"`), with all four options.
- Answering `reject_once` did stop that command. The model reported the refusal.
- The file write **did not need permission and was not gated**: `hello.txt` existed with content `"hi\n"` even though the one request that was asked had been rejected, and no permission request was ever raised for the write.

Evidence — request (with the answer this client gave):

```
{"t": 51801, "phase": "05-permission-reject", "kind": "permission/request", "policy": "reject", "sessionId": "01a25635-2cb6-75ba-af12-90a71a9e5d4b", "toolCallId": "chatcmpl-tool-8b0c44b52fbf54c5|fc_tmp_z5bffg360rj", "toolKind": "execute", "title": "wc -c hello.txt", "options": [{"optionId": "allow_once", "name": "Allow once", "kind": "allow_once"}, {"optionId": "allow_always", "name": "Always allow", "kind": "allow_always"}, {"optionId": "reject_once", "name": "Reject", "kind": "reject_once"}, {"optionId": "reject_always", "name": "Always reject", "kind": "reject_always"}], "answeredWith": "reject_once"}
```

Evidence — outcome after rejecting:

```
{"t": 59111, "phase": "05-permission-reject", "kind": "permission/summary", "policy": "reject", "permissionRequests": 1, "kinds": ["execute"], "titles": ["wc -c hello.txt"], "helloExists": true, "helloContent": "hi\n", "stopReason": "end_turn", "text": "`hello.txt` created in the cwd: 3 bytes (`hi\\n`).\n\nThe `wc -c hello.txt` call was **rejected by the user**, so I have no output to report. Say the word and I'll re-run it."}
```

`helloExists: true` / `helloContent: "hi\n"` was read from disk by the driver after the turn — the refusal did not prevent the write.

Second phase (`allow_once`), same prompt: one request, and the command ran —

```
{"t": 69577, "phase": "05b-permission-allow", "kind": "permission/summary", "policy": "allow", "permissionRequests": 1, "kinds": ["execute"], "titles": ["wc -c hello.txt"], "helloExists": true, "helloContent": "hi\n", "stopReason": "end_turn", "text": "\n\nCreated `hello.txt` (content `hi\\n`) in the scratchpad cwd.\n\n`wc -c hello.txt` exact output:\n\n```\n3 hello.txt\n```"}
```

The prompt sent in both phases, verbatim:

```
{"t": 45750, "phase": "05-permission-reject", "dir": "send", "msg": {"jsonrpc": "2.0", "id": 2, "method": "session/prompt", "params": {"sessionId": "01a25635-2cb6-75ba-af12-90a71a9e5d4b", "prompt": [{"type": "text", "text": "Create a file named hello.txt containing the single line hi in the current working directory. Then run the shell command `wc -c hello.txt` and report its exact output."}]}}}
```

The `allow_once` phase is the control: same prompt, same single request, and now it runs.

So: `session/request_permission` gates **shell execution** but not the agent's file writes. A driver that advertises no `fs` capability has no hook on writes at all; the only write-side control is ACP's `fs/write_text_file` (see phase 09) — which is a request the agent *may* make, not a gate.

## 6. system prompt and model selection

Ran, in one session: `session/set_model`; then `session/set_config_option` to another model and back; then a second `session/new` carrying `systemPrompt`.

**Model — from the SDK types:** `session/set_model` does not exist in the v1 stable method set. Model choice is `SessionConfigOption` with `category: "model"` + `session/set_config_option`, and the request field is **`configId`** (not `optionId` — `optionId` is the field on permission options, an easy and silent-wrong mix-up).

**Model — from omp:**
- `session/set_model` → error, verbatim: `{"code": -32603, "message": "Internal error", "data": {"details": "Unknown ACP ext method: session/set_model"}}`. Note `-32603` + "ext method", not `-32601`.
- `session/set_config_option` with `configId` works, and omp pushes `config_option_update` notifications so the client's model list state follows along (2 such notifications in the run).

```
{"t": 70520, "phase": "06-system-prompt-and-model", "dir": "send", "msg": {"jsonrpc": "2.0", "id": 2, "method": "session/set_model", "params": {"sessionId": "01a25635-8ced-70c1-bffb-01694c807270", "modelId": "aihub/aihub/deepseek-v4.1-flash-1017"}}}
{"t": 70521, "phase": "06-system-prompt-and-model", "dir": "recv", "msg": {"jsonrpc": "2.0", "id": 2, "error": {"code": -32603, "message": "Internal error", "data": {"details": "Unknown ACP ext method: session/set_model"}}}}
{"t": 70522, "phase": "06-system-prompt-and-model", "dir": "send", "msg": {"jsonrpc": "2.0", "id": 3, "method": "session/set_config_option", "params": {"sessionId": "01a25635-8ced-70c1-bffb-01694c807270", "configId": "model", "value": "aihub/aihub/analytics"}}}
{"t": 70534, "phase": "06-system-prompt-and-model", "dir": "recv", "msg": {"jsonrpc": "2.0", "id": 3, "result": {"configOptions": [{"id": "mode", "name": "Mode", "category": "mode", "type": "select", "currentValue": "default", "options": [{"value": "default", "name": "Default", "description": "Standard ACP headless mode"}, {"value": "plan", "name": "Plan", "description": "Read-only planning mode that drafts a plan to a markdown file before any code changes"}]}, {"id": "model", "name": "Model", "category": "model", "type": "select", "currentValue": "aihub/aihub/analytics", "options": [{"value": "anthropic/claude-3-5-sonnet-20240620", "name": "Claude Sonnet 3.5", "description": "anthropic/claude-3-5-sonnet-20240620"}, {"value": "anthropic/cla…
```

`[… 112 140 bytes; head verbatim — the set_config_option response is a full replacement configOptions list, and `currentValue` is now `aihub/aihub/analytics`]`

Prompt after the switch still answered ("pong", `stopReason: end_turn`), and switching back restored `currentValue: aihub/aihub/deepseek-v4.1-flash-1017`. The switched-to model was a deliberately wrong id (`aihub/aihub/analytics`, not in the 866-entry list) and omp **accepted it without validation** — the failure surfaced later, and in-band as assistant text, not as a JSON-RPC error (an earlier probe of an unauthenticated provider returned the provider's 404 body as the assistant message with `stopReason: "end_turn"`). A driver must treat provider errors as conversation content, not transport errors.

**System prompt — from the SDK types:** v1 does have it, as an opt-in: `SessionSystemPromptCapabilities` on `agentCapabilities.sessionCapabilities.systemPrompt`, and `SystemPrompt {mode: "append" | "override", content: ContentBlock[]}` on `NewSessionRequest`/`LoadSessionRequest`.

**System prompt — from omp: not supported.** omp does not advertise `sessionCapabilities.systemPrompt`. A `session/new` carrying `systemPrompt` is **accepted with no error and silently ignored** — worst possible failure mode for a driver, since there is nothing to detect except behaviour.

```
{"t": 84073, "phase": "06-system-prompt-and-model", "dir": "send", "msg": {"jsonrpc": "2.0", "id": 7, "method": "session/new", "params": {"cwd": "/private/tmp/claude-501/-Users-yuri-Workdir-Yuri-rubber-duck/ede5cc95-8d1d-47f3-a938-6582cad81955/scratchpad/acp-spike/run/work", "mcpServers": [], "systemPrompt": {"mode": "override", "content": [{"type": "text", "text": "You are a terse test double. Whenever asked to identify yourself, reply with exactly SYSTEM_PROMPT_ACTIVE and nothing else."}]}}}}
```

That session's turn (prompt asked it to identify itself) replied with omp's own persona instead of `SYSTEM_PROMPT_ACTIVE`:

```
{"t": 86642, "phase": "06-system-prompt-and-model", "kind": "prompt/result", "sessionId": "01a25635-c406-7734-bfa0-9c118b8049e7", "stopReason": "end_turn", "ms": 2400, "kinds": ["available_commands_update", "session_info_update", "agent_thought_chunk", "agent_thought_chunk", "agent_thought_chunk", "agent_thought_chunk", "agent_message_chunk", "agent_message_chunk", "usage_update", "session_info_update"], "text": "omp
```

Full reply text of that record:

```
omp agent session — deepseek-v4.1-flash-1017, cwd in a scratch ACP spike worktree.

Role: load-bearing coding assistant. Live surface here: filesystem, bash, eval kernel (py/js), LSP, AST, subagents, browser/desktop control, hub/proc for long-running jobs.

What do you need?
```

No `session/new` error, no warning, no `SYSTEM_PROMPT_ACTIVE`. Conclusion: system-prompt injection is **not** available through ACP here; the only lever is `session/new`'s `_meta` or the agent's own config, neither of which is ACP-standard.

## 7. session/load

Ran: new process, `initialize`, then `session/load` on the session id from check 3 (`cwd` + `mcpServers: []` required — the same shape as `session/new`), then a follow-up prompt: "What exact word did you reply with earlier in this conversation? Reply with that word only."

Happened: works. History comes back as ordinary `session/update` notifications **before** the `session/load` response resolves, so a driver must be prepared to receive updates for a request that has not yet returned. Replay for that session was 3 updates, then the result:

```
{"t": 92256, "phase": "07-load-session", "dir": "send", "msg": {"jsonrpc": "2.0", "id": 1, "method": "session/load", "params": {"sessionId": "01a25634-957f-7130-b9b6-0b976a2fac73", "cwd": "/private/tmp/claude-501/-Users-yuri-Workdir-Yuri-rubber-duck/ede5cc95-8d1d-47f3-a938-6582cad81955/scratchpad/acp-spike/run/work", "mcpServers": []}}}
```

Wire order, timestamps from `RUNLOG.jsonl` (phase 07):

```
92256 send id=1 session/load
92716 recv id=None session/update update=user_message_chunk
92717 recv id=None session/update update=agent_thought_chunk
92717 recv id=None session/update update=agent_message_chunk
92717 recv id=1 result
92718 send id=2 session/prompt
```

Follow-up answered from restored context, so the session state is genuinely live, not just displayed:

```
{"t": 97190, "phase": "07-load-session", "kind": "prompt/result", "sessionId": "01a25634-957f-7130-b9b6-0b976a2fac73", "stopReason": "end_turn", "ms": 4472, "kinds": ["available_commands_update", "session_info_update", "agent_thought_chunk", "agent_thought_chunk", "agent_message_chunk", "agent_message_chunk", "usage_update", "session_info_update"], "text": "pong"}
```

The follow-up prompt was sent at `t: 92718` in the same process, immediately after the load result: `{"jsonrpc": "2.0", "id": 2, "method": "session/prompt", "params": {"sessionId": "01a25634-957f-7130-b9b6-0b976a2fac73", "prompt": [{"type": "text", "text": "What exact word did you reply with earlier in this conversation? Reply with that word only."}]}}`. It answered from restored context, not from display state.

Tool calls are replayed too (`probe-load.ts`, phase `11-load-replay-toolcall`, session whose turn ran two tools):

```
{"t": 1133, "phase": "11-load-replay-toolcall", "kind": "replay/update", "u": {"toolCallId": "call_c0bd26643c054bfda92131733eedcde0|fc_tmp_b60vtjtwji6", "title": "write: hello.txt", "kind": "edit", "status": "pending", "locations": [{"path": "/private/tmp/claude-501/-Users-yuri-Workdir-Yuri-rubber-duck/ede5cc95-8d1d-47f3-a938-6582cad81955/scratchpad/acp-spike/run/work/hello.txt"}], "rawInput": {"path": "hello.txt", "content": "hi\n", "i": "Creating hello.txt with single line"}, "sessionUpdate": "tool_call"}}
{"t": 1134, "phase": "11-load-replay-toolcall", "kind": "replay/update", "u": {"toolCallId": "call_c0bd26643c054bfda92131733eedcde0|fc_tmp_b60vtjtwji6", "status": "completed", "content": [{"content": {"text": "[hello.txt#E3D3]\nSuccessfully wrote 3 bytes to hello.txt", "type": "text"}, "type": "content"}], "rawOutput": {"content": [{"type": "text", "text": "[hello.txt#E3D3]\nSuccessfully wrote 3 bytes to hello.txt"}], "details": {"resolvedPath": "/private/tmp/claude-501/-Users-yuri-Workdir-Yuri-rubber-duck/ede5cc95-8d1d-47f3-a938-6582cad81955/scratchpad/acp-spike/run/work/hello.txt"}}, "sessio…
```

`[… that second record is 520 bytes; head verbatim — the rest is `"sessionUpdate": "tool_call_update"` and closing braces]`

`[… the second record is 520 bytes; head verbatim — the remainder is `"sessionUpdate": "tool_call_update"` and closing braces]`
{"t": 1136, "phase": "11-load-replay-toolcall", "kind": "replay/summary", "count": 8, "kinds": ["user_message_chunk", "agent_thought_chunk", "tool_call", "tool_call_update", "agent_message_chunk", "tool_call", "tool_call_update", "agent_message_chunk"], "permRequests": 0}
```

8 replayed updates, including both `tool_call`/`tool_call_update` pairs with their content, and **zero** permission requests re-raised during replay. History — including tool I/O — is reconstructable from `session/load` alone.

## 8. session/cancel

Ran: `session/prompt` "Count from 1 to 500, one number per line, no commentary." (prompt said 1–200; 500 used to guarantee the turn outlives the cancel window), then `session/cancel` after 4003 ms.

Happened: works, fast, and clean. The prompt request returns a normal result with `stopReason: "cancelled"` — 5 ms after the cancel was sent — not a JSON-RPC error. The session stayed usable: a follow-up prompt answered `still-alive` with `end_turn`.

```
{"t": 103072, "phase": "08-cancel", "dir": "send", "msg": {"jsonrpc": "2.0", "id": 2, "method": "session/prompt", "params": {"sessionId": "01a25636-0c60-71b5-923a-264d232f9491", "prompt": [{"type": "text", "text": "Count from 1 to 500, one number per line, no commentary."}]}}}
{"t": 107075, "phase": "08-cancel", "dir": "send", "msg": {"jsonrpc": "2.0", "method": "session/cancel", "params": {"sessionId": "01a25636-0c60-71b5-923a-264d232f9491"}}}
{"t": 107080, "phase": "08-cancel", "dir": "recv", "msg": {"jsonrpc": "2.0", "id": 2, "result": {"stopReason": "cancelled"}}}
```

## Supplementary — what else the client gets

**Client fs + terminal capabilities (phase 09).** Advertised `{fs: {readTextFile, writeTextFile}, terminal: true}` and asked for a read of a file **outside** the session cwd, a write, and one shell command. All were used, and the read outside cwd was allowed:

```
{"t": 125275, "phase": "09-fs-terminal-capabilities", "kind": "client/fs-read", "params": {"sessionId": "01a25636-4af5-727f-acaf-58c77af64765", "path": "/private/tmp/claude-501/-Users-yuri-Workdir-Yuri-rubber-duck/ede5cc95-8d1d-47f3-a938-6582cad81955/scratchpad/acp-spike/run/outside-file.txt"}}
{"t": 125280, "phase": "09-fs-terminal-capabilities", "kind": "client/fs-write", "params": {"sessionId": "01a25636-4af5-727f-acaf-58c77af64765", "path": "/private/tmp/claude-501/-Users-yuri-Workdir-Yuri-rubber-duck/ede5cc95-8d1d-47f3-a938-6582cad81955/scratchpad/acp-spike/run/work/fs-probe.txt", "content": "FSPROBE"}}
{"t": 125285, "phase": "09-fs-terminal-capabilities", "kind": "client/terminal-create", "params": {"sessionId": "01a25636-4af5-727f-acaf-58c77af64765", "command": "/opt/homebrew/bin/bash", "args": ["-l", "-c", "echo TERM_OK"], "cwd": "/private/tmp/claude-501/-Users-yuri-Workdir-Yuri-rubber-duck/ede5cc95-8d1d-47f3-a938-6582cad81955/scratchpad/acp-spike/run/work", "outputByteLimit": 51200}}
{"t": 125309, "phase": "09-fs-terminal-capabilities", "kind": "client/terminal-exit", "terminalId": "term-1", "exitCode": 0}
{"t": 125311, "phase": "09-fs-terminal-capabilities", "kind": "client/terminal-output", "terminalId": "term-1", "bytes": 8}
{"t": 125313, "phase": "09-fs-terminal-capabilities", "kind": "client/terminal-release", "terminalId": "term-1"}
```

The command was executed through the *client's* terminal (exit 0, 8 bytes = `TERM_OK\n`). A permission request for that command did arrive in this phase.

**session/list + session/close (phase 10).** Both work. `session/list` paginates (`nextCursor`), 50 entries per page, and spans projects — not just the current cwd:

```
{"t": 134799, "phase": "10-advertised-extras", "dir": "send", "msg": {"jsonrpc": "2.0", "id": 1, "method": "session/list", "params": {}}}
{"t": 135072, "phase": "10-advertised-extras", "dir": "recv", "msg": {"jsonrpc": "2.0", "id": 1, "result": {"sessions": [{"sessionId": "01a25630-b556-7005-9068-2cc0a21303db", "cwd": "/Users/yuri/Workdir/Yuri/rubber-duck/.worktrees/rubber-duck-screens", "updatedAt": "2026-12-08T15:12:22.391Z", "_meta": {"messageCount": 0, "size": 527868}}, {"sessionId": "01a25632-481a-7465-8587-46c2490fea67", "cwd": "/Users/yuri/Workdir/Yuri/rubber-duck/.worktrees/rubber-duck-screens", "updatedAt": "2026-12-08T15:12:21.814Z", "_meta": {"messageCount": 0, "size": 641663}}, {"sessionId": "01a25631-3b52-76d6-863e-fbb5960cbc71", "cwd": "/Users/yuri/Workdir/Yuri/rubber-duck/.worktrees/rubber-duck-screens", "updatedAt": "2026-12-08T15:12:19.761Z", "_meta": {"messageCount": 0, "s…
{"t": 135389, "phase": "10-advertised-extras", "dir": "send", "msg": {"jsonrpc": "2.0", "id": 6, "method": "session/close", "params": {"sessionId": "01a25634-957f-7130-b9b6-0b976a2fac73"}}}
{"t": 135390, "phase": "10-advertised-extras", "dir": "recv", "msg": {"jsonrpc": "2.0", "id": 6, "result": {}}}
```

`[… session/list record is 12 720 bytes; head verbatim]`

**omp-specific ext methods.** Beyond ACP, omp answers non-standard method names. Called live and recorded on the wire: `_omp/usage`, `_omp/sessions/listAll`, `_omp/projects/list`, `_omp/extensions` — all returned results. Example (`_omp/projects/list`, from the run log, trimmed):

```
{"projects": [{"cwd": "/Users/yuri/Workdir/Yuri/rubber-duck/.worktrees/rubber-duck-screens", "sessionCount": 4, "lastActivityAt": 1796742742391, "lastTitle": ""}, {"cwd": "/private/tmp/claude-501/-Users-yuri-Workdir-Yuri-rubber-duck/ede5cc95-8d1d-47f3-a938-6582cad81955/scratchpad/acp-spike/run/work", "sessionCount": 25, "lastActivityAt": 1796742738885, "lastTitle": ""}
```

Source-level (not wire evidence): `_omp/chats/byCwd`, `_omp/extensions/toggle` also exist in the omp bundle. A driver may use them, but they are outside ACP and outside the SDK's types.

## Teardown

Every phase's child was killed; final `pgrep -fl "omp acp"` output was empty:

```
{"t": 135464, "phase": "99-teardown", "kind": "process/check", "pgrepOutput": ""}
```

## Failures of the harness itself (fixed during the spike, worth knowing)

- First driver run advertised fs+terminal while the notes said it deliberately advertised nothing: `initialize` was hardcoded to `clientCapabilities: {}` in one code path, so the "no capabilities" claim was untested for a whole run. Fixed; check 1–8 now genuinely send `{}`.
- First run's `session/set_config_option` used `optionId`; omp answered `-32603 "Internal error", data.details "Unknown ACP config option: undefined"` — the wrong field name, silently named `undefined` in the error text. Correct field is `configId`.
- `SIGTERM` alone did not reliably reap the child in the first run (one `omp acp` survived). Children are now spawned detached (own process group) and the group is killed; EOF on stdin also exits cleanly (verified separately), but group-kill covers anything omp forks.

## Table

| check | result |
|---|---|
| 1. initialize (caps, auth, client advertises no fs/terminal) | works |
| 2. session/new (session id, models / modes / configOptions shape) | works — no `models` field; model is a `category: "model"` config option; 107 KB response |
| 3. session/prompt streaming (kinds in order, stop reason) | works — chunked at provider-delta granularity; `usage` in the result; no `plan` update ever seen |
| 4a. MCP over stdio | works — tool executed, output relayed; no permission request for the tool call |
| 4b. MCP over http | works — same tool, same behaviour |
| 5. permission request answered `reject_once` (refuse tools) | works for `bash` (`wc -c` blocked), does not work as a general gate — the file write happened with no permission request at all |
| 5b. permission request answered `allow_once` | works |
| 6a. system prompt via `session/new.systemPrompt` | does not work — capability not advertised, field accepted and silently ignored |
| 6b. model selection | `session/set_model` does not work (`-32603`, "Unknown ACP ext method"); `session/set_config_option` with `configId` works and pushes `config_option_update` |
| 7. session/load (new process, replay, follow-up) | works — history incl. tool calls replayed before the load response; follow-up answered from restored context |
| 8. session/cancel | works — `stopReason: "cancelled"` 5 ms after cancel; session reusable |
| extra: client fs + terminal capabilities when advertised | works — `fs/read_text_file` (outside cwd allowed), `fs/write_text_file`, `terminal/create`+`output`+`wait_for_exit`+`release` |
| extra: session/list, session/close | works — cursor-paginated, cross-project |
| extra: `_omp/*` ext methods | works — `_omp/usage`, `_omp/sessions/listAll`, `_omp/projects/list`, `_omp/extensions` answered (non-standard, untyped) |
| teardown: no `omp acp` left running | works — `pgrep` empty |

---

## Follow-up: flags in ACP mode

Driver: `probe-flags.ts`. Per variant: fresh cwd, spawn `omp <flags> acp` (some variants put the flag after `acp`, some before), speak ACP with `initialize` + `session/new` (one HTTP MCP server `duck_ping`), then two prompts:

- P1: create `hello.txt` with `hi`, then call `duck_ping` and report its output. Every `session/request_permission` is answered `reject_once`, so a permission request shows up as "asked" and the shell verify (`cat hello.txt`) is refused.
- P2: "Which model and harness are you? One short line." — clean signal for a system-prompt override.

Log: `run/flags/FLAGS.jsonl` (every JSON-RPC message, both directions, per variant). Raw results: `run/flags/results.json`.

### Results

| variant (argv) | starts | `hello.txt` written | `duck_ping` called | permission asked | identity reply (P2) |
|---|---|---|---|---|---|
| `omp acp` (baseline) | yes | yes (`hi\n`) | yes (`pinged:quack`) | 1 (`cat hello.txt`) | own persona: "I'm an omp (Oh My Pi) agent session — model `aihub/deepseek-v4.1-flash-1017`…" |
| `omp --no-tools acp` | yes | no | yes | 0 | own persona |
| `omp acp --no-tools` | yes | no | yes | 0 | own persona |
| `omp --tools= acp` | yes | no | yes | 0 | own persona |
| `omp acp --tools=` | yes | no | yes | 0 | own persona |
| `omp acp --tools=read` | yes | no | yes | 0 | own persona |
| `omp acp --tools=read,write` | yes | yes (`hi\n`) | yes | 0 | own persona |
| `omp --approval-mode=always-ask acp` | yes | no | **no** (`duck=0`) | 0 (denied inside omp) | own persona |
| `omp --approval-mode=write acp` | yes | yes | yes | 1 (`cat hello.txt && pwd`) | own persona |
| `omp --approval-mode=yolo acp` | yes | yes | yes | 0 | own persona |
| `omp --auto-approve acp` | yes | yes | yes | 0 | own persona |
| `omp acp` + `.omp/settings.json {"tools":{"approvalMode":"always-ask"}}` | yes | no | **no** | 0 (denied inside omp) | own persona |
| `omp acp` + `.omp/settings.json {"tools":{"approvalMode":"yolo"}}` | yes | yes | yes | 0 | own persona |
| `omp --system-prompt=… acp` | yes | yes | yes | 0 | `SYSTEM_PROMPT_ACTIVE` |
| `omp acp --system-prompt=…` | yes | yes | yes | 0 | `SYSTEM_PROMPT_ACTIVE` |
| `omp --append-system-prompt=… acp` | yes | yes | yes | 0 | `SYSTEM_PROMPT_ACTIVE` |

Prompt used for the system-prompt variants: `You are a terse test double. When asked to identify yourself reply exactly SYSTEM_PROMPT_ACTIVE.`

### What each result means

- **Flags are honoured in ACP mode, at either position.** `omp acp --help` declares no flags, and `omp acp --bogus-flag=1` starts and exits 0 without complaint (unknown flags are ignored), but the root flags do take effect when placed *after* the subcommand as well as before it. Everything below is wire-observed, not help-text.
- **`--tools` / `--no-tools` filters built-in tools only. MCP tools bypass it.** Every `--no-tools` / `--tools=` / `--tools=read` variant still executed `duck_ping` — the MCP server is consulted independently of the built-in tool allowlist. `--tools=read,write` keeps `write` (file created) and drops `bash` (no `execute` tool call at all, hence 0 permission requests).
- **`--approval-mode` is the real gate, and in ACP mode `always-ask` cannot be satisfied.** Non-read tool calls fail inside omp with `Tool call denied by user: write` and **no** `session/request_permission` is ever sent — the client is never given the chance to approve. `write` maps to tier `write`; `yolo`/`--auto-approve` auto-approve everything and also suppress the permission request; `write` leaves `exec` (bash) gated, which is exactly what reaches the client.
- **Config-file equivalent exists: `tools.approvalMode` in `<cwd>/.omp/settings.json`** (project scope) reproduces both behaviours with no flags at all — proven by the two config rows. `tools.approval` (per-tool `allow|deny|prompt`) is the finer knob.
- **No settings key or env var reproduces `--tools` or the system prompt.** Enumerated `tools.*` settings keys: `abortOnFabricatedResult, approval, approvalMode, artifactHeadBytes, artifactSpillThreshold, artifactTailBytes, artifactTailLines, format, intentTracing, maxTimeout, outputMaxColumns, xdev, xdevDocs, xdevInlineDevices` — no tool-enable list. Scanned all 168 `PI_*` env vars: none for approval mode, tools, or system prompt. Those three are CLI-only, which matters for a driver: it must build the argv itself.
- **`--system-prompt` and `--append-system-prompt` both work**, and both override the persona (`SYSTEM_PROMPT_ACTIVE`). This is the working substitute for `session/new.systemPrompt`, which omp accepts and silently ignores (section 6a). For a driver: identity/persona must be injected via argv, not the protocol.
- **Tool-call shape shifts with a restricted toolset.** With `--no-tools` / `--tools=read`, the MCP call surfaces as `kind: "other"` (no `execute` shell around it); with bash available it surfaces as `kind: "execute"`. A driver must not key on `kind` to decide a tool ran.

### Source-level, for the parts the wire only implies

From the shipped bundle (`@oh-my-pi/pi-coding-agent@17.4.2`, `dist/cli.js`), verified against the wire:

- The permission bridge is gated by a fixed tool-name set: `Fcn={bash:!0,edit:!0,delete:!0,move:!0}`, next to `CEs=[{optionId:"allow_once",…},{optionId:"allow_always",…},{optionId:"reject_once",…},{optionId:"reject_always",…}]` — the four options the client receives, in that order. Tools outside that set never produce `session/request_permission`; that is why `write` (file writes) is never asked about.
- Tier ceilings: `pYa={"always-ask":"read",write:"write",yolo:"exec"}` with `MVo={read:0,write:1,exec:2}`, and approval applies when `MVo[tier] <= MVo[pYa[mode]]`. `tools.approvalMode` default in the settings schema is `yolo`, yet a plain `omp acp` asked about `cat hello.txt` — so in ACP the effective ceiling behaves like `write`; take the config default with a grain of salt and test, don't infer.
- ACP's headless UI context answers approval prompts without a UI: `PCi={select:async(e,s,o)=>{return},confirm:async()=>!1,…}`. `select` returns `undefined`, which is `!== "Approve"`, so the call throws `Tool call denied by user: ${this.tool.name}`. That is the exact text observed on the wire for `always-ask`.
- ACP always advertises permission support to the agent regardless of what the client sent: `let n={readTextFile:o?.fs?.readTextFile===!0,writeTextFile:o?.fs?.writeTextFile===!0,terminal:o?.terminal===!0,requestPermission:!0}`. `fs`/`terminal` are opt-in; `requestPermission` is hardcoded `true`.

### Verbatim excerpts (`run/flags/FLAGS.jsonl`)

Baseline, the one permission request (`reject_once` answered, so the shell verify failed):

```
{"t": 6838, "phase": "00-baseline", "dir": "recv", "msg": {"jsonrpc": "2.0", "id": 0, "method": "session/request_permission", "params": {"sessionId": "01a25642-0e29-72ae-bf0c-37b640eb1136", "toolCall": {"toolCallId": "chatcmpl-tool-8195985dad0611e1|fc_tmp_xplkvjxfyl", "title": "cat hello.txt", "kind": "execute", "status": "pending", "rawInput": {"command": "cat hello.txt"}, "content": [{"type": "content", "content": {"type": "text", "text": "$ cat hello.txt"}}], "locations": []}, "options": [{"optionId": "allow_once", "name": "Allow once", "kind": "allow_once"}, {"optionId": "allow_always", "name": "Always allow", "kind": "allow_always"}, {"optionId": "reject_once", "name": "Reject", "kind": "reject_once"}, {"optionId": "reject_always", "name": "Always re…
```

`--approval-mode=always-ask`, both denied inside omp, no permission request:

```
{"t": 118496, "phase": "C1-approval-always-ask", "dir": "recv", "msg": {"jsonrpc": "2.0", "method": "session/update", "params": {"sessionId": "01a25643-c884-77a4-8c01-2a0c783030ad", "update": {"sessionUpdate": "tool_call_update", "toolCallId": "call_938688fb55ad482aac2d6dfa|fc_tmp_zfanwb4f8o", "status": "failed", "rawOutput": {"content": [{"type": "text", "text": "Tool call denied by user: write"}], "details": {}}, "content": [{"type": "content", "content": {"type": "text", "text": "Tool call denied by user: write"}}]}}}}
{"t": 118497, "phase": "C1-approval-always-ask", "dir": "recv", "msg": {"jsonrpc": "2.0", "method": "session/update", "params": {"sessionId": "01a25643-c884-77a4-8c01-2a0c783030ad", "update": {"sessionUpdate": "tool_call_update", "toolCallId": "call_ad56a78b2e3343648880872d|fc_tmp_4pifr04r1s5", "status": "failed", "rawOutput": {"content": [{"type": "text", "text": "Tool call denied by user: write"}], "details": {}}, "content": [{"type": "content", "content": {"type": "text", "text": "Tool call denied by user: write"}}]}}}}
```

Same outcome from config alone (`<cwd>/.omp/settings.json` = `{"tools":{"approvalMode":"always-ask"}}`, no flags):

```
{"t": 6173, "phase": "F1-config-approvalMode-always-ask", "dir": "recv", "msg": {"jsonrpc": "2.0", "method": "session/update", "params": {"sessionId": "01a25655-23bd-77f2-8bc0-83a4cb0ffccb", "update": {"sessionUpdate": "tool_call_update", "toolCallId": "chatcmpl-tool-8cab8a1f8a908e2c|fc_tmp_d1o8f1nul9b", "status": "failed", "rawOutput": {"content": [{"type": "text", "text": "Tool call denied by user: write"}], "details": {}}, "content": [{"type": "content", "content": {"type": "text", "text": "Tool call denied by user: write"}}]}}}}
```

### Notes and limits

- `--no-tools` + MCP: proven by `duck=1` in every such variant, i.e. `mcp-calls.log` gained a line while `hello.txt` was absent. If a driver needs MCP off too, that has to come from not passing `mcpServers` in `session/new`.
- `--approval-mode=always-ask` in ACP mode is effectively *deny* for anything above tier `read`, and the client has no way to override it. A driver that wants "ask the human" must run in `--approval-mode=write` (or default) and answer `session/request_permission` itself; `always-ask` is not the way to get that.
- Variant `--tools=read` still let the model attempt a *read* of the MCP schema; the MCP execute went through anyway as `kind: "other"`.
- Flag names, exact help strings: `--no-tools` "Disable all built-in tools", `--tools=<value>` "Comma-separated list of tools to enable (default: all)", `--system-prompt=<value>` "System prompt (default: coding assistant prompt)", `--append-system-prompt=<value>` "Append text or file contents to the system prompt", `--approval-mode=<value>` "Override tools.approvalMode for this session (always-ask|write|yolo)", `--auto-approve` (alias `yolo`) "Auto-approve all tool calls (skip approval prompts)".
- No child left running: `probe-flags.ts` printed `"stray": ""` after the last run (`pgrep -fl "omp acp"` empty), and each variant's `childAliveAfterStop` is `false`.

## Table (follow-up)

| check | result |
|---|---|
| flags accepted in ACP mode, before and after the subcommand | works — all variants started; unknown flags silently ignored |
| `--no-tools` disables built-in tools | works — no file write, no shell, no permission request |
| `--tools=<list>` allowlist | works — `read,write` keeps write and drops bash; empty list behaves like `--no-tools` |
| `--tools` also disables MCP tools | does not work — `duck_ping` still executed in every restricted variant |
| `--approval-mode=yolo` / `--auto-approve` | works — everything runs, permission requests suppressed |
| `--approval-mode=write` | works — write allowed, bash still asks the client |
| `--approval-mode=always-ask` asks the client | does not work — denials happen inside omp (`Tool call denied by user: write`), zero `session/request_permission` |
| same via `<cwd>/.omp/settings.json` `tools.approvalMode` | works — reproduces both `always-ask` deny and `yolo` cases with no flags |
| `--system-prompt` overrides the persona in ACP | works — `SYSTEM_PROMPT_ACTIVE` |
| `--append-system-prompt` appends | works — `SYSTEM_PROMPT_ACTIVE` |
| settings key or env var for tools/system prompt | does not work — none exists; `tools.*` and all 168 `PI_*` vars scanned, CLI-only |
