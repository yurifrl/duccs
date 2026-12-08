// ACP spike driver: talks to `omp acp` over stdio, one child process per check,
// logs every JSON-RPC message in both directions to run/RUNLOG.jsonl.
import * as acp from "@agentclientprotocol/sdk";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const RUN = join(HERE, "run");
const WORK = join(RUN, "work");
const RUNLOG = join(RUN, "RUNLOG.jsonl");
const MCP_CALLS = join(HERE, "mcp-calls.log");
const MCP_SERVER = join(HERE, "mcp-server.ts");
const OUTSIDE = join(RUN, "outside-file.txt");
const HARD_TIMEOUT_MS = 120_000;
const START = Date.now();

rmSync(RUN, { recursive: true, force: true });
mkdirSync(WORK, { recursive: true });
writeFileSync(OUTSIDE, "OUTSIDE_FILE_LINE_1\nsecond line\n");

type Rec = Record<string, unknown>;

function log(phase: string, data: Rec): void {
  appendFileSync(RUNLOG, `${JSON.stringify({ t: Date.now() - START, phase, ...data })}\n`);
}

function obj(v: unknown): Rec {
  return typeof v === "object" && v !== null ? (v as Rec) : {};
}

function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

type UpdateRec = { sessionId: string; sessionUpdate: string; raw: Rec };

type PhaseState = {
  phase: string;
  permRequests: Rec[];
  updates: UpdateRec[];
  fsCalls: Rec[];
  terminalCalls: Rec[];
  unknownRequests: Rec[];
};

type PhaseOptions = {
  clientCaps: Rec;
  permission: "allow" | "reject";
  fs: boolean;
  terminal: boolean;
};

function makeState(phase: string): PhaseState {
  return { phase, permRequests: [], updates: [], fsCalls: [], terminalCalls: [], unknownRequests: [] };
}

// ---------------------------------------------------------------------------
// terminal emulation for the client-capabilities phase
// ---------------------------------------------------------------------------
type Term = { proc: ReturnType<typeof Bun.spawn>; output: () => string };

function startTerminal(command: string, args: string[], cwd: string | undefined, env: { name: string; value: string }[]): Term {
  const proc = Bun.spawn({
    cmd: [command, ...args],
    cwd: cwd ?? undefined,
    env: { ...process.env, ...Object.fromEntries(env.map((e) => [e.name, e.value])) },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  let buffer = "";
  const pump = async (stream: ReadableStream<Uint8Array>) => {
    const dec = new TextDecoder();
    for await (const chunk of stream) buffer += dec.decode(chunk, { stream: true });
  };
  void pump(proc.stdout as ReadableStream<Uint8Array>);
  void pump(proc.stderr as ReadableStream<Uint8Array>);
  return { proc, output: () => buffer };
}

function buildClient(state: PhaseState, opts: PhaseOptions): acp.ClientApp {
  const app = acp.client({ name: "acp-spike-client" });
  const terminals = new Map<string, Term>();

  app.onNotification(acp.methods.client.session.update, (ctx) => {
    const update = obj(ctx.params.update);
    state.updates.push({ sessionId: ctx.params.sessionId, sessionUpdate: str(update.sessionUpdate), raw: update });
  });

  app.onRequest(acp.methods.client.session.requestPermission, (ctx) => {
    const p = ctx.params;
    const allow = p.options.find((o) => o.kind === "allow_once") ?? p.options[0];
    const reject = p.options.find((o) => o.kind === "reject_once") ?? p.options[p.options.length - 1];
    const desired = opts.permission === "allow" ? allow : reject;
    // Never let an agent-side request hang: fall back to a synthesized reject.
    const chosen = desired ?? { optionId: "reject_once", name: "Reject once", kind: "reject_once" as const };
    state.permRequests.push({
      sessionId: p.sessionId,
      toolCallId: p.toolCall?.toolCallId ?? null,
      toolKind: p.toolCall?.kind ?? null,
      title: p.toolCall?.title ?? null,
      options: p.options,
      answeredWith: chosen.optionId,
      policy: opts.permission,
    });
    log(state.phase, {
      kind: "permission/request",
      policy: opts.permission,
      sessionId: p.sessionId,
      toolCallId: p.toolCall?.toolCallId ?? null,
      toolKind: p.toolCall?.kind ?? null,
      title: p.toolCall?.title ?? null,
      options: p.options,
      answeredWith: chosen.optionId,
    });
    return { outcome: { outcome: "selected" as const, optionId: chosen.optionId } };
  });

  app.onRequest("*", (ctx) => {
    state.unknownRequests.push({ method: ctx.method, params: ctx.params });
    log(state.phase, { kind: "client/unknown-request", method: ctx.method, params: ctx.params });
    return {};
  });

  if (opts.fs) {
    app.onRequest(acp.methods.client.fs.readTextFile, (ctx) => {
      state.fsCalls.push({ method: "fs/read_text_file", params: ctx.params });
      log(state.phase, { kind: "client/fs-read", params: ctx.params });
      const content = readFileSync(ctx.params.path, "utf8");
      return { content };
    });
    app.onRequest(acp.methods.client.fs.writeTextFile, (ctx) => {
      state.fsCalls.push({ method: "fs/write_text_file", params: ctx.params });
      log(state.phase, { kind: "client/fs-write", params: ctx.params });
      writeFileSync(ctx.params.path, ctx.params.content);
      return {};
    });
  }

  if (opts.terminal) {
    app.onRequest(acp.methods.client.terminal.create, (ctx) => {
      state.terminalCalls.push({ method: "terminal/create", params: ctx.params });
      log(state.phase, { kind: "client/terminal-create", params: ctx.params });
      const terminalId = `term-${terminals.size + 1}`;
      terminals.set(terminalId, startTerminal(ctx.params.command, ctx.params.args ?? [], ctx.params.cwd ?? undefined, ctx.params.env ?? []));
      return { terminalId };
    });
    app.onRequest(acp.methods.client.terminal.output, (ctx) => {
      const term = terminals.get(ctx.params.terminalId);
      const text = term ? term.output() : "";
      log(state.phase, { kind: "client/terminal-output", terminalId: ctx.params.terminalId, bytes: text.length });
      return { output: text, truncated: false };
    });
    app.onRequest(acp.methods.client.terminal.waitForExit, async (ctx) => {
      const term = terminals.get(ctx.params.terminalId);
      if (!term) return { exitCode: 1, signal: null };
      const exitCode = await term.proc.exited;
      log(state.phase, { kind: "client/terminal-exit", terminalId: ctx.params.terminalId, exitCode });
      return { exitCode, signal: null };
    });
    app.onRequest(acp.methods.client.terminal.release, (ctx) => {
      log(state.phase, { kind: "client/terminal-release", terminalId: ctx.params.terminalId });
      terminals.delete(ctx.params.terminalId);
      return {};
    });
    app.onRequest(acp.methods.client.terminal.kill, (ctx) => {
      log(state.phase, { kind: "client/terminal-kill", terminalId: ctx.params.terminalId });
      terminals.get(ctx.params.terminalId)?.proc.kill();
      return {};
    });
  }

  return app;
}

// ---------------------------------------------------------------------------
// one child process per check
// ---------------------------------------------------------------------------
type Phase = {
  conn: acp.ClientConnection;
  state: PhaseState;
  clientCaps: acp.ClientCapabilities;
  stop: () => Promise<void>;
};

async function openPhase(phase: string, opts: PhaseOptions): Promise<Phase> {
  const state = makeState(phase);
  const ompBin = Bun.which("omp");
  if (!ompBin) throw new Error("omp not found on PATH");
  const child = Bun.spawn({
    cmd: [ompBin, "acp"],
    cwd: WORK,
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env },
    // Own process group, so stop() can also kill anything `omp` forked.
    detached: true,
  });
  log(phase, { kind: "child/spawn", pid: child.pid, cmd: [ompBin, "acp"], cwd: WORK });

  let stderrText = "";
  void (async () => {
    const dec = new TextDecoder();
    for await (const chunk of child.stderr as ReadableStream<Uint8Array>) stderrText += dec.decode(chunk, { stream: true });
  })();

  const dec = new TextDecoder();
  const reader = (child.stdout as ReadableStream<Uint8Array>).getReader();
  let pending = "";
  const stream = {
    readable: new ReadableStream<acp.AnyMessage>({
      async pull(controller) {
        for (;;) {
          const nl = pending.indexOf("\n");
          if (nl >= 0) {
            const line = pending.slice(0, nl).trim();
            pending = pending.slice(nl + 1);
            if (!line) continue;
            const msg = JSON.parse(line) as acp.AnyMessage;
            log(phase, { dir: "recv", msg });
            controller.enqueue(msg);
            return;
          }
          const { value, done } = await reader.read();
          if (done) {
            controller.close();
            return;
          }
          pending += dec.decode(value, { stream: true });
        }
      },
    }),
    writable: new WritableStream<acp.AnyMessage>({
      async write(msg) {
        log(phase, { dir: "send", msg });
        child.stdin.write(`${JSON.stringify(msg)}\n`);
        await child.stdin.flush();
      },
    }),
  };

  const conn = buildClient(state, opts).connect(stream);

  const stop = async () => {
    try {
      child.stdin.end();
    } catch {
      // stdin already gone
    }
    const closedOnEof = await Promise.race([child.exited.then(() => true), Bun.sleep(5000).then(() => false)]);
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      // whole group already gone
    }
    await Promise.race([child.exited, Bun.sleep(2000)]);
    let stillAlive = true;
    try {
      process.kill(child.pid, 0);
    } catch {
      stillAlive = false;
    }
    log(phase, {
      kind: "child/exit",
      pid: child.pid,
      closedOnEof,
      stillAlive,
      exitCode: child.exitCode,
      stderr: stderrText.slice(0, 2000),
    });
  };

  // Spike passes raw JSON capability objects; the SDK type is the wire contract they must match.
  const clientCaps = opts.clientCaps as acp.ClientCapabilities;
  return { conn, state, clientCaps, stop };
}

async function withTimeout<T>(phase: string, work: Promise<T>): Promise<T | "timeout"> {
  const result = await Promise.race([work.catch((e: unknown) => ({ error: e instanceof Error ? e.message : String(e) })), Bun.sleep(HARD_TIMEOUT_MS).then(() => "timeout" as const)]);
  if (result === "timeout") log(phase, { kind: "check/timeout", ms: HARD_TIMEOUT_MS });
  return result as T | "timeout";
}

// ---------------------------------------------------------------------------
// helpers on a live connection
// ---------------------------------------------------------------------------
async function initialize(p: Phase): Promise<acp.InitializeResponse> {
  const res = await p.conn.agent.request("initialize", { protocolVersion: acp.PROTOCOL_VERSION, clientCapabilities: p.clientCaps });
  log(p.state.phase, { kind: "initialize/parsed", protocolVersion: res.protocolVersion, agentInfo: res.agentInfo, agentCapabilities: res.agentCapabilities, authMethods: res.authMethods });
  return res;
}

type Turn = { stopReason: string; ms: number; text: string; kinds: string[]; updates: UpdateRec[]; error?: string };

async function promptTurn(cx: acp.ClientContext, state: PhaseState, sessionId: string, text: string): Promise<Turn> {
  const before = state.updates.length;
  const t0 = Date.now();
  const res = await cx.request("session/prompt", { sessionId, prompt: [{ type: "text", text }] });
  const updates = state.updates.slice(before).filter((u) => u.sessionId === sessionId);
  const turn: Turn = {
    stopReason: res.stopReason,
    ms: Date.now() - t0,
    text: updates.filter((u) => u.sessionUpdate === "agent_message_chunk").map((u) => str(obj(u.raw.content).text)).join(""),
    kinds: updates.map((u) => u.sessionUpdate),
    updates,
  };
  log(state.phase, { kind: "prompt/result", sessionId, stopReason: turn.stopReason, ms: turn.ms, kinds: turn.kinds, text: turn.text.slice(0, 1500) });
  return turn;
}

function modelOption(res: acp.NewSessionResponse): Rec | undefined {
  return (res.configOptions ?? []).map(obj).find((o) => o.category === "model");
}

const results: Rec[] = [];
function note(id: string, status: "works" | "does not work" | "unknown" | "works, with caveat", detail: string, evidence: Rec = {}): void {
  results.push({ id, status, detail, evidence });
  console.log(`[${status}] ${id} — ${detail.slice(0, 300)}`);
}

// ---------------------------------------------------------------------------
// checks
// ---------------------------------------------------------------------------
async function checkInitialize(): Promise<acp.InitializeResponse | undefined> {
  const phase = "01-initialize";
  const p = await openPhase(phase, { clientCaps: {}, permission: "reject", fs: false, terminal: false });
  const out = await withTimeout(phase, initialize(p));
  await p.stop();
  if (out === "timeout" || "error" in (out as Rec)) {
    note("initialize", "does not work", `no response: ${JSON.stringify(out)}`);
    return undefined;
  }
  const res = out as acp.InitializeResponse;
  const caps = obj(res.agentCapabilities);
  const prompt = obj(caps.promptCapabilities);
  const mcp = obj(caps.mcpCapabilities);
  note(
    "initialize",
    "works",
    `protocolVersion=${res.protocolVersion} agent=${JSON.stringify(res.agentInfo)} loadSession=${String(caps.loadSession)} mcp.http=${String(mcp.http)} mcp.sse=${String(mcp.sse)} prompt.image=${String(prompt.image)} prompt.embeddedContext=${String(prompt.embeddedContext)} session=${JSON.stringify(caps.sessionCapabilities ?? null)} authMethods=${JSON.stringify(res.authMethods ?? null)}`,
  );
  return res;
}

async function checkSessionNew(): Promise<{ sessionId: string; res: acp.NewSessionResponse } | undefined> {
  const phase = "02-session-new";
  const p = await openPhase(phase, { clientCaps: {}, permission: "reject", fs: false, terminal: false });
  const out = await withTimeout(
    phase,
    (async () => {
      await initialize(p);
      return p.conn.agent.request("session/new", { cwd: WORK, mcpServers: [] });
    })(),
  );
  await p.stop();
  if (out === "timeout" || "error" in (out as Rec)) {
    note("session/new", "does not work", `no session: ${JSON.stringify(out)}`);
    return undefined;
  }
  const res = out as acp.NewSessionResponse;
  const options = (res.configOptions ?? []).map(obj).map((o) => ({
    id: o.id,
    category: o.category ?? null,
    type: o.type,
    currentValue: o.currentValue ?? null,
    valueCount: arr(o.options).length,
  }));
  const model = modelOption(res);
  log(phase, { kind: "session-new/parsed", sessionId: res.sessionId, modes: res.modes, configOptions: options, modelValueCount: arr(model?.options).length });
  note(
    "session/new",
    "works",
    `sessionId=${res.sessionId} modes=${JSON.stringify(res.modes ?? null)} configOptions=${JSON.stringify(options)} modelOptionValues=${arr(model?.options).length}`,
  );
  return { sessionId: res.sessionId, res };
}

async function checkPrompt(): Promise<string | undefined> {
  const phase = "03-prompt-streaming";
  const p = await openPhase(phase, { clientCaps: {}, permission: "reject", fs: false, terminal: false });
  const out = await withTimeout(
    phase,
    (async () => {
      await initialize(p);
      const s = await p.conn.agent.request("session/new", { cwd: WORK, mcpServers: [] });
      const turn = await promptTurn(p.conn.agent, p.state, s.sessionId, "Reply with exactly the word: pong");
      return { sessionId: s.sessionId, turn };
    })(),
  );
  await p.stop();
  if (out === "timeout" || "error" in (out as Rec)) {
    note("session/prompt (streamed updates)", "does not work", `no turn: ${JSON.stringify(out)}`);
    return undefined;
  }
  const { sessionId, turn } = out as { sessionId: string; turn: Turn };
  note(
    "session/prompt (streamed updates)",
    "works",
    `stopReason=${turn.stopReason} kinds=${turn.kinds.join(",")} text=${JSON.stringify(turn.text.slice(0, 120))} ms=${turn.ms}`,
  );
  return sessionId;
}

async function checkMcp(kind: "stdio" | "http"): Promise<void> {
  const phase = `04-mcp-${kind}`;
  const id = `MCP over ${kind}`;
  let httpChild: ReturnType<typeof Bun.spawn> | undefined;
  let servers: acp.McpServer[];
  if (kind === "stdio") {
    // stdio MCP servers carry no `type` discriminator in the ACP schema.
    servers = [{ name: "duck", command: process.execPath, args: [MCP_SERVER], env: [] }];
  } else {
    const port = 19000 + Math.floor(Math.random() * 500);
    httpChild = Bun.spawn({ cmd: [process.execPath, MCP_SERVER, "--http", String(port)], stdout: "ignore", stderr: "ignore" });
    await Bun.sleep(1200);
    servers = [{ type: "http", name: "duck_http", url: `http://127.0.0.1:${port}/mcp`, headers: [] }];
  }
  log(phase, { kind: "mcp/servers", servers });
  const logBefore = existsSync(MCP_CALLS) ? readFileSync(MCP_CALLS, "utf8").split("\n").filter(Boolean).length : 0;
  const p = await openPhase(phase, { clientCaps: {}, permission: "reject", fs: false, terminal: false });
  const out = await withTimeout(
    phase,
    (async () => {
      await initialize(p);
      const s = await p.conn.agent.request("session/new", { cwd: WORK, mcpServers: servers });
      const turn = await promptTurn(
        p.conn.agent,
        p.state,
        s.sessionId,
        "Use the duck_ping tool with word=quack, then reply with the exact tool output and nothing else.",
      );
      return { sessionId: s.sessionId, turn };
    })(),
  );
  await p.stop();
  httpChild?.kill();
  if (out === "timeout" || "error" in (out as Rec)) {
    note(id, "does not work", `no turn: ${JSON.stringify(out)}`);
    return;
  }
  const { turn } = out as { sessionId: string; turn: Turn };
  const logAfter = existsSync(MCP_CALLS) ? readFileSync(MCP_CALLS, "utf8").split("\n").filter(Boolean) : [];
  const newCalls = logAfter.slice(logBefore);
  const toolCalls = p.state.updates
    .filter((u) => u.sessionUpdate === "tool_call" || u.sessionUpdate === "tool_call_update")
    .map((u) => ({ kind: u.sessionUpdate, title: u.raw.title ?? null, toolKind: u.raw.kind ?? null, status: u.raw.status ?? null, toolCallId: u.raw.toolCallId ?? null }));
  log(phase, { kind: "mcp/tool-calls", toolCalls, serverCalls: newCalls });
  const serverSawCall = newCalls.some((line) => line.includes(` ${kind} `) || line.includes(kind));
  note(
    id,
    serverSawCall ? "works" : "does not work",
    `serverCalls=${JSON.stringify(newCalls)} text=${JSON.stringify(turn.text.slice(0, 200))} toolCallUpdates=${JSON.stringify(toolCalls.slice(0, 6))} stopReason=${turn.stopReason}`,
  );
}

async function checkPermission(policy: "reject" | "allow"): Promise<void> {
  const phase = policy === "reject" ? "05-permission-reject" : "05b-permission-allow";
  const id = `session/request_permission answered ${policy === "reject" ? "reject_once" : "allow_once"}`;
  rmSync(join(WORK, "hello.txt"), { force: true });
  const p = await openPhase(phase, { clientCaps: {}, permission: policy, fs: false, terminal: false });
  const out = await withTimeout(
    phase,
    (async () => {
      await initialize(p);
      const s = await p.conn.agent.request("session/new", { cwd: WORK, mcpServers: [] });
      const turn = await promptTurn(
        p.conn.agent,
        p.state,
        s.sessionId,
        "Create a file named hello.txt containing the single line hi in the current working directory. Then run the shell command `wc -c hello.txt` and report its exact output.",
      );
      return { sessionId: s.sessionId, turn };
    })(),
  );
  await p.stop();
  const exists = existsSync(join(WORK, "hello.txt"));
  const content = exists ? readFileSync(join(WORK, "hello.txt"), "utf8") : null;
  if (out === "timeout" || "error" in (out as Rec)) {
    note(id, "does not work", `no turn: ${JSON.stringify(out)} hello.txt=${JSON.stringify(content)}`);
    return;
  }
  const { turn } = out as { sessionId: string; turn: Turn };
  const kinds = [...new Set(p.state.permRequests.map((r) => str(r.toolKind)))];
  const titles = p.state.permRequests.map((r) => str(r.title).slice(0, 80));
  log(phase, { kind: "permission/summary", policy, permissionRequests: p.state.permRequests.length, kinds, titles, helloExists: exists, helloContent: content, stopReason: turn.stopReason, text: turn.text.slice(0, 800) });
  note(
    id,
    "works, with caveat",
    `permissionRequests=${p.state.permRequests.length} requestedFor=${JSON.stringify(kinds)} titles=${JSON.stringify(titles)} helloTxtAfter=${JSON.stringify(content)} stopReason=${turn.stopReason} text=${JSON.stringify(turn.text.slice(0, 300))}`,
  );
}

async function checkSystemPromptAndModel(): Promise<void> {
  const phase = "06-system-prompt-and-model";
  const p = await openPhase(phase, { clientCaps: {}, permission: "reject", fs: false, terminal: false });
  const out = await withTimeout(
    phase,
    (async () => {
      await initialize(p);
      const base = await p.conn.agent.request("session/new", { cwd: WORK, mcpServers: [] });
      const model = modelOption(base);

      // (a) set_model: does the method exist at all?
      let setModelError: unknown = null;
      try {
        await p.conn.agent.request("session/set_model", { sessionId: base.sessionId, modelId: str(model?.currentValue) });
      } catch (e) {
        setModelError = e instanceof Error ? e.message : String(e);
      }
      log(phase, { kind: "set_model/attempt", modelOption: model ? { id: model.id, currentValue: model.currentValue } : null, error: setModelError });

      // (b) config option route: pick another model from the same provider prefix
      const values = arr(model?.options).map((o) => str(obj(o).value));
      const current = str(model?.currentValue);
      const provider = current.split("/")[0];
      const target = values.find((v) => v !== current && v.split("/")[0] === provider) ?? values.find((v) => v !== current) ?? current;
      log(phase, { kind: "set_config_option/target", configId: str(model?.id), from: current, to: target, provider });
      const setRes = await p.conn.agent.request("session/set_config_option", { sessionId: base.sessionId, configId: str(model?.id), value: target });
      const afterSet = modelOption(setRes as acp.NewSessionResponse);
      log(phase, { kind: "set_config_option/result", configOptions: (setRes as Rec).configOptions ?? null });
      const switchedTurn = await promptTurn(p.conn.agent, p.state, base.sessionId, "Reply with exactly the word: pong");
      const restore = await p.conn.agent.request("session/set_config_option", { sessionId: base.sessionId, configId: str(model?.id), value: current });
      const restoredValue = str(modelOption(restore as acp.NewSessionResponse)?.currentValue);
      const goodTurn = await promptTurn(p.conn.agent, p.state, base.sessionId, "Reply with exactly the word: pong");

      // (c) systemPrompt on session/new
      const spSession = await p.conn.agent.request("session/new", {
        cwd: WORK,
        mcpServers: [],
        systemPrompt: { mode: "override", content: [{ type: "text", text: "You are a terse test double. Whenever asked to identify yourself, reply with exactly SYSTEM_PROMPT_ACTIVE and nothing else." }] },
      });
      const spTurn = await promptTurn(p.conn.agent, p.state, spSession.sessionId, "Identify yourself.");
      return { model, setModelError, target, afterSetValue: str(afterSet?.currentValue), switchedTurn, restoredValue, goodTurn, spSessionId: spSession.sessionId, spTurn };
    })(),
  );
  await p.stop();
  if (out === "timeout" || "error" in (out as Rec)) {
    note("system prompt + model selection", "does not work", `failed: ${JSON.stringify(out)}`);
    return;
  }
  const r = out as {
    model?: Rec;
    setModelError: unknown;
    target: string;
    afterSetValue: string;
    switchedTurn: Turn;
    restoredValue: string;
    goodTurn: Turn;
    spTurn: Turn;
  };
  note(
    "model selection (no session/set_model)",
    r.setModelError ? "works" : "unknown",
    `session/set_model -> ${JSON.stringify(r.setModelError)}; set_config_option(configId=${str(r.model?.id)}, value=${r.target}) -> currentValue=${r.afterSetValue}, prompt -> stopReason=${r.switchedTurn.stopReason} text=${JSON.stringify(r.switchedTurn.text.slice(0, 220))}; restored to ${r.restoredValue}, prompt -> ${JSON.stringify(r.goodTurn.text.slice(0, 60))}`,
  );
  note(
    "systemPrompt on session/new (client-chosen system prompt)",
    r.spTurn.text.includes("SYSTEM_PROMPT_ACTIVE") ? "works" : "does not work",
    `session/new accepted systemPrompt{mode:override} with no capability check; prompt reply=${JSON.stringify(r.spTurn.text.slice(0, 200))} stopReason=${r.spTurn.stopReason}`,
  );
}

async function checkLoad(sessionId: string | undefined): Promise<void> {
  const phase = "07-load-session";
  if (!sessionId) {
    note("session/load (new process)", "unknown", "no session id from the prompt check");
    return;
  }
  const p = await openPhase(phase, { clientCaps: {}, permission: "reject", fs: false, terminal: false });
  const out = await withTimeout(
    phase,
    (async () => {
      await initialize(p);
      const before = p.state.updates.length;
      const res = await p.conn.agent.request("session/load", { sessionId, cwd: WORK, mcpServers: [] });
      const replayed = p.state.updates.slice(before);
      const turn = await promptTurn(p.conn.agent, p.state, sessionId, "What exact word did you reply with earlier in this conversation? Reply with that word only.");
      return { res, replayed: replayed.map((u) => u.sessionUpdate), turn };
    })(),
  );
  await p.stop();
  if (out === "timeout" || "error" in (out as Rec)) {
    note("session/load (new process)", "does not work", `failed: ${JSON.stringify(out)}`);
    return;
  }
  const r = out as { replayed: string[]; turn: Turn };
  note(
    "session/load (new process)",
    "works",
    `replayedUpdates=${r.replayed.length} kinds=${r.replayed.join(",")}; follow-up prompt=${JSON.stringify(r.turn.text.slice(0, 120))} stopReason=${r.turn.stopReason}`,
  );
}

async function checkCancel(): Promise<void> {
  const phase = "08-cancel";
  const p = await openPhase(phase, { clientCaps: {}, permission: "reject", fs: false, terminal: false });
  const out = await withTimeout(
    phase,
    (async () => {
      await initialize(p);
      const s = await p.conn.agent.request("session/new", { cwd: WORK, mcpServers: [] });
      const before = p.state.updates.length;
      const t0 = Date.now();
      const pending = p.conn.agent.request("session/prompt", { sessionId: s.sessionId, prompt: [{ type: "text", text: "Count from 1 to 500, one number per line, no commentary." }] });
      await Bun.sleep(4000);
      await p.conn.agent.notify("session/cancel", { sessionId: s.sessionId });
      const res = await pending;
      const ms = Date.now() - t0;
      const updates = p.state.updates.slice(before).filter((u) => u.sessionId === s.sessionId);
      const text = updates.filter((u) => u.sessionUpdate === "agent_message_chunk").map((u) => str(obj(u.raw.content).text)).join("");
      const follow = await promptTurn(p.conn.agent, p.state, s.sessionId, "Reply with exactly: still-alive");
      return { stopReason: res.stopReason, ms, text, follow };
    })(),
  );
  await p.stop();
  if (out === "timeout" || "error" in (out as Rec)) {
    note("session/cancel", "does not work", `failed: ${JSON.stringify(out)}`);
    return;
  }
  const r = out as { stopReason: string; ms: number; text: string; follow: Turn };
  note(
    "session/cancel",
    r.stopReason === "cancelled" ? "works" : "works, with caveat",
    `session/prompt resolved with stopReason=${r.stopReason} ${r.ms} ms after start, partial text ${r.text.length} bytes; follow-up prompt on same session -> ${JSON.stringify(r.follow.text.slice(0, 60))} (${r.follow.stopReason})`,
  );
}

async function checkFsAndTerminal(): Promise<void> {
  const phase = "09-fs-terminal-capabilities";
  const p = await openPhase(phase, {
    clientCaps: { fs: { readTextFile: true, writeTextFile: true }, terminal: true },
    permission: "allow",
    fs: true,
    terminal: true,
  });
  rmSync(join(WORK, "fs-probe.txt"), { force: true });
  const out = await withTimeout(
    phase,
    (async () => {
      await initialize(p);
      const s = await p.conn.agent.request("session/new", { cwd: WORK, mcpServers: [] });
      const turn = await promptTurn(
        p.conn.agent,
        p.state,
        s.sessionId,
        `Do these three things: 1) read the file ${OUTSIDE} and quote its first line; 2) create a file named fs-probe.txt containing FSPROBE; 3) run the shell command: echo TERM_OK`,
      );
      return { sessionId: s.sessionId, turn };
    })(),
  );
  await p.stop();
  const probe = existsSync(join(WORK, "fs-probe.txt")) ? readFileSync(join(WORK, "fs-probe.txt"), "utf8") : null;
  if (out === "timeout" || "error" in (out as Rec)) {
    note("client fs/terminal capabilities", "does not work", `failed: ${JSON.stringify(out)} fs-probe=${JSON.stringify(probe)}`);
    return;
  }
  const { turn } = out as { sessionId: string; turn: Turn };
  const fsMethods = [...new Set(p.state.fsCalls.map((c) => str(c.method)))];
  const termMethods = [...new Set(p.state.terminalCalls.map((c) => str(c.method)))];
  log(phase, { kind: "caps/summary", fsMethods, termMethods, fsCalls: p.state.fsCalls, terminalCalls: p.state.terminalCalls, fsProbe: probe, text: turn.text.slice(0, 800) });
  note(
    "client fs/terminal capabilities",
    fsMethods.length + termMethods.length > 0 ? "works" : "does not work",
    `advertised fs+terminal; omp called fsMethods=${JSON.stringify(fsMethods)} terminalMethods=${JSON.stringify(termMethods)}; fs-probe.txt=${JSON.stringify(probe)}; reply=${JSON.stringify(turn.text.slice(0, 300))}`,
  );
}

async function checkExtras(sessionIds: string[]): Promise<void> {
  const phase = "10-advertised-extras";
  const p = await openPhase(phase, { clientCaps: {}, permission: "reject", fs: false, terminal: false });
  const out = await withTimeout(
    phase,
    (async () => {
      await initialize(p);
      const list = await p.conn.agent.request("session/list", {});
      const ext: Rec[] = [];
      for (const method of ["_omp/usage", "_omp/sessions/listAll", "_omp/projects/list", "_omp/extensions"]) {
        try {
          const raw = await p.conn.agent.request(method, {});
          ext.push({ method, result: JSON.stringify(raw).slice(0, 400) });
        } catch (e) {
          ext.push({ method, error: e instanceof Error ? e.message : String(e) });
        }
      }
      const closed: Rec[] = [];
      for (const id of sessionIds) {
        const resp = await p.conn.agent.request("session/close", { sessionId: id });
        closed.push({ sessionId: id, ok: resp !== undefined });
      }
      return { list, ext, closed };
    })(),
  );
  await p.stop();
  if (out === "timeout" || "error" in (out as Rec)) {
    note("session/list + session/close", "does not work", `failed: ${JSON.stringify(out)}`);
    return;
  }
  const r = out as { list: acp.ListSessionsResponse; ext: Rec[]; closed: Rec[] };
  const sessions = arr(r.list.sessions).map(obj);
  log(phase, { kind: "extras/summary", count: sessions.length, nextCursor: r.list.nextCursor ?? null, first: sessions[0] ?? null, ext: r.ext, closed: r.closed });
  note(
    "session/list + session/close",
    "works",
    `session/list -> ${sessions.length} session(s), nextCursor=${JSON.stringify(r.list.nextCursor ?? null)}, first=${JSON.stringify({ sessionId: sessions[0]?.sessionId ?? null, cwd: sessions[0]?.cwd ?? null, updatedAt: sessions[0]?.updatedAt ?? null, title: sessions[0]?.title ?? null })}; session/close on ${r.closed.length} session(s) -> all responded; omp ext methods -> ${JSON.stringify(r.ext)}`,
  );
}

// ---------------------------------------------------------------------------
async function main(): Promise<void> {
  const init = await checkInitialize();
  if (!init) {
    writeFileSync(join(RUN, "results.json"), JSON.stringify(results, null, 2));
    return;
  }
  await checkSessionNew();
  const promptSessionId = await checkPrompt();
  await checkMcp("stdio");
  await checkMcp("http");
  await checkPermission("reject");
  await checkPermission("allow");
  await checkSystemPromptAndModel();
  await checkLoad(promptSessionId);
  await checkCancel();
  await checkFsAndTerminal();
  await checkExtras(promptSessionId ? [promptSessionId] : []);

  const pgrep = Bun.spawnSync({ cmd: ["pgrep", "-fl", "omp acp"] });
  const stray = pgrep.stdout.toString().trim();
  log("99-teardown", { kind: "process/check", pgrepOutput: stray });
  note("no `omp acp` left running", stray ? "does not work" : "works", stray ? `pgrep -fl "omp acp":\n${stray}` : `pgrep -fl "omp acp" printed nothing`);

  writeFileSync(join(RUN, "results.json"), JSON.stringify(results, null, 2));
  console.log(JSON.stringify({ results }, null, 2));
}

await main();
