import { expect } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { openLink, readLaunch, type SocketLike } from "@duck/client"
import {
  CODING_ID,
  CODING_VERSION,
  CodingRequestSchema,
  type CodingInput,
  type CodingOperation,
  type CodingRequest,
  type CodingResult,
  codingOperations,
  codingTool,
  DuckDefinitionSchema,
  type DuckDriver,
  duckFromDefinition,
  memorySecrets,
  type OperationResult,
  type PrivateEvent,
  sha256Text,
} from "@duck/contracts"
import { emptySettings } from "@duck/contracts/settings-file"
import { createLogger } from "@duck/core"
import { createModels } from "@earendil-works/pi-ai/models"
import { fauxAssistantMessage, fauxProvider, fauxToolCall, type FauxResponseFactory } from "@earendil-works/pi-ai/providers/faux"
import { start, type Running } from "./compose"

export async function success<T>(response: Promise<OperationResult<T>>): Promise<T> {
  const result = await response
  if (!result.ok) throw new Error(result.error.code + " " + result.error.message)
  return result.payload
}

/** A real launch and auth handshake, including the Origin that only the local app can use. */
async function browser(app: Running, audit: unknown[]) {
  const { socketUrl, token } = readLaunch(app.url)
  const ready = Promise.withResolvers<void>()
  let notify = Promise.withResolvers<void>()
  const events: PrivateEvent[] = []
  const requests: CodingRequest[] = []
  const link = openLink({
    url: socketUrl, token, surface: "web", reconnect: false,
    socket: (url) => new WebSocket(url, { headers: { Origin: new URL(app.url).origin } }) as unknown as SocketLike,
    onReady: () => ready.resolve(),
    onState(state) {
      if (state === "refused" || state === "offline") ready.reject(new Error(state))
    },
    onEvent(event) { audit.push(event) },
    onPrivate(event) {
      events.push(event)
      if (event.type === "plugin.request" && event.pluginId === CODING_ID) {
        requests.push(CodingRequestSchema.parse(event.payload))
        notify.resolve()
        notify = Promise.withResolvers<void>()
      }
    },
  })
  await ready.promise
  return {
    ...link,
    events,
    async coding<K extends CodingOperation>(name: K, input: CodingInput<K>) {
      const result = await success(link.invoke(name, input))
      return codingOperations[name].output.parse(result) as CodingResult<K>
    },
    async next(action: CodingRequest["action"]) {
      if (!requests.length) await notify.promise
      const request = requests.shift()!
      expect(request.action).toBe(action)
      return request
    },
  }
}

export function answer({ attachmentId, requestId, expected }: CodingRequest, payload: unknown) {
  return { attachmentId, requestId, expected, result: { ok: true as const, payload } }
}

function checkStorage(root: string, secrets: string[]) {
  for (const file of readdirSync(root, { withFileTypes: true, recursive: true })) {
    if (!file.isFile()) continue
    const bytes = readFileSync(join(file.parentPath, file.name))
    for (const secret of secrets) expect(bytes.includes(secret), file.name).toBe(false)
  }
}

export async function fixture(options: { second?: boolean; timeout?: number; driver?: DuckDriver } = {}) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), "duck-private-"))
  const workspace = join(root, "project")
  const path = "main.c"
  const disk = join(workspace, path)
  mkdirSync(workspace)
  writeFileSync(disk, "int main(void) { return 0; }")
  const selection = "selection-" + crypto.randomUUID()
  const description = "hover-" + crypto.randomUUID()
  const secrets = [selection, description]
  const audit: unknown[] = []
  const inputs: string[] = []
  const faux = fauxProvider()
  const respond: FauxResponseFactory = (context) => {
    const input = JSON.stringify(context)
    inputs.push(input)
    if (!input.includes(selection)) return fauxAssistantMessage("ordinary reply")
    if (input.includes(description)) return fauxAssistantMessage("published answer")
    return fauxAssistantMessage(fauxToolCall(codingTool("hover"), {}, { id: "inspect-symbol" }), { stopReason: "toolUse" })
  }
  faux.setResponses([respond, respond, respond])
  const models = createModels()
  models.setProvider(faux.provider)
  const model = { provider: faux.provider.id, model: faux.getModel().id }
  const launch = {
    dataDir: join(root, "data"), models, secrets: memorySecrets(),
    settings: { ...emptySettings(), defaultModel: model },
    log: createLogger({ sink(line) { audit.push(line) } }),
  }
  const spec = duckFromDefinition(DuckDefinitionSchema.parse({
    name: "Ada", instructions: "Explain the selected declaration briefly.", model,
    capabilities: ["coding.context", "coding.language"],
    driver: options.driver?.id,
    limits: options.timeout ? { turnTimeoutMs: options.timeout } : undefined,
  }), "ada", "custom")
  const app = await start(launch)
  if (options.driver) app.core.plugins.registrations().drivers[options.driver.id] = options.driver
  const observe = (event: unknown) => { audit.push(event); return {} }
  for (const hook of ["duck.wake", "room.message.posted", "prompt.build", "duck.turn.settled", "tool.before", "tool.after"] as const) {
    app.core.hooks.register({ hook, handler: observe }, "disclosure-audit")
  }
  const windows = new Set<Awaited<ReturnType<typeof browser>>>()
  const openWindow = async () => {
    const client = await browser(app, audit)
    windows.add(client)
    return client
  }
  const close = async () => {
    for (const window of windows) window.close()
    await app.stop()
  }
  try {
    const [owner, other] = await Promise.all([openWindow(), openWindow()])
    const roster = options.second ? [spec, { ...spec, id: "bob", name: "Bob" }] : [spec]
    const duckIds = roster.map((duck) => duck.id)
    await Promise.all(roster.map((duck) => success(owner.request("duck.save", {
      duckId: duck.id, spec: duck, expectedVersion: 0,
    }))))
    const { id: roomId } = await success(owner.request("room.create", { name: "Lab", duckIds }))
    await Promise.all([owner, other].map((client) => success(client.request("room.open", { roomId }))))
    const { id: workspaceId } = await success(owner.request("workspace.open", { roomId, path: workspace, kind: "dir" }))
    const { fileId } = await success(owner.request("file.read", { roomId, path: disk }))
    if (!fileId) throw new Error("The workspace did not return a file identity")
    const attachment = { version: CODING_VERSION, roomId, workspaceId,
      target: { language: "c", entry: path, platform: "wasm32-wasi" },
      actions: ["context", "hover"],
    } satisfies CodingInput<"coding.connect">
    const attach = async (client: typeof owner, room: string) => {
      const { attachmentId, logEpoch } = await client.coding("coding.connect", { ...attachment, roomId: room })
      return { client, roomId: room, attachmentId, logEpoch }
    }
    const [project] = await Promise.all([attach(owner, roomId), attach(other, roomId)])
    const linkRoom = async (name: string, members = duckIds) => {
      const room = await success(owner.request("room.create", { name, duckIds: members }))
      await success(owner.request("workspace.change", { kind: "link", roomId: room.id, id: workspaceId, attached: true }))
      return room.id
    }
    const range = { from: 0, to: selection.length }
    const capture = async (target = project, source = selection) => {
      const { attachmentId, logEpoch, client } = target
      const { ticket, contextId } = await client.coding("coding.capture", {
        attachmentId, path, fileId, inputId: crypto.randomUUID(), revision: await sha256Text(source),
        bytes: Buffer.byteLength(source), recipients: duckIds, range: { from: 0, to: source.length },
      })
      secrets.push(ticket, source)
      return {
        roomId: target.roomId, text: "Explain the declaration.", sendId: crypto.randomUUID(), logEpoch, ticket, contextId,
      }
    }
    return {
      app, owner, other, audit, inputs, selection, description, roomId, spec, capture, range,
      openWindow, attach, project, linkRoom, workspaceId,
      async finish(replay?: (client: typeof owner) => Promise<void>) {
        try {
          await close()
          if (replay) {
            const restarted = await start(launch)
            try {
              const fresh = await browser(restarted, audit)
              try {
                await replay(fresh)
                await restarted.core.idle()
                expect(fresh.events).toEqual([])
              } finally {
                fresh.close()
              }
            } finally {
              await restarted.stop()
            }
          }
          expect(other.events).toEqual([])
          for (const secret of secrets) expect(JSON.stringify(audit)).not.toContain(secret)
          checkStorage(launch.dataDir, secrets)
        } finally {
          rmSync(root, { recursive: true, force: true })
        }
      },
    }
  } catch (error) {
    await close()
    rmSync(root, { recursive: true, force: true })
    throw error
  }
}
