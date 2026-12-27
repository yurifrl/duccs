import { expect, test } from "bun:test"

import { duckForImport, memorySecrets } from "@duck/contracts"
import { createCore } from "../core"
import { resolvePaths } from "../storage/paths"
import { duckSpec, fakePages, quietLogger, scriptedEngine, tempProject, testHost } from "../testing"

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
