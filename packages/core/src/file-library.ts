import { randomUUID } from "node:crypto"

import {
  CommandError,
  type CommandPayloads,
  type DocumentEnvelope,
  type DocumentRetire,
  type DocumentWrite,
  type FileWriteReply,
  type LibraryFile,
  type WorkspaceBinding,
  checkVersion,
  documentBodySchema,
  libraryFile,
  libraryFileId,
  libraryPath,
  libraryWorkspaceFileId,
} from "@duck/contracts"

import { checkedEditorBytes } from "./files"
import type { DocumentStore } from "./storage/documents"

export type FileLibrary = ReturnType<typeof openFileLibrary>

const roomKey = (id: string) => ({ kind: "room" as const, id })
const metadata = (id: string) => ({ kind: "library-file" as const, id })
const content = (id: string) => ({ kind: "library-content" as const, id })
const records = (id: string, expectedVersion: number) => [{ ...metadata(id), expectedVersion }, content(id)]
const unlinked = () => new CommandError("forbidden", "This file is not linked to the channel.")

function requireRoom(room: DocumentEnvelope | undefined): void {
  if (!room) throw new CommandError("invalid", "This channel no longer exists.")
}

function textOf(document: DocumentEnvelope | undefined): string {
  if (!document) throw new CommandError("unavailable", "The saved file contents are unavailable.")
  return documentBodySchema("library-content").parse(document.body).text
}

function fileWrite({ id, name, roomIds }: Omit<LibraryFile, "version">): DocumentWrite {
  return { ...metadata(id), body: { id, name, roomIds } }
}

/** The public file revision advances in the same commit as a private text change or a link edit. */
function save(file: Omit<LibraryFile, "version">, text?: string) {
  const documents = [fileWrite(file)]
  if (text !== undefined) documents.push({ ...content(file.id), body: { text } })
  return {
    unit: { documents },
    committed: ([current]: readonly DocumentEnvelope[]) => libraryFile(current!),
  }
}

export function openFileLibrary(documents: DocumentStore) {
  async function list() {
    return (await documents.list("library-file")).map(libraryFile)
  }

  function create({ roomId, name }: CommandPayloads["library.create"]) {
    const id = randomUUID()
    return documents.mutate([roomKey(roomId), ...records(id, 0)], ([room]) => {
      requireRoom(room)
      return save({ id, name, roomIds: [roomId] }, "")
    })
  }

  function link({ id, roomId, expectedVersion, attached }: CommandPayloads["library.link"]) {
    const keys = [roomKey(roomId), { ...metadata(id), expectedVersion }]
    return documents.mutate<LibraryFile>(keys, ([room, doc]) => {
      requireRoom(room)
      if (!doc) throw unlinked()
      const file = libraryFile(doc)
      if (file.roomIds.includes(roomId) === attached) return { result: file }
      const roomIds = attached ? [...file.roomIds, roomId] : file.roomIds.filter((key) => key !== roomId)
      return save({ ...file, roomIds })
    })
  }

  // Each access holds this file's reservation. A room retirement must reserve every file it unlinks.
  async function linked(roomId: string, doc: DocumentEnvelope | undefined): Promise<LibraryFile> {
    if (!doc) throw unlinked()
    const file = libraryFile(doc)
    if (!file.roomIds.includes(roomId)) throw unlinked()
    requireRoom(await documents.read("room", roomId))
    return file
  }

  function read({ roomId, id }: CommandPayloads["library.read"]) {
    return documents.mutate([metadata(id), content(id)], async ([doc, body]) => ({
      result: { ...await linked(roomId, doc), text: textOf(body) },
    }))
  }

  function write({ roomId, id, expectedVersion, text }: CommandPayloads["library.write"]) {
    return documents.mutate<LibraryFile>(records(id, expectedVersion), async ([doc, body]) => {
      const file = await linked(roomId, doc)
      checkedEditorBytes(text, file.name)
      if (textOf(body) === text) return { result: file }
      return save(file, text)
    })
  }

  function remove({ id, expectedVersion }: CommandPayloads["library.delete"]) {
    return documents.mutate(records(id, expectedVersion), () => ({
      unit: { retires: [metadata(id), content(id)] }, result: null,
    }))
  }

  /** Hold the draft until the local writer has published and verified the complete new file. */
  function saveAs(
    { roomId, id, expectedVersion }: CommandPayloads["library.saveAs"],
    publish: (text: string) => Promise<FileWriteReply>,
  ) {
    return documents.mutate(records(id, expectedVersion), async ([doc, body]) => {
      const file = await linked(roomId, doc)
      if (file.roomIds.length > 1) {
        throw new CommandError("conflict", "Disconnect the other channels before moving this file to disk.")
      }
      const result = await publish(textOf(body))
      return { unit: { retires: [metadata(id), content(id)] }, result }
    })
  }

  // Enqueue validation and dispatch both check the exact link. A queued mention can
  // never pick up text autosaved after the person sent it.
  async function withMention<T>(
    roomId: string,
    path: string,
    resolve: (file: LibraryFile) => T | Promise<T>,
  ): Promise<T> {
    const id = libraryFileId(path)
    if (!id) throw unlinked()
    return documents.mutate([metadata(id)], async ([doc]) => {
      const file = await linked(roomId, doc)
      if (libraryPath(file) !== path) throw unlinked()
      return { result: await resolve(file) }
    })
  }

  function validateMention(roomId: string, path: string): Promise<number> {
    return withMention(roomId, path, (file) => file.version)
  }

  function mention(roomId: string, path: string, expectedVersion?: number) {
    return withMention(roomId, path, async ({ id, version }) => {
      if (expectedVersion !== undefined) checkVersion(expectedVersion, version)
      return { path, content: textOf(await documents.read("library-content", id)) }
    })
  }

  /** A file link grants a single editor target. Disconnecting it permanently revokes this binding. */
  async function bind(roomId: string, workspaceId: string, lifetime: AbortSignal): Promise<WorkspaceBinding> {
    const id = libraryWorkspaceFileId(workspaceId)
    if (!id || lifetime.aborted) throw unlinked()
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, lifetime])
    const release = () => controller.abort()
    const stale = () => new CommandError("stale", "The file is no longer attached.")
    const verify = async () => {
      if (signal.aborted) throw stale()
    }
    const sameFile = (doc: DocumentRetire) => doc.kind === "library-file" && doc.id === id
    const unsubscribe = documents.subscribe((changes, retires) => {
      if (retires.some((doc) => sameFile(doc) || (doc.kind === "room" && doc.id === roomId))) release()
      for (const doc of changes) {
        if (sameFile(doc) && !libraryFile(doc).roomIds.includes(roomId)) release()
      }
    })
    signal.addEventListener("abort", unsubscribe, { once: true })
    try {
      const file = await documents.mutate([metadata(id)], async ([doc]) => ({
        result: await linked(roomId, doc),
      }))
      await verify()
      return {
        signal, release, verify,
        async identify(relativePath) {
          if (signal.aborted || relativePath !== file.name) throw stale()
          return { absolute: libraryPath(file), fileId: workspaceId }
        },
      }
    } catch (error) {
      release()
      throw error
    }
  }

  /** Retire room documents and release links atomically. Confirmations apply only to a file
   * still at the reviewed version with no links outside the room being retired. */
  async function deleteRoom(
    roomId: string,
    roomDocuments: readonly DocumentRetire[],
    deleteFiles: CommandPayloads["room.delete"]["deleteFiles"] = [],
  ): Promise<void> {
    const confirmed = new Map(deleteFiles.map(({ id, version }) => [id, version]))
    const attached = async () => (await list()).filter((file) => file.roomIds.includes(roomId))
    let files = await attached()
    for (;;) {
      const reserved = new Set(files.map((file) => file.id))
      const keys = [
        roomKey(roomId), ...roomDocuments,
        ...files.map(({ id }) => metadata(id)),
        ...files.filter(({ id }) => confirmed.has(id)).map(({ id }) => content(id)),
      ]
      const retry = await documents.mutate<LibraryFile[] | undefined>(keys, async ([room]) => {
        requireRoom(room)
        // A create or attach may have won before we acquired the room. Both operations
        // reserve the room too, so the set cannot grow again until this commit settles.
        const current = await attached()
        if (current.some((file) => !reserved.has(file.id))) return { result: current }
        const retires = [...roomDocuments, roomKey(roomId)]
        const writes: DocumentWrite[] = []
        for (const file of current) {
          const roomIds = file.roomIds.filter((id) => id !== roomId)
          if (roomIds.length === 0 && confirmed.get(file.id) === file.version) {
            retires.push(metadata(file.id), content(file.id))
          } else {
            writes.push(fileWrite({ ...file, roomIds }))
          }
        }
        return { unit: { documents: writes, retires }, result: undefined }
      })
      if (!retry) return
      files = retry
    }
  }

  return { list, create, link, read, write, remove, saveAs, validateMention, mention, bind, deleteRoom }
}
