/* Shared scenario data for the debug mockups. Grounded in the real turn model:
 * TURN_STEPS from core/ducks/clock.ts, live view from engine-pi/src/view.ts,
 * parked waits from core/engine/waits.ts, coalescing queue from core/ducks/queue.ts. */
window.STEPS = [
  ["event", "event"],
  ["routed", "routed"],
  ["submitted", "submitted"],
  ["firstToken", "first token"],
  ["firstCall", "first call"],
  ["partCommitted", "part committed"],
  ["posted", "posted"],
];

window.AGENTS = [
  {
    id: "exp", duck: "exp", initials: "ED", name: "Explainer Duck", room: "# one-pass",
    sub: "model in flight",
    tag: "stuck", pill: "is-warn", pillText: "stuck", tone: "warn",
    elapsed: 104, active: true,
    bannerTitle: "Waiting on the model",
    bannerLine: "No first token after {elapsed} — attempt 2 of 3.",
    facts: [
      ["model", "anthropic/claude-sonnet-4-5"],
      ["provider", "anthropic · direct"],
      ["submission ref", "wake_9f2c…#retry1"],
      ["conversation", "ex_2f8b7c"],
    ],
    phases: {
      event: { done: true, val: "0ms" }, routed: { done: true, val: "+8ms" },
      submitted: { done: true, val: "+14ms" }, firstToken: { current: true, val: "—" },
      firstCall: { val: "—" }, partCommitted: { val: "—" }, posted: { val: "—" },
    },
    waiting: [
      ["provider", "attempt 2 — request in flight, no response bytes yet"],
      ["retry loop", "waiting on this attempt · 2 of 3 attempts used"],
      ["timeout", "none — a stalled request is never aborted by the core"],
    ],
    round: {
      kind: "model",
      name: "anthropic/claude-sonnet-4-5",
      sub: "POST /v1/messages · attempt 2 of 3 · 1,284 prompt tokens sent",
      state: "waiting", dur: "{elapsed}",
    },
    calls: [],
    emptyCall: "No tool calls in this round — the model has not answered yet.",
    trace: [
      { t: "09:31:26.102", k: "core", text: "turn.start — message posted by yuri in #one-pass" },
      { t: "09:31:26.110", k: "core", text: "routed to Explainer Duck (room slots 2/4)" },
      { t: "09:31:26.116", k: "engine", text: "submit ref wake_9f2c · model anthropic/claude-sonnet-4-5" },
      { t: "09:31:26.348", k: "err", text: "attempt 1 → 429 rate_limit_error (232ms)" },
      { t: "09:31:26.862", k: "engine", text: "submit ref wake_9f2c#retry1 · retry attempt 2" },
      { t: "09:31:26.998", k: "provider", text: "POST /v1/messages · 1,284 prompt tokens sent" },
      { t: "09:31:27.004", k: "provider", text: "waiting for first byte · no response yet", last: true },
    ],
  },
  {
    id: "syn", duck: "syn", initials: "SH", name: "Syntax Helper Duck", room: "# one-pass",
    sub: "tool in flight",
    tag: "working", pill: "is-work", pillText: "in tool", tone: "work",
    elapsed: 12, active: true,
    bannerTitle: "Running a tool",
    bannerLine: "{elapsed} into the turn · grep_files has been running 9.8s.",
    facts: [
      ["model", "openai/gpt-5.2"],
      ["provider", "openai · direct"],
      ["submission ref", "wake_71ab"],
      ["conversation", "ex_71ab02"],
    ],
    phases: {
      event: { done: true, val: "0ms" }, routed: { done: true, val: "+10ms" },
      submitted: { done: true, val: "+21ms" }, firstToken: { done: true, val: "+590ms" },
      firstCall: { done: true, val: "+2.1s" }, partCommitted: { current: true, val: "—" },
      posted: { val: "—" },
    },
    waiting: [
      ["tool", "grep_files — running 9.8s · budget 120s"],
      ["round", "3 calls this round · turn 1 of 12"],
      ["input", "next wake is coalesced until this turn ends"],
    ],
    round: {
      kind: "tools",
      name: "tool round · 3 calls",
      sub: "list_dir done · read_file done · grep_files running 9.8s",
      state: "running", dur: "9.8s",
    },
    calls: [
      { name: "list_dir", args: '{ path: "src/vct" }', state: "done", dur: "14ms" },
      { name: "read_file", args: '{ path: "src/vct/pack.ts" }', state: "done", dur: "22ms" },
      { name: "grep_files", args: '{ pattern: "header", path: "src/vct" }', state: "running", dur: "9.8s" },
    ],
    trace: [
      { t: "09:33:00.014", k: "core", text: "turn.start — message posted by yuri in #one-pass" },
      { t: "09:33:00.024", k: "core", text: "routed to Syntax Helper Duck (room slots 2/4)" },
      { t: "09:33:00.035", k: "engine", text: "submit ref wake_71ab · model openai/gpt-5.2" },
      { t: "09:33:00.625", k: "provider", text: "200 OK · first token (590ms)" },
      { t: "09:33:02.110", k: "engine", text: "assistant entry · 3 calls — list_dir, read_file, grep_files" },
      { t: "09:33:02.124", k: "tool", text: "list_dir done in 14ms" },
      { t: "09:33:02.168", k: "tool", text: "read_file done in 22ms" },
      { t: "09:33:12.004", k: "tool", text: "grep_files running · 9.8s elapsed", last: true },
    ],
  },
  {
    id: "doc", duck: "doc", initials: "DD", name: "Docs Duck", room: "# files",
    sub: "paused on a tool",
    tag: "waiting", pill: "is-info", pillText: "waiting", tone: "info",
    elapsed: 192, countdown: 110, active: true,
    bannerTitle: "Waiting on a tool answer",
    bannerLine: "wait_for_save has been parked {elapsed} — deadline in {countdown}.",
    facts: [
      ["model", "google/gemini-2.5-flash"],
      ["provider", "google · direct"],
      ["submission ref", "wake_3d0e"],
      ["conversation", "ex_3d0e91"],
    ],
    phases: {
      event: { done: true, val: "0ms" }, routed: { done: true, val: "+9ms" },
      submitted: { done: true, val: "+18ms" }, firstToken: { done: true, val: "+1.2s" },
      firstCall: { done: true, val: "+2.1s" }, partCommitted: { current: true, val: "—" },
      posted: { val: "—" },
    },
    waiting: [
      ["parked call", "wait_for_save — key w_82f1 · callId c_4b90"],
      ["deadline", "09:35:00 — {countdown} left"],
      ["after crash", "report interrupted — never re-run"],
    ],
    round: {
      kind: "tools",
      name: "wait_for_save",
      sub: "parked — key w_82f1 · deadline 09:35:00",
      state: "waiting", dur: "{elapsed}",
    },
    calls: [
      { name: "wait_for_save", args: '{ key: "draft:ledger", until: "09:35:00" }', state: "waiting", dur: "3m 12s" },
    ],
    trace: [
      { t: "09:29:58.006", k: "core", text: "turn.start — message posted by yuri in #files" },
      { t: "09:29:58.015", k: "core", text: "routed to Docs Duck (room slots 1/4)" },
      { t: "09:29:58.024", k: "engine", text: "submit ref wake_3d0e · model google/gemini-2.5-flash" },
      { t: "09:29:59.212", k: "provider", text: "200 OK · first token (1.2s)" },
      { t: "09:30:00.108", k: "engine", text: "assistant entry · 1 call — wait_for_save" },
      { t: "09:30:01.004", k: "engine", text: "parked — key w_82f1, deadline 09:35:00" },
      { t: "09:30:01.010", k: "core", text: "wait held by core · waiting for answer", last: true },
    ],
  },
  {
    id: "dat", duck: "dat", initials: "DS", name: "Data Structure Duck", room: "# one-pass",
    sub: "waiting for a slot",
    tag: "queued", pill: "is-idle", pillText: "queued", tone: "idle",
    elapsed: 2, active: true,
    bannerTitle: "Queued behind a run",
    bannerLine: "Waiting for a room slot for {elapsed} — 2 of 4 slots in use.",
    facts: [
      ["model", "anthropic/claude-sonnet-4-5"],
      ["provider", "anthropic · direct"],
      ["submission ref", "— not submitted yet"],
      ["conversation", "ex_993c40"],
    ],
    phases: {
      event: { done: true, val: "0ms" }, routed: { done: true, val: "+6ms" },
      submitted: { current: true, val: "—" }, firstToken: { val: "—" },
      firstCall: { val: "—" }, partCommitted: { val: "—" }, posted: { val: "—" },
    },
    waiting: [
      ["room slot", "waiting for capacity — 2 of 4 slots in use"],
      ["running ahead", "Syntax Helper Duck · {elapsed}"],
      ["coalescing", "a newer wake replaces the queued input"],
    ],
    round: {
      kind: "queue",
      name: "not submitted yet",
      sub: "waiting for a room slot — the engine has not seen this turn",
      state: "queued", dur: "{elapsed}",
    },
    calls: [],
    emptyCall: "The turn has not reached the engine yet.",
    trace: [
      { t: "09:33:08.102", k: "core", text: "wake — message posted by yuri in #one-pass" },
      { t: "09:33:08.108", k: "core", text: "routed — waiting for a room slot" },
      { t: "09:33:08.110", k: "core", text: "slot queued · coalescing input", last: true },
    ],
  },
];

window.fmt = (s) => {
  s = Math.max(0, Math.round(s));
  if (s < 60) return s + "s";
  return Math.floor(s / 60) + "m " + String(s % 60).padStart(2, "0") + "s";
};

window.fill = (text, id) =>
  text.replace("{elapsed}", `<span class="mono" data-elapsed="${id}"></span>`)
      .replace("{countdown}", `<span class="mono" data-countdown="${id}"></span>`);

window.snapshotOf = (a) => ({
  agent: a.name,
  room: a.room,
  conversationId: a.facts[3][1],
  queue: { state: a.tag === "queued" ? "queued" : "running", roomSlots: { used: 2, limit: 4 } },
  clock: Object.fromEntries(
    window.STEPS.filter(([k]) => a.phases[k]?.val && a.phases[k].val !== "—")
      .map(([k]) => [k, a.phases[k].val]),
  ),
  live: {
    running: a.tag !== "queued",
    textLength: 0,
    calls: a.calls.map((c) => ({ name: c.name, state: c.state, elapsed: c.dur })),
    failure: null,
  },
  waits: a.calls.filter((c) => c.state === "waiting")
    .map((c) => ({ name: c.name, key: "w_82f1", deadline: "09:35:00" })),
  trace: a.trace.map((r) => ({ at: r.t, source: r.k, text: r.text })),
});

window.reportOf = (a) => {
  const f = window.fmt;
  const banner = a.bannerLine.replace(/\{[a-z]+\}/g, (m) =>
    m === "{elapsed}" ? f(a.elapsed) : f(a.countdown ?? 0));
  return [
    "duck debug report — " + new Date().toISOString(),
    `agent: ${a.name} (${a.room})`,
    `state: ${a.pillText} · ${f(a.elapsed)}`,
    `banner: ${a.bannerTitle} — ${banner}`,
    ...a.facts.map(([k, v]) => `${k}: ${v}`),
    "trace:",
    ...a.trace.map((r) => `  ${r.t} [${r.k}] ${r.text}`),
    "",
    JSON.stringify(window.snapshotOf(a), null, 2),
  ].join("\n");
};

window.paintElapsed = (root = document) => {
  for (const el of root.querySelectorAll("[data-elapsed]")) {
    const a = window.AGENTS.find((x) => x.id === el.dataset.elapsed);
    if (a) el.textContent = window.fmt(a.elapsed);
  }
  for (const el of root.querySelectorAll("[data-countdown]")) {
    const a = window.AGENTS.find((x) => x.id === el.dataset.countdown);
    if (a && a.countdown !== undefined) el.textContent = window.fmt(a.countdown);
  }
};

window.showToast = (text) => {
  const toast = document.getElementById("toast");
  toast.textContent = text;
  toast.classList.add("is-on");
  clearTimeout(window.showToast.t);
  window.showToast.t = setTimeout(() => toast.classList.remove("is-on"), 1600);
};

window.copyText = async (text, done) => {
  try { await navigator.clipboard.writeText(text); window.showToast(done); }
  catch {
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); window.showToast(done); }
    catch { window.showToast("copy failed"); }
    ta.remove();
  }
};
