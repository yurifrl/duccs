// Drives the REAL running core (real model) through a canvas build and edit.
// Usage: bun packages/app/scripts/drive-canvas.ts "<app url>" <json-render|openui> [driver, default model]
const url = new URL(process.argv[2]!); const renderer = process.argv[3] ?? "json-render"; const driver = process.argv[4] ?? "model"
const token = url.searchParams.get("token")!
const ws = new WebSocket(`ws://${url.host}/ws`)
const frames: any[] = []; let n = 0
ws.onmessage = (e) => frames.push(JSON.parse(String(e.data)))
await new Promise((r) => (ws.onopen = r))
const send = (type: string, payload: unknown, id?: string) => ws.send(JSON.stringify({ v: 1, type, payload, ...(id ? { id } : {}) }))
const until = async (f: () => any, what: string, ms = 90000) => { const t = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t > ms) throw new Error("timeout: " + what); await Bun.sleep(100) } }
const req = async (type: string, payload: unknown) => { const id = "r" + ++n; send(type, payload, id); return until(() => frames.find((f) => f.type === "reply" && f.id === id), type) }
const docs = (kind: string) => { const newest = new Map<string, any>(); for (const f of frames) for (const c of f.payload?.changes ?? f.payload?.documents ?? []) if (c.kind === kind) newest.set(c.id, c); return [...newest.values()] }
send("auth", { token }); const snap = await until(() => frames.find((f) => f.type === "snapshot"), "snapshot")
console.log("capabilities:", (snap.payload.capabilities ?? []).map((c: any) => c.id).join(","))
console.log("renderers:", JSON.stringify(snap.payload.renderers), "tabTypes:", (snap.payload.tabTypes ?? []).map((t: any) => t.id ?? t).join(","))
const id = "canvas-" + renderer.replace(/[^a-z]/g, "") + (driver === "model" ? "" : "-" + driver.replace(/[^a-z]/g, ""))
const spec = { id, name: "Canvas Duck", title: "canvas keeper", description: "Builds a canvas that explains an idea.", color: "#5b4a8a", origin: "custom", driver,
  instructions: "You keep a canvas. When asked to build or change it, use the canvas tools. Do not paste the canvas into the chat; say one short line when done.",
  blind: false, skills: [], capabilities: [{ id: "canvas", config: { renderer } }, { id: "blocks", config: {} }], caresAbout: [], routines: [], tabs: { types: [], max: 1 },
  limits: { maxTurns: 10, duckCallDepth: 1, turnTimeoutMs: 90000, budgetUsd: 1, compaction: { reserveTokens: 0, keepRecentTokens: 0 } } }
console.log("duck.save", JSON.stringify(await req("duck.save", { duckId: id, spec })).slice(0, 200))
const room = await req("room.create", { name: "canvas-" + renderer, duckIds: [id] }); const roomId = room.payload?.id
console.log("room.create", room.ok, roomId)
const surfaces = () => docs("surface").filter((d) => (d.body?.roomId ?? roomId) === roomId)
const t0 = Date.now()
console.log("message.post", JSON.stringify(await req("message.post", { roomId, text: "@Canvas Duck build a canvas that explains a for-range loop in Go: a band with the principle on top, then two columns with a table of steps on the left and a code block on the right.", mentions: [id] })).slice(0, 160))
const errs = () => frames.filter((f) => f.type === "patch").flatMap((f) => f.payload.changes ?? []).filter((c: any) => c.kind === "room-log-segment").flatMap((c: any) => c.body?.messages ?? []).filter((m: any) => m.author === "system").map((m: any) => JSON.stringify(m.parts).slice(0, 300))
let v1: any
try { v1 = await until(() => surfaces().find((s) => (s.body?.version ?? 0) >= 1), "surface v1") } catch (e) {
  console.log("FAIL:", String(e)); console.log("surface docs seen:", JSON.stringify(docs("surface")).slice(0, 600)); console.log("tab docs:", JSON.stringify(docs("tab")).slice(0, 600)); console.log("system lines:", errs().slice(-3))
  const kinds = new Set<string>(); for (const f of frames) for (const c of f.payload?.changes ?? []) kinds.add(c.kind); console.log("patch kinds:", [...kinds].join(","))
  const all = frames.filter((f) => f.type === "patch").flatMap((f) => f.payload.changes ?? []).filter((c: any) => c.kind === "room-log-segment").flatMap((c: any) => c.body?.messages ?? []); console.log("last messages:", all.slice(-4).map((m: any) => m.author + " " + JSON.stringify(m.parts).slice(0, 400)))
  process.exit(1) }
console.log("surface v1 ms:", Date.now() - t0, "renderer:", v1.body.renderer, "version:", v1.body.version)
const read = await req("surface.read", { surfaceId: v1.body.id ?? v1.id }); console.log("surface.read ok:", read.ok, JSON.stringify(read.payload ?? read.error).slice(0, 700))
const src = JSON.stringify(read.payload ?? v1.body); console.log("has columns:", /columns/i.test(src), "has band:", /band/i.test(src))
const t1 = Date.now()
await req("message.post", { roomId, text: "@Canvas Duck change the band's text to say it in five words.", mentions: [id] })
try { const v2 = await until(() => surfaces().find((s) => (s.body?.version ?? 0) >= 2), "surface v2"); console.log("surface v2 ms:", Date.now() - t1, "version:", v2.body.version) } catch (e) { console.log("FAIL:", String(e), "system lines:", errs().slice(-3)); const all = frames.filter((f) => f.type === "patch").flatMap((f) => f.payload.changes ?? []).filter((c: any) => c.kind === "room-log-segment").flatMap((c: any) => c.body?.messages ?? []); console.log("last messages:", all.slice(-2).map((m: any) => m.author + " " + JSON.stringify(m.parts).slice(0, 700))) }
const vers = await req("surface.versions", { surfaceId: v1.body.id ?? v1.id }); console.log("surface.versions:", JSON.stringify(vers.payload ?? vers.error).slice(0, 300))
ws.close(); process.exit(0)
