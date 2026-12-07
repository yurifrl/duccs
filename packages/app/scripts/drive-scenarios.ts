// Drives the REAL running core (real model) through the page, website and orchestrator scenarios.
// Usage: bun packages/app/scripts/drive-scenarios.ts "<app url>" <html|website|orchestrator> [site url]
const url = new URL(process.argv[2]!); const which = process.argv[3] ?? "html"; const site = process.argv[4]
const token = url.searchParams.get("token")!
const ws = new WebSocket(`ws://${url.host}/ws`); const frames: any[] = []; let n = 0
ws.onmessage = (e) => frames.push(JSON.parse(String(e.data))); await new Promise((r) => (ws.onopen = r))
const until = async (f: () => any, what: string, ms = 90000) => { const t = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t > ms) throw new Error("timeout: " + what); await Bun.sleep(100) } }
const req = async (type: string, payload: unknown) => { const id = "r" + ++n; ws.send(JSON.stringify({ v: 1, type, payload, id })); return until(() => frames.find((f) => f.type === "reply" && f.id === id), type) }
const docs = (kind: string) => { const m = new Map<string, any>(); for (const f of frames) for (const c of f.payload?.changes ?? f.payload?.documents ?? []) if (c.kind === kind) m.set(c.id, c); return [...m.values()] }
let roomId = ""
const msgs = () => docs("room-log-segment").filter((d) => d.body?.roomId === roomId).sort((a, b) => a.body.index - b.body.index).flatMap((d) => d.body.messages ?? [])
const duck = (id: string, name: string, description: string, instructions: string, capabilities: any[]) => ({ id, name, title: name, description, color: "#3b6ea5", origin: "custom", driver: "model", instructions, blind: false, skills: [], capabilities, caresAbout: [], routines: [], tabs: { types: [], max: 1 },
  limits: { maxTurns: 10, duckCallDepth: 2, turnTimeoutMs: 90000, budgetUsd: 1, compaction: { reserveTokens: 0, keepRecentTokens: 0 } } })
const save = async (spec: any) => { const r = await req("duck.save", { duckId: spec.id, spec }); if (!r.ok) throw new Error("duck.save: " + JSON.stringify(r.error)) }
const dump = () => { console.log("messages:"); for (const m of msgs().slice(-6)) console.log("  ", m.author, JSON.stringify(m.parts).slice(0, 500)) }
ws.send(JSON.stringify({ v: 1, type: "auth", payload: { token } })); await until(() => frames.find((f) => f.type === "snapshot"), "snapshot")
const surfaceOf = (owner: string, min: number) => docs("surface").find((d) => d.body?.roomId === roomId && d.body?.ownerDuckId === owner && (d.body?.version ?? 0) >= min && !String(d.id).endsWith("@draft"))
try {
  if (which === "html") {
    await save(duck("pager", "Page Duck", "Writes a small self-contained page.", "When asked for a page, write it with your page tool. Say one short line when done.", [{ id: "html", config: {} }]))
    roomId = (await req("room.create", { name: "page", duckIds: ["pager"] })).payload.id
    const t0 = Date.now(); await req("message.post", { roomId, text: "@Page Duck write a small self-contained page that shows the four steps of a for-range loop as a numbered list, with a button that highlights the next step.", mentions: ["pager"] })
    const s = await until(() => surfaceOf("pager", 1), "html surface v1"); console.log("html surface v1 ms:", Date.now() - t0, JSON.stringify(s.body).slice(0, 300))
    const read = await req("surface.read", { surfaceId: s.body.id }); console.log("surface.read ok:", read.ok, "frame:", JSON.stringify(read.payload?.surface?.frame ?? read.error).slice(0, 300))
    const frame = read.payload?.surface?.frame; const pageUrl = frame?.url ? new URL(frame.url, `http://${url.host}`).toString() : undefined
    if (pageUrl) { const res = await fetch(pageUrl); const body = await res.text(); console.log("page fetch:", res.status, "csp:", (res.headers.get("content-security-policy") ?? "none").slice(0, 160), "bytes:", body.length, "has <ol|<li:", /<ol|<li/i.test(body), "has script:", /<script/i.test(body)) } else console.log("no page url on the surface")
  } else if (which === "website") {
    if (!site) throw new Error("pass a site url")
    const origin = new URL(site).origin
    await save(duck("site", "Site Duck", "Knows one website and shows its pages.", "You know a website. When a page of it fits what the person asks, show it with your tool, in the message. Say one short line.", [{ id: "website", config: { site: origin, pages: [{ path: new URL(site).pathname, title: "example page", description: "the page to show when asked for an example" }] } }, { id: "html", config: {} }]))
    roomId = (await req("room.create", { name: "site", duckIds: ["site"] })).payload.id
    const t0 = Date.now(); await req("message.post", { roomId, text: "@Site Duck show me the example page.", mentions: ["site"] })
    const s = await until(() => surfaceOf("site", 1), "site surface v1"); console.log("site surface v1 ms:", Date.now() - t0)
    const read = await req("surface.read", { surfaceId: s.body.id }); console.log("frame:", JSON.stringify(read.payload?.surface?.frame ?? read.error).slice(0, 300), "placement:", read.payload?.surface?.placement)
  } else {
    await save(duck("lead", "Lead Duck", "Coordinates other ducks.", "You coordinate. When asked for another duck's view, list the ducks, call the one that fits with your tool, then tell the person in one line what it said.", [{ id: "ducks", config: {} }]))
    await save(duck("edge", "Edge Duck", "Hunts the empty, the single and the boundary case of a loop.", "Name the one boundary case that matters most, in one sentence.", []))
    roomId = (await req("room.create", { name: "orchestra", duckIds: ["lead", "edge"] })).payload.id
    const t0 = Date.now(); await req("message.post", { roomId, text: "@Lead Duck ask the duck that knows edge cases what could go wrong with `for i := 0; i <= len(items); i++`, then tell me in one line.", mentions: ["lead"] })
    await until(() => msgs().some((m) => m.author === "edge"), "edge duck's answer"); console.log("edge answered ms:", Date.now() - t0)
    await until(() => { const a = msgs(); const e = a.findIndex((m) => m.author === "edge"); return e >= 0 && a.slice(e + 1).some((m) => m.author === "lead") }, "lead's answer after edge"); console.log("lead answered after edge ms:", Date.now() - t0)
  }
  console.log("PASS", which); dump()
} catch (e) { console.log("FAIL", which, String(e)); dump(); console.log("surface docs:", docs("surface").filter((d) => d.body?.roomId === roomId).map((d) => d.id + " v" + d.body?.version)) }
ws.close(); process.exit(0)
