import { expect, test } from "bun:test"
import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { LibraryFileSchema, WorkspaceSchema, libraryPath, memorySecrets } from "@duck/contracts"

import { createCore } from "../core"
import { resolvePaths } from "../storage/paths"
import { fakePages, quietLogger, scriptedEngine, tempProject, testHost, testSocket, waitFor } from "../testing"

const client = { send() {}, async snapshot() {} }

test("library operations publish only metadata and export through the channel's guarded disk writer", async () => {
  const folder = tempProject()
  const host = testHost()
  const token = "files-library"
  const core = await createCore({
    storage: { host }, engine: scriptedEngine(), token, pages: fakePages(), secrets: memorySecrets(),
    paths: resolvePaths(join(folder.root, ".data")), appVersion: "1.0.0", log: quietLogger(),
  })
  try {
    const commands = core.commands
    const { id: roomId } = await core.rooms.create({ name: "drafts" })
    const { id: other } = await core.rooms.create({ name: "unrelated" })
    const draft = LibraryFileSchema.parse((await commands.handle("library.create", {
      roomId, name: "hello.c",
    }, client)).payload)
    const id = draft.id
    const text = "only the explicit reader should see this text"
    const file = LibraryFileSchema.parse((await commands.handle("library.write", {
      roomId, id, expectedVersion: draft.version, text,
    }, client)).payload)
    const socket = testSocket()
    const session = core.clients.attach(socket)
    session.receive(JSON.stringify({ v: 1, type: "auth", payload: { token } }))
    await waitFor(() => socket.frames.length === 1, "file metadata snapshot")
    expect(socket.frames[0]?.payload).toMatchObject({ storageMode: "local" })
    expect(JSON.stringify(socket.frames)).toContain("library-file")
    const saved = LibraryFileSchema.parse((await commands.handle("library.write", {
      roomId, id, expectedVersion: file.version, text: text + "!",
    }, client)).payload)
    expect(socket.frames.at(-1)).toMatchObject({
      type: "patch", payload: { changes: [{ kind: "library-file", id, version: saved.version }] },
    })
    expect(await core.roomLog.messages(roomId)).toEqual([])
    expect((await core.watch.state(roomId)).files).toEqual([])
    expect((await commands.handle("library.read", { roomId, id }, client)).payload).toMatchObject({ text: text + "!" })
    await expect(commands.handle("library.read", { roomId: other, id }, client)).rejects.toMatchObject({ code: "forbidden" })
    await expect(commands.handle("library.read", { roomId, id }, { ...client, surface: "cli" }))
      .rejects.toMatchObject({ code: "refused" })

    const draftKey = { roomId, id, expectedVersion: saved.version }
    const exportTo = (path: string) => commands.handle("library.saveAs", { ...draftKey, path }, client)
    const destination = join(folder.root, "hello.c")
    await expect(exportTo(destination)).rejects.toThrow()
    const workspace = WorkspaceSchema.parse((await commands.handle("workspace.open", {
      roomId, path: folder.root,
    }, client)).payload)
    const existing = join(workspace.root, "keep.c")
    await writeFile(existing, "original")
    await expect(exportTo(existing)).rejects.toThrow()
    expect(await readFile(existing, "utf8")).toBe("original")
    expect((await commands.handle("library.list", {}, client)).payload).toEqual({ files: [saved] })

    const path = join(workspace.root, file.name)
    expect((await exportTo(path)).payload).toEqual({ path, bytes: Buffer.byteLength(text + "!") })
    expect(await readFile(path, "utf8")).toBe(text + "!")
    expect((await commands.handle("library.list", {}, client)).payload).toEqual({ files: [] })
    expect(await core.documents.read("library-content", id)).toBeUndefined()
    expect(JSON.stringify(socket.frames)).not.toContain("library-content")
    expect(JSON.stringify(socket.frames)).not.toContain(text)
    await expect(commands.handle("message.post", { roomId, text: "old", refs: [
      { kind: "file", id: libraryPath(saved) },
    ] }, client)).rejects.toMatchObject({ code: "forbidden" })
    await commands.handle("room.delete", { roomId }, client)
    expect(await readFile(path, "utf8")).toBe(text + "!")
  } finally {
    core.close()
    await host.close()
    folder.done()
  }
})
