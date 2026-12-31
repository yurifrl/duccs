import { expect, test } from "bun:test"
import { CANCEL, INVOKE, WIRE_VERSION } from "@duck/contracts"
import { openLink, type SocketLike } from "./socket"

test.each([true, false])("headless abort respects negotiated cancellation (%s)", async (supported) => {
  const sent: string[] = []
  const socket: SocketLike = {
    onopen: null, onmessage: null, onclose: null, onerror: null,
    send(frame) { sent.push(frame) },
    close() {},
  }
  const link = openLink({
    url: "local", token: "test", surface: "tui", socket: () => socket, onState() {}, onEvent() {},
  })
  try {
    socket.onopen?.()
    expect(JSON.parse(sent[0]!)).toMatchObject({ type: "auth", payload: { features: true, surface: "tui" } })
    socket.onmessage?.({ data: JSON.stringify({
      v: WIRE_VERSION, type: "reply", id: "auth", ok: true,
      payload: supported ? { operations: true, cancellation: true } : null,
    }) })
    const request = new AbortController()
    const pending = link.invoke("room.list", {}, request.signal)
    const call = JSON.parse(sent[1]!)
    expect(call.type).toBe(INVOKE)
    request.abort()
    expect(await pending).toMatchObject({ ok: false, error: { code: "cancelled" } })
    expect(sent).toHaveLength(supported ? 3 : 2)
    if (supported) expect(JSON.parse(sent[2]!)).toEqual({ v: WIRE_VERSION, type: CANCEL, payload: { id: call.id } })
  } finally {
    link.close()
  }
})
