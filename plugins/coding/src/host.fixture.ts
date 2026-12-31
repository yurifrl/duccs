import {
  type AccessPort, type BrowserSender, CODING_VERSION, type CodingCapture, type CodingConnect,
  type CodingRequest, type GrantAccess, type MessageContextPort, type PrivateEvent, codingActions,
  codingGrant, codingTool, duckFromDefinition, DuckDefinitionSchema, sha256Text,
} from "@duck/contracts"

import { createCodingHost } from "./index"

export function windowFor(id: string) {
  const controller = new AbortController()
  const events: PrivateEvent[] = []
  const received: CodingRequest[] = []
  let waiting = Promise.withResolvers<CodingRequest>()
  const sender: BrowserSender = {
    id, transport: "web", signal: controller.signal,
    send(event) {
      events.push(event)
      if (event.type !== "plugin.request") return
      const request = event.payload as CodingRequest
      received.push(request)
      waiting.resolve(request)
    },
  }
  return {
    sender, events, controller,
    async next() {
      if (!received.length) await waiting.promise
      waiting = Promise.withResolvers<CodingRequest>()
      return received.shift()!
    },
  }
}

export async function hostFixture() {
  const owner = windowFor("a")
  const other = windowFor("b")
  const spec = duckFromDefinition(DuckDefinitionSchema.parse({
    name: "Tutor", instructions: "Explain.", capabilities: [...new Set(codingActions.map(codingGrant))],
  }), "tutor", "custom")
  const grant: GrantAccess = {
    spec, version: 1,
    toolSources: Object.fromEntries(codingActions.map((action) => [codingTool(action), codingGrant(action)])),
  }
  const state = { epoch: 0, fileId: "volume:1", linked: true }
  const access: AccessPort = {
    async bind(_room, _id, signal) {
      const controller = new AbortController()
      return {
        signal: AbortSignal.any([signal, controller.signal]),
        async verify() { if (!state.linked) throw new Error("unlinked") },
        async identify(path) {
          if (path !== "main.cpp" || !state.linked) throw new Error("unknown file")
          return { fileId: state.fileId, absolute: "/project/" + path }
        },
        release() { controller.abort() },
      }
    },
    async grants(roomId, id) { return roomId === "r" && id === spec.id ? grant : undefined },
    subscribe: () => () => {},
  }
  const messages: MessageContextPort = { async logEpoch() { return state.epoch }, register: () => () => {} }
  const { attachments, workers, sharing } = createCodingHost(access, messages, { async run() { return [] } })
  const { requests, contexts } = sharing!
  const connect: CodingConnect = {
    roomId: "r", workspaceId: "ws", version: CODING_VERSION, actions: codingActions,
    target: { language: "cpp", entry: "main.cpp", platform: "wasm32-wasi" },
  }
  const { attachmentId } = await attachments.connect(owner.sender, connect)
  const session = attachments.owned(owner.sender, attachmentId)
  const capture: CodingCapture = {
    attachmentId, path: "main.cpp", fileId: state.fileId, revision: await sha256Text("read"),
    range: { from: 0, to: 4 }, recipients: [spec.id, "stranger"], bytes: 4, inputId: "i",
  }
  async function issue() {
    const { contextId, ticket, recipients } = await contexts.capture(session, capture)
    return { contextId, ticket, roomId: connect.roomId, sender: owner.sender, recipients, sendId: crypto.randomUUID() }
  }
  return { access, attachments, capture, connect, contexts, grant, issue, other, owner, requests, session, spec, state, workers }
}
