// Drives the REAL running core (real model) through the done criterion.
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
const url = new URL(process.argv[2]!); const proj = process.argv[3]!
// The watched file exists before the room watches it, so the only change the
// watcher sees is the one this run makes (§4).
mkdirSync(join(proj, "src"), { recursive: true })
writeFileSync(join(proj, "src/main.go"), "package main\n\nfunc first(items []int) int {\n\treturn 0\n}\n")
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
// A patch replaces the whole segment body, and a dropped card leaves it, so the room is
// the newest body per segment rather than every message any frame ever carried (§11).
const msgs = () => {
  const newest = new Map<string, any>()
  for (const f of frames) for (const c of f.payload?.changes ?? f.payload?.documents ?? []) {
    if (c.kind === "room-log-segment" && c.body?.roomId === roomId) newest.set(c.id, c.body)
  }
  return [...newest.values()].sort((a, b) => a.index - b.index).flatMap((body) => body.messages ?? [])
}
send("auth", { token }); const snapshot = await until(() => frames.find((f) => f.type === "snapshot"), "snapshot")
const spec = { id: "loop", name: "Loop Duck", title: "loops", description: "Helps you see how a loop walks a collection.", color: "#8a5a1c", origin: "custom",
  instructions: "When a watched Go file changes, look at the diff and help the person think about the loop. Never write the corrected code. Use post_block once with a 'stats' or 'table' block that shows what the loop reads on each step, then one short question that nudges. Pass post_block's block argument as a JSON object such as {\"type\":\"data-table\",\"data\":{...}}, never as a JSON string.",
  blind: false, skills: [], capabilities: [{ id: "blocks", config: {} }], caresAbout: ["**/*.go"], routines: [], tabs: { names: {} },
  limits: { maxTurns: 8, duckCallDepth: 1, turnTimeoutMs: 60000, budgetUsd: 1, compaction: { reserveTokens: 0, keepRecentTokens: 0 } } }
console.log("duck.save", JSON.stringify(await req("duck.save", { duckId: spec.id, spec, expectedVersion: snapshot.payload.documents.find((doc: any) => doc.kind === "duck-spec" && doc.id === spec.id)?.version ?? 0 })).slice(0, 160))
const room = await req("room.create", { name: "one-pass", duckIds: ["watcher", "loop"] }); console.log("room.create", JSON.stringify(room).slice(0, 160))
roomId = room.payload.id
console.log("watch.set", JSON.stringify(await req("watch.set", { roomId, paths: ["src/**"] })).slice(0, 120))
await Bun.sleep(1500)
const t0 = Date.now()
appendFileSync(join(proj, "src/main.go"), "\nfunc walk(items []int) int {\n\tfor i := range items {\n\t\treturn items[i]\n\t}\n\treturn 0\n}\n")
const card = await until(() => msgs().find((m) => m.parts?.some((p: any) => p.type === "data-edit")), "edit card")
console.log("save -> card ms:", Date.now() - t0)
await until(() => frames.some((f) => f.type === "patch" && (f.payload.changes ?? []).some((c: any) => c.kind === "unread" && c.body?.roomId === roomId)), "unread")
console.log("save -> unread ms:", Date.now() - t0)
// A part a tool commits is pushed as it lands, before the turn's message (§6).
const streamed = await until(() => frames.find((f) => f.type === "progress" && f.payload?.part?.type !== "text"), "streamed part", 90000)
console.log("save -> first streamed part ms:", Date.now() - t0, JSON.stringify(streamed.payload.part.type))
const duckMsg = await until(() => msgs().find((m) => m.author === "loop"), "duck reaction", 90000)
console.log("save -> duck message ms:", Date.now() - t0)
await Bun.sleep(4000)
// The wake comes from the `@Loop Duck` the text names — the wire has no `mentions` field (§4, §11).
const before = [...new Map(msgs().map((m) => [m.id, m])).values()]
  .filter((m) => m.author === "loop")
  .map((m) => m.parts.find((p: any) => p.type === "text")?.text ?? "")
const t1 = Date.now()
await req("message.post", { roomId, text: "@Loop Duck why does returning inside the loop matter?" })
console.log("mention -> posted")
const reply = await until(() => {
  const s = new Map()
  for (const m of msgs()) s.set(m.id, m)
  const loops = [...s.values()].filter((m) => m.author === "loop")
  return loops.length > before.length ? loops.at(-1) : undefined
}, "reply to chat", 90000)
console.log("mention -> reply ms:", Date.now() - t1)

// The room as it stands once both turns settled: a card a save turned out not to
// need is dropped before the turn ends (§4 step 6), so the room keeps one card.
const settled = [...new Map(msgs().map((m) => [m.id, m])).values()]
for (const m of settled) console.log("MSG", m.author, JSON.stringify(m.parts.map((p: any) => p.type)))
const cards = settled.filter((m) => m.parts.some((p: any) => p.type === "data-edit"))
console.log("cards:", cards.length, "author:", cards.map((m) => m.author).join(","))
const warnings = settled.filter((m) => m.parts.some((p: any) => p.type === "data-warning"))
console.log("warning messages:", warnings.length)
const replyText = reply.parts.find((p: any) => p.type === "text")?.text ?? ""
console.log("reply parts:", JSON.stringify(reply.parts.map((p: any) => p.type)))
const repeats = before.some((earlier) => earlier.length > 40 && replyText.includes(earlier.slice(0, 40)))
console.log("reply repeats an earlier answer:", repeats)
if (cards.length !== 1) throw new Error(`expected one card, saw ${cards.length}`)
if (cards[0]!.author !== "watcher") throw new Error(`card author is ${cards[0]!.author}`)
if (warnings.length > 0) throw new Error("the watcher posted a warning")
if (repeats) throw new Error("the reply repeated an earlier answer")
console.log("ROOM", roomId)
ws.close()
process.exit(0)
