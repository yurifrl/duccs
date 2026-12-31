import { expect, test } from "bun:test"
import {
  CODING_LIMITS,
  type DuckDriver,
  MAX_PARALLEL_REQUESTS,
  MAX_PROCESS_REQUESTS,
} from "@duck/contracts"
import { answer, fixture, success } from "./coding.fixture"

type Lab = Awaited<ReturnType<typeof fixture>>
type Project = Lab["project"]

async function slots(app: Lab["app"], expected: number) {
  const until = performance.now() + 2_000
  while (app.core.clients.pending() !== expected && performance.now() < until) await Bun.sleep(2)
  expect(app.core.clients.pending()).toBe(expected)
}

test("two owners share different drafts of the same file in order while another room progresses", async () => {
  const first = "first-" + crypto.randomUUID()
  const second = "next-" + crypto.randomUUID()
  const elsewhere = "other-" + crypto.randomUUID()
  const read: { room: string; input: string }[] = []
  const delivered = Promise.withResolvers<void>()
  const driver: DuckDriver = {
    id: "inspect",
    async run() { throw new Error("A private question reached the persistent driver.") },
    async transient() {
      return {
        async run({ roomId, instruction }) {
          read.push({ room: roomId, input: instruction })
          if (instruction.includes(elsewhere)) delivered.resolve()
          return [{ type: "text", text: "Published " + read.length }]
        },
        async close() {},
      }
    },
  }
  const lab = await fixture({ driver })
  const { app, owner, other, project, capture, attach, linkRoom, openWindow, finish } = lab
  try {
    const [neighbor, room, deniedRoom] = await Promise.all([openWindow(), linkRoom("Nearby"), linkRoom("Denied", [])])
    const [nearby, denied] = await Promise.all([attach(neighbor, room), attach(other, deniedRoom)])
    await expect(capture(denied, first)).rejects.toThrow("forbidden")
    const [one, two, three] = await Promise.all([
      capture(project, first), capture(project, second), capture(nearby, elsewhere),
    ])
    await success(owner.request("message.post", one))
    const blocked = await owner.next("context")
    const respond = (text: string) => ({ text, range: { from: 0, to: text.length } })
    await Promise.all([
      success(owner.request("message.post", two)), success(neighbor.request("message.post", three)),
      success(owner.request("room.open", { roomId: deniedRoom })),
    ])
    const independent = await neighbor.next("context")
    expect(blocked.ticket).toBe(one.ticket)
    expect(independent.ticket).toBe(three.ticket)
    expect(owner.events.filter((event) => event.type === "plugin.request")).toHaveLength(1)
    const stolen = answer(blocked, respond(first))
    for (const result of await Promise.all([other.invoke("coding.answer", stolen), neighbor.invoke("coding.answer", stolen)])) {
      expect(result).toMatchObject({ ok: false, error: { code: "forbidden" } })
    }
    await neighbor.coding("coding.answer", answer(independent, respond(elsewhere)))
    await delivered.promise
    expect(read.map((item) => item.room)).toEqual([room])
    await owner.coding("coding.answer", stolen)
    const queued = await owner.next("context")
    expect(queued.ticket).toBe(two.ticket)
    await owner.coding("coding.answer", answer(queued, respond(second)))
    await app.core.idle()
    expect(read.map((item) => item.room)).toEqual([room, project.roomId, project.roomId])
    const markers = [elsewhere, first, second]
    for (const [index, item] of read.entries()) {
      expect(markers.filter((marker) => item.input.includes(marker))).toEqual([markers[index]!])
    }
    const messages = await app.core.roomLog.messages(project.roomId)
    expect(messages).toHaveLength(4)
    expect(messages.slice(0, 2).map((msg) => msg.deliveries?.[0]?.replyId)).toEqual(messages.slice(2).map((msg) => msg.id))
    expect(other.events).toEqual([])
    await slots(app, 0)
  } finally {
    await finish()
  }
}, 30_000)

test("unlink and relink invalidate a pending read and unclaimed ticket only in that room", async () => {
  const lab = await fixture()
  const { app, owner, other, roomId, workspaceId, capture, attach, openWindow, linkRoom, finish, inputs } = lab
  try {
    const [neighbor, room] = await Promise.all([openWindow(), linkRoom("Linked to the same folder")])
    const nearby = await attach(neighbor, room)
    const before = "old-" + crypto.randomUUID()
    const independent = "nearby-" + crypto.randomUUID()
    const after = "new-" + crypto.randomUUID()
    const [pending, unclaimed, separate] = await Promise.all([
      capture(lab.project, before), capture(), capture(nearby, independent),
    ])
    const [receipt] = await Promise.all([
      success(owner.request("message.post", pending)), success(neighbor.request("message.post", separate)),
    ])
    const [oldRead, independentRead] = await Promise.all([owner.next("context"), neighbor.next("context")])
    const link = (attached: boolean) => success(other.request("workspace.change", {
      kind: "link", id: workspaceId, roomId, attached,
    }))
    await link(false)
    await link(true)
    const reply = (text: string) => ({ text, range: { from: 0, to: text.length } })
    const [late, retry, unused] = await Promise.all([
      owner.invoke("coding.answer", answer(oldRead, reply(before))),
      success(owner.request("message.post", pending)),
      owner.request("message.post", unclaimed),
      neighbor.coding("coding.answer", answer(independentRead, reply(independent))),
    ])
    expect(late).toMatchObject({ ok: false, error: { code: "stale" } })
    expect(retry).toEqual(receipt)
    expect(unused).toMatchObject({ ok: false, error: { code: "expired" } })
    await app.core.idle()
    expect(inputs).toHaveLength(1)
    expect(inputs[0]).toContain(independent)
    expect(owner.events).toContainEqual(expect.objectContaining({
      type: "plugin.cancel", payload: expect.objectContaining({ requestId: oldRead.requestId }),
    }))
    const next = await attach(owner, roomId)
    await success(owner.request("message.post", await capture(next, after)))
    await owner.coding("coding.answer", answer(await owner.next("context"), reply(after)))
    await app.core.idle()
    expect(inputs).toHaveLength(2)
    expect(inputs[1]).toContain(after)
    expect(inputs.join("")).not.toContain(before)
    const statuses = async (roomId: string) => (await app.core.roomLog.messages(roomId))
      .flatMap((message) => message.deliveries?.map((delivery) => delivery.status) ?? [])
    expect(await Promise.all([statuses(roomId), statuses(room)])).toEqual([["revoked", "replied"], ["replied"]])
  } finally {
    await finish()
  }
}, 30_000)

test("100 browser worker requests across rooms honor both limits and still accept control frames", async () => {
  const { app, owner, other, project, attach, linkRoom, openWindow, finish } = await fixture()
  const jobs: AbortController[] = []
  const acquire = (target: Project) => {
    const controller = new AbortController()
    jobs.push(controller)
    return target.client.invoke("coding.lease", { attachmentId: target.attachmentId, worker: "language" }, controller.signal)
  }
  try {
    const browserCount = Math.ceil(MAX_PROCESS_REQUESTS / MAX_PARALLEL_REQUESTS)
    const [rooms, windows, spare] = await Promise.all([
      Promise.all(Array.from({ length: MAX_PARALLEL_REQUESTS - 1 }, (_, i) => linkRoom("Work " + i, []))),
      Promise.all(Array.from({ length: browserCount - 2 }, openWindow)),
      openWindow(),
    ])
    const clients = [owner, other, ...windows]
    const roomIds = [project.roomId, ...rooms]
    const projects = await Promise.all(clients.flatMap((client) => roomIds.map((room) => attach(client, room))))
    const probe = await attach(spare, rooms[0]!)
    // Fill worker capacity so subsequent lease operations stay in flight at the socket boundary.
    const held = await Promise.all(Array.from({ length: CODING_LIMITS.processWorkers }, async (_, index) => {
      const { client, attachmentId } = projects[(index % clients.length) * roomIds.length]!
      const { leaseId } = await client.coding("coding.lease", { attachmentId, worker: "language" })
      return { client, leaseId }
    }))
    const inFlight = projects.slice(0, MAX_PARALLEL_REQUESTS).map(acquire)
    await slots(app, MAX_PARALLEL_REQUESTS)
    const localLimit = await acquire(projects[0]!)
    expect(localLimit).toMatchObject({ ok: false, error: { code: "busy" } })
    expect(await spare.request("message.list", { roomId: probe.roomId })).toMatchObject({ ok: true })
    inFlight.push(...projects.slice(MAX_PARALLEL_REQUESTS, MAX_PROCESS_REQUESTS).map(acquire))
    await slots(app, MAX_PROCESS_REQUESTS)
    const globalLimit = await Promise.all(Array.from({ length: 100 - jobs.length }, () => acquire(probe)))
    expect(globalLimit.every((result) => !result.ok && result.error.code === "busy")).toBe(true)
    const released = held[0]!
    await released.client.coding("coding.releaseWorker", { leaseId: released.leaseId })
    const first = await Promise.race(inFlight)
    expect(first.ok).toBe(true)
    for (const controller of jobs) controller.abort()
    const outcomes = [localLimit, ...globalLimit, ...await Promise.all(inFlight)]
    const counts = { accepted: 0, refused: 0, timedOut: 0, cancelled: 0 }
    for (const result of outcomes) {
      if (result.ok) counts.accepted++
      else if (result.error.code === "busy") counts.refused++
      else if (result.error.code === "timeout") counts.timedOut++
      else if (result.error.code === "cancelled") counts.cancelled++
      else throw new Error(result.error.code)
    }
    expect(counts).toEqual({
      accepted: 1, refused: 100 - MAX_PROCESS_REQUESTS, timedOut: 0, cancelled: MAX_PROCESS_REQUESTS - 1,
    })
    expect(Object.values(counts).reduce((sum, count) => sum + count)).toBe(100)
    // A client promise may have settled before the host received cancellation.
    await slots(app, 0)
    await Promise.all(projects.map(({ client, attachmentId }) => client.coding("coding.detach", { attachmentId })))
    const recovered = await spare.coding("coding.lease", { attachmentId: probe.attachmentId, worker: "debug" })
    await spare.coding("coding.releaseWorker", recovered)
    await slots(app, 0)
  } finally {
    for (const controller of jobs) controller.abort()
    await finish()
  }
}, 30_000)
