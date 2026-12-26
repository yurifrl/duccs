import { expect, test } from "bun:test"

import { hostFixture } from "./host.fixture"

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
