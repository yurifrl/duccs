import { expect, test } from "bun:test"

import { duckForImport, memorySecrets, operations, type Capability } from "@duck/contracts"
import { z } from "zod"
import { createCommandTable } from "../client/commands"
import { openDuckRegistry } from "../ducks/registry"
import { openDocumentStore } from "../storage/documents"
import { openSettings } from "../storage/settings"
import { registerDucks } from "./ducks"
import { createCore } from "../core"
import { resolvePaths } from "../storage/paths"
import { duckSpec, fakePages, quietLogger, scriptedEngine, tempProject, testHost } from "../testing"

async function workshop() {
  const documents = openDocumentStore({ engine: scriptedEngine() })
  const settings = openSettings(documents)
  const base = { description: "", tools: [], replay: "recorded" as const, promptSection: "" }
  const capabilities: Record<string, Capability> = {
    private: { ...base, id: "private", configSchema: z.object({ token: z.string() }) },
    missing: { ...base, id: "missing", configSchema: z.object({ confidential: z.string() }) },
    page: { ...base, id: "page", publicSettings: ["titles"],
      configSchema: z.object({ titles: z.object({ main: z.string().trim().optional() }), token: z.string() }) },
  }
  const registry = openDuckRegistry({ documents, capabilities })
  const commands = createCommandTable()
  registerDucks({ commands, registry, documents, settings, capabilities,
    rooms: { list: async () => [], channels: async () => [] }, session: { async run() { throw new Error("Unexpected routine") } },
  })
  const duckId = "reader"
  const stored = { token: "hidden", titles: { main: "Page", legacy: "hidden" } }
  await Promise.all([
    registry.save(duckForImport({ id: duckId, name: "Reader", instructions: "Review", capabilities: [{ id: "page", config: stored }] })),
    settings.update(current => ({ ...current, capabilityDefaults: { private: { token: "hidden" } } })),
  ])
  const invoke = (id: string, input: unknown) => commands.invoke(id, input, { surface: "tui", send() {}, async snapshot() {} })
  async function read() {
    const result = await invoke("duck.get", { duckId })
    if (!result.ok) throw new Error(result.error.message)
    return operations["duck.get"].output.parse(result.payload)!
  }
  const { spec, version } = await read()
  const save = (grants: unknown[], grantChanges?: string[]) => invoke("duck.save", {
    duckId, expectedVersion: version, spec: { ...spec, capabilities: grants }, grantChanges,
  })
  return { read, save, stored, registry, duckId, spec, invoke }
}

test("confirmed grants inherit private defaults and published edits preserve hidden siblings", async () => {
  const { read, save, spec, registry, duckId, invoke } = await workshop()
  expect(spec.capabilities).toEqual([{ id: "page", config: { titles: { main: "Page" } } }])
  const grants = [{ id: "page", config: { titles: { main: "  Notes  " } } }, { id: "private", config: {} }]
  expect(await save(grants, ["private"])).toEqual({ ok: true, payload: null })
  expect((await registry.get(duckId))?.capabilities).toEqual([
    { id: "page", config: { token: "hidden", titles: { main: "Notes", legacy: "hidden" } } },
    { id: "private", config: { token: "hidden" } },
  ])
  const next = await read()
  expect(JSON.stringify(next)).not.toContain("hidden")
  expect(await save(grants, ["private"])).toMatchObject({ ok: false, error: { code: "stale" } })
  expect(await invoke("duck.rollback", { duckId, version: 1, expectedVersion: 2 })).toMatchObject({ ok: false })
  expect(await invoke("duck.save", {
    duckId, spec: { ...next.spec, capabilities: next.spec.capabilities.slice(1) }, expectedVersion: 2, grantChanges: ["page"],
  })).toEqual({ ok: true, payload: null })
  expect((await registry.get(duckId))?.capabilities).toEqual([{ id: "private", config: { token: "hidden" } }])
})

test("grant edits reject unconfirmed, unknown, duplicate or private data without disclosing validation errors", async () => {
  const { save, spec, registry, duckId, stored } = await workshop()
  const page = spec.capabilities[0]
  const secret = { id: "private", config: {} }
  for (const result of await Promise.all([
    save([]), save([], ["private"]), save([page, secret]), save([page, page]),
    save([page, { id: "unknown", config: {} }], ["unknown"]),
    save([page, { id: "missing", config: {} }], ["missing"]),
    save([page, { id: "private", config: { token: "replacement" } }], ["private"]),
    save([{ id: "page", config: { titles: { legacy: "replacement" } } }]),
  ])) {
    expect(result.ok).toBe(false)
    expect(JSON.stringify(result)).not.toMatch(/hidden|confidential|replacement/)
  }
  expect((await registry.getVersioned(duckId))?.version).toBe(1)
  expect((await registry.get(duckId))?.capabilities).toEqual([{ id: "page", config: stored }])
})

test("the application loads protected ducks before serving CLI reads and keeps channel membership independent", async () => {
  const folder = tempProject()
  const host = testHost()
  const shipped = duckSpec({ id: "reader", origin: "installed" })
  const core = await createCore({
    storage: { host }, engine: scriptedEngine(), paths: resolvePaths(folder.root),
    bundledDucks: [shipped], token: "catalog", pages: fakePages(), secrets: memorySecrets(),
    appVersion: "1.0.0", log: quietLogger(),
  })
  const cli = core.commands.direct("cli")
  try {
    await core.load()
    const duckId = shipped.id
    const saved = { ok: true, payload: { spec: { ...shipped, bundled: true }, version: 1 } } as const
    expect(await cli.invoke("duck.get", { duckId })).toEqual(saved)
    expect(await cli.invoke("duck.get", { duckId: "unknown" })).toEqual({ ok: true, payload: null })
    expect(await cli.invoke("duck.get", { duckId: "reader@1" })).toEqual({ ok: true, payload: null })
    expect(await cli.invoke("duck.save", {
      duckId, expectedVersion: 1, spec: { ...shipped, enabled: false },
    })).toMatchObject({ ok: false, error: { code: "forbidden" } })
    const spec = duckForImport({ name: "Mine", instructions: "Summarize.", enabled: false }, "extra")
    expect(await cli.invoke("duck.save", { duckId: spec.id, spec, expectedVersion: 0 })).toEqual({ ok: true, payload: null })
    expect(await cli.invoke("duck.get", { duckId: spec.id })).toEqual({ ok: true, payload: { spec, version: 1 } })

    expect(await cli.invoke("room.create", { name: "Team" })).toMatchObject({ ok: true, payload: { duckIds: [duckId] } })
    const [room] = await core.rooms.list()
    const roomId = room!.id
    expect(await cli.invoke("room.roster.remove", { roomId, duckId })).toMatchObject({ ok: true, payload: { duckIds: [] } })
    expect(await cli.invoke("duck.get", { duckId })).toEqual(saved)
    expect(await cli.invoke("room.roster.add", { roomId, duckId })).toMatchObject({ ok: true, payload: { duckIds: [duckId] } })
    expect(await cli.invoke("room.roster.add", { roomId, duckId: spec.id }))
      .toMatchObject({ ok: true, payload: { duckIds: [duckId, spec.id] } })
  } finally {
    cli.close()
    core.close()
    await host.close()
    folder.done()
  }
})
