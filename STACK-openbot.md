# OpenBot 0.84.0 — static teardown

Target: `/Applications/OpenBot.app` (649 MB, arm64, `nightly-labs/openbot`).
Method: bundle/plist inspection, `otool`/`file`/`strings`, Electron ASAR header parse, targeted
reads of the extracted main/preload/renderer bundles. No decompilation, no runtime attach.

## Verdict

Electron 45 + SolidJS, but not a chat wrapper: a multi-agent desktop workspace that ships native
sidecars (PTY, computer-use driver, ONNX speech) and drives **external CLI agents over three
different protocols**, plus its own browser automation surface.

## Fingerprint

| Item | Value | Evidence |
|---|---|---|
| Version | 0.84.0 | `Info.plist` `CFBundleShortVersionString` |
| Shell | Electron **45.3.4** | `Electron Framework.framework` `CFBundleVersion` |
| Node in runtime | 24.22.3 | strings in Electron Framework |
| Packaging | 172 MB `app.asar`, 8,029 entries, 194 MB payload | ASAR header parse |
| Native deps | `app.asar.unpacked` (`@lydell/node-pty`, `koffi`, `effect`, `@koromix/*`) | dir listing |
| Update path | Squirrel + Mantle, `app-update.yml` → GitHub `nightly-labs/openbot` | Resources + Frameworks |
| Signing | hardened runtime, JIT entitlements, `embedded.provisionprofile` | `codesign -d --entitlements` |
| Locales | 55 `.lproj` | Resources |

## Stack

| Layer | Tech | Evidence |
|---|---|---|
| Renderer UI | **SolidJS 2.0.3**, Vite/**Rolldown** bundles, hand-written CSS (5 sheets, `--openbot-chart-*` vars) | deps list, `assets/rolldown-runtime-*.js`, `assets/*.css` |
| App logic | TypeScript, **Effect** (`import … from "effect"`, `gen`/service composition), zod, yaml, smol-toml | extracted `out/main/index.js` |
| Sources | **2,112 distinct modules** named in bundle comments; `src/main` 408, `src/team-protocol` 345, `src/backend` 183, `src/main/team-api` 154, `src/backend/agent` 134, `src/main/ipc` 85, `src/backend/migrations` 66 | comment scan |
| Local DB | `node:sqlite` **`DatabaseSync`** inside a `utilityProcess` (`agent-database-host.js`); 66 code migrations | import line + file |
| Terminals | `@lydell/node-pty` 1.1.0 + xterm.js | deps, `src/main/agent-terminals.ts` |
| Agents | Codex, Claude Code, opencode, Grok, Cursor, Gemini, Pi (UI strings) | deps + `src/backend/{codex,claude,grok,opencode}/`, renderer labels |
| MCP | `@modelcontextprotocol/sdk` 1.32.1 **and** `@modelcontextprotocol/client` 2.4.0, app-level MCP proxy | deps, `src/backend/mcp-proxy.ts`, `github-mcp-proxy.ts` |
| Browser | own web surfaces (`browser-pip`, `BrowserDock`) driving Electron Chromium over **CDP** (`debugger.attach`, `sendCommand`, `Target.attachTo`); no Playwright/Puppeteer | module names + string counts |
| Computer use | bundled **`cua-driver`** (trycua, MIT, 52 MB universal, `com.trycua.driver`) — screen capture + input, driven by `src/main/cua-driver-*` | binary `strings`, entitlements |
| Voice | **sherpa-onnx** + onnxruntime + `silero_vad_v5.onnx`; ASR models fetched from HuggingFace at runtime (Parakeet TDT 0.6B, Qwen3-ASR 0.6B, Whisper turbo) + a cloud voice path | `Resources/voice/runtime`, model URL constants |
| Integrations | 1Password SDK 0.5.0 (+ CLI installer), GitHub connector, IMAP/nodemailer, Slack callback server, Telegram, CRM, NEAR intents wallet, `@muse-code/sdk` | deps + module names |
| Team | WebRTC bridge (`src/main/team-*`, 446 `WebRTC` hits), remote-control/remote-desktop modules (screen gateway, remote-desktop manager, Sunshine/Moonlight runtime) | module names |
| Telemetry | OpenPanel (`@openpanel/web`) + Sentry, separate usage-report worker | import + `src/main/usage-report*` |
| Agent CLI | `Resources/cli/openbot-cli.mjs` — list/run/status against the local API, exit codes 0–5 | file head |

## How agents are actually driven (three protocols)

1. **Codex** — child process `codex app-server --listen stdio://`, JSON-RPC methods
   `thread/start`, `thread/resume`, `thread/fork`, stream events `agentMessage`, `reasoning`,
   `plan`. Source file comment: `src/backend/app-server-client.ts`.
2. **Claude** — in-process `@anthropic-ai/claude-agent-sdk` 0.3.309 (`createSdkMcpServer`, `query`,
   `tool`), with version-pinned per-platform SDK artifacts downloaded on demand.
3. **opencode / others** — **ACP (Agent Client Protocol)** client: `@agentclientprotocol/sdk` 1.9.0,
   `acpRegistry`, `ACP_FLAVOR`, per-flavor adapters (`acp-flavor-opencode`, `acp-flavor-antigravity`).

So OpenBot does not implement an agent loop of its own for these: it is a supervisor/UI layer over
other people's agent runtimes, with its own DB, memory, skills, routines and sandbox around them.

## Sandbox & permissions

`src/main/{macos-sandbox,sandbox-install,sandbox-service}.ts` — installed helper sandbox for agent
processes. App entitlements include camera, mic, address book, calendars, location, photos,
Apple Events; `ATS` exception for `localhost` only. Not App Store-sandboxed (Squirrel + GitHub
updater + provisioning profile).

## Limits

Evidence is static and mostly name/string level. Compressed/minified logic was read only where
readable (agent protocol, DB host, voice config). Nothing was executed; no network calls were
triggered by the app. `cua-driver` was identified by its embedded identifiers, not disassembled.
