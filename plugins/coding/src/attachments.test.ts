import { expect, test } from "bun:test"

import { codingOperations, type Commands, libraryWorkspace } from "@duck/contracts"

import { hostFixture } from "./host.fixture"
import register from "./index"
import { panelOwners } from "./panels"

test("a delayed attach cannot evict a newer selection in the same room and window", async () => {
  const { access, attachments, connect, owner, other } = await hostFixture()
  const bind = access.bind
  const gate = Promise.withResolvers<void>()
  const first = Promise.withResolvers<AbortSignal>()
  access.bind = async (...args) => {
    const binding = await bind(...args)
    first.resolve(binding.signal)
    await gate.promise
    return binding
  }
  const slow = attachments.connect(owner.sender, connect)
  const oldLink = await first.promise
  access.bind = bind
  const [next, different] = await Promise.all([
    attachments.connect(owner.sender, connect), attachments.connect(other.sender, connect),
  ])
  gate.resolve()
  await expect(slow).rejects.toMatchObject({ code: "stale" })
  expect(oldLink.aborted).toBe(true)
  expect(attachments.owned(owner.sender, next.attachmentId).link.signal.aborted).toBe(false)
  expect(attachments.owned(other.sender, different.attachmentId).link.signal.aborted).toBe(false)
  owner.controller.abort()
  other.controller.abort()
})


test("a database-only host runs browser tools without registering any sharing or suggestion channel", async () => {
  const { access, connect, owner } = await hostFixture()
  const file = libraryWorkspace({ id: crypto.randomUUID(), name: "main.cpp", version: 1, roomIds: ["r"] }, "r")
  const bind = access.bind
  access.bind = async (roomId, workspaceId, signal) => {
    if (workspaceId !== file.id) throw new Error("Unknown file")
    return bind(roomId, workspaceId, signal)
  }
  const handlers = new Map<string, (input: unknown) => Promise<unknown>>()
  const commands: Commands = {
    define(name, schema, handler) {
      handlers.set(name, async (input) => handler(schema.input.parse(input), { sender: owner.sender, surface: "web" }))
    },
    register() { throw new Error("No ordinary commands") },
  }
  const { capabilities } = register({
    access, commands, messageContext: {
      async logEpoch() { return 0 },
      register() { throw new Error("Private messages must remain disabled") },
    },
    turns: { async run() { throw new Error("No automatic turns") } },
  })
  expect([...handlers.keys()].sort()).toEqual(["coding.connect", "coding.detach", "coding.lease", "coding.releaseWorker"])
  expect(capabilities?.flatMap((item) => item.tools)).toEqual([])
  expect(capabilities?.flatMap((item) => item.actions ?? [])).toEqual([])
  expect(capabilities?.flatMap((item) => item.editorExtensions ?? [])).toEqual(["studio"])
  expect(capabilities?.flatMap((item) => item.panels?.map((panel) => panel.id) ?? []).sort())
    .toEqual(Object.keys(panelOwners).sort())
  await expect(handlers.get("coding.connect")!(connect)).rejects.toMatchObject({ code: "forbidden" })
  const { attachmentId, actions } = codingOperations["coding.connect"].output.parse(
    await handlers.get("coding.connect")!({ ...connect, workspaceId: file.id }),
  )
  expect(actions).toEqual([])
  const lease = codingOperations["coding.lease"].output.parse(
    await handlers.get("coding.lease")!({ attachmentId, worker: "build" }),
  )
  await handlers.get("coding.releaseWorker")!(lease)
  await handlers.get("coding.detach")!({ attachmentId })
  owner.controller.abort()
})