import { expect, test } from "bun:test"
import type { Room, WireEvent } from "@duck/contracts"

import { openMock } from "./mock"

test("a direct message follows the core's rules: its duck always reads it, and it has no members or settings to change", async () => {
  const events: WireEvent[] = []
  const mock = openMock((event) => events.push(event), () => {})
  try {
    // The syntax duck reads only what is addressed to it, which a direct message always is.
    const opened = await mock.request("room.direct.open", { duckId: "syntax" })
    if (!opened.ok) throw new Error(opened.error.message)
    const { id: roomId } = opened.payload as Room
    expect(await mock.request("room.direct.open", { duckId: "syntax" })).toEqual(opened)

    await mock.request("message.post", { roomId, text: "hello" })
    expect(events.flatMap((event) => (event.type === "turn" ? [event.payload] : [])))
      .toMatchObject([{ roomId, duckId: "syntax", state: "started" }])

    for (const refused of [
      await mock.request("room.settings.set", { roomId, settings: { description: "mine" } }),
      await mock.request("room.roster.add", { roomId, duckId: "duck" }),
      await mock.request("room.roster.remove", { roomId, duckId: "syntax" }),
    ]) {
      expect(refused).toMatchObject({ ok: false, error: { code: "invalid" } })
    }
  } finally {
    mock.close()
  }
})

test("opening a room reads its chat and every tab, as the core does", async () => {
  const events: WireEvent[] = []
  const mock = openMock((event) => events.push(event), () => {})
  try {
    events.length = 0
    await mock.request("room.open", { roomId: "one-pass" })
    const marks = events.flatMap((event) => event.type === "patch" ? event.payload.changes : [])
      .filter(({ kind }) => kind === "unread")
    expect(marks.map(({ id }) => id)).toContain("one-pass:chat")
    expect(marks.length).toBeGreaterThan(1)
  } finally {
    mock.close()
  }
})
