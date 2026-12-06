// Drives the REAL running core (real model) through the done criterion.
import { appendFileSync } from "node:fs"
import { join } from "node:path"
const url = new URL(process.argv[2]!); const proj = process.argv[3]!
const token = url.searchParams.get("token")!
const ws = new WebSocket(`ws://${url.host}/ws`)
const frames: any[] = []; let n = 0
ws.onmessage = (e) => frames.push(JSON.parse(String(e.data)))
await new Promise((r) => (ws.onopen = r))
const send = (type: string, payload: unknown, id?: string) => ws.send(JSON.stringify({ v: 1, type, payload, ...(id ? { id } : {}) }))
const until = async (f: () => any, what: string, ms = 60000) => { const t = Date.now(); for (;;) { const v = f(); if (v) return v; if (Date.now() - t > ms) throw new Error("timeout: " + what); await Bun.sleep(20) } }
const req = async (type: string, payload: unknown) => { const id = "r" + ++n; send(type, payload, id); return until(() => frames.find((f) => f.type === "reply" && f.id === id), type) }
/** The room this run drives; the snapshot also carries every earlier room, so reads filter (§11). */
let roomId = ""
const msgs = () => { const out: any[] = []; for (const f of frames) for (const c of f.payload?.changes ?? f.payload?.documents ?? []) if (c.kind === "room-log-segment" && c.body?.roomId === roomId) for (const m of c.body?.messages ?? []) out.push(m); return out }
send("auth", { token }); await until(() => frames.find((f) => f.type === "snapshot"), "snapshot")
const spec = { id: "loop", name: "Loop Duck", title: "loops", description: "Helps you see how a loop walks a collection.", color: "#8a5a1c", origin: "custom", driver: "model",
  instructions: "When a watched Go file changes, look at the diff and help the person think about the loop. Never write the corrected code. Use post_block once with a 'stats' or 'table' block that shows what the loop reads on each step, then one short question that nudges.",
  blind: false, skills: [], capabilities: [{ id: "blocks", config: {} }], caresAbout: ["**/*.go"], routines: [], tabs: { types: [], max: 1 },
  limits: { maxTurns: 4, duckCallDepth: 1, turnTimeoutMs: 60000, budgetUsd: 1, compaction: { reserveTokens: 0, keepRecentTokens: 0 } } }
console.log("duck.save", JSON.stringify(await req("duck.save", { duckId: spec.id, spec })).slice(0, 160))
const room = await req("room.create", { name: "one-pass", duckIds: ["watcher", "loop"] }); console.log("room.create", JSON.stringify(room).slice(0, 160))
roomId = room.payload.id
console.log("watch.set", JSON.stringify(await req("watch.set", { roomId, paths: ["src/**"] })).slice(0, 120))
await Bun.sleep(1500)
const t0 = Date.now()
appendFileSync(join(proj, "src/main.go"), "\nfunc first(items []int) int {\n\tfor i := range items {\n\t\treturn items[i]\n\t}\n\treturn 0\n}\n")
await until(() => msgs().some((m) => m.parts?.some((p: any) => p.type === "data-edit")), "edit card"); console.log("edit card ms:", Date.now() - t0)
await until(() => frames.some((f) => f.type === "patch" && (f.payload.changes ?? []).some((c: any) => c.kind === "unread" && c.body?.roomId === roomId)), "unread"); console.log("unread mark ms:", Date.now() - t0)
const duckMsg = await until(() => msgs().find((m) => m.author === "loop"), "duck reaction", 90000); console.log("duck first message ms:", Date.now() - t0)
await Bun.sleep(6000)
const all = new Map<string, any>(); for (const m of msgs()) all.set(m.id, m)
for (const m of all.values()) console.log("MSG", m.author, JSON.stringify(m.parts.map((p: any) => p.type)), JSON.stringify(m.parts.find((p: any) => p.type === "text")?.text ?? "").slice(0, 200))
// The wake comes from the `@Loop Duck` the text names — the wire has no `mentions` field (§4, §11).
const t1 = Date.now(); console.log("message.post", JSON.stringify(await req("message.post", { roomId, text: "@Loop Duck why does returning inside the loop matter?" })).slice(0, 200))
const reply = await until(() => { const s = new Map(); for (const m of msgs()) s.set(m.id, m); return [...s.values()].filter((m) => m.author === "loop").length > [...all.values()].filter((m) => m.author === "loop").length && [...s.values()].filter((m) => m.author === "loop").at(-1) }, "reply to chat", 90000)
  .then((m) => { console.log("duck reply to chat ms:", Date.now() - t1); return m }).catch((e) => { console.log(String(e)); return undefined })
if (reply !== undefined) console.log("REPLY", JSON.stringify(reply.parts.map((p: any) => p.type)), JSON.stringify(reply.parts.find((p: any) => p.type === "text")?.text ?? "").slice(0, 200))
console.log("ROOM", roomId); ws.close(); process.exit(0)
