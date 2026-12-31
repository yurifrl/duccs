import {
  CommandError, libraryFileId, type Message, type MessageRef, type StorageMode,
} from "@duck/contracts"
import type { FileLibrary } from "../file-library"
import type { WatchStore } from "./watch"

/** The composer sends identities. A new post pins the revisions it shared. A retry
 * keeps its receipt, even after the files have been edited or disconnected. */
export function fileMentions(library: FileLibrary, mode: StorageMode) {
  async function pin(roomId: string, refs: MessageRef[]) {
    const versions = new Map<string, Promise<number>>()
    return Promise.all(refs.map(async ref => {
      if (ref.kind !== "file") return ref
      if (!libraryFileId(ref.id)) {
        if (mode === "local") return ref
        throw new CommandError("forbidden", "Mention a file linked to this channel.")
      }
      const version = versions.get(ref.id) ?? library.validateMention(roomId, ref.id)
      versions.set(ref.id, version)
      return { ...ref, version: await version }
    }))
  }

  /** Re-check the live link after dequeue. An edit must never share newer text with an earlier message. */
  async function read(message: Message, omitPath?: string) {
    const files = new Map<string, number>()
    for (const ref of message.refs ?? []) {
      if (ref.kind === "file" && ref.version !== undefined && ref.id !== omitPath) {
        files.set(ref.id, ref.version)
      }
    }
    return Promise.all([...files].map(([path, version]) => library.mention(message.roomId, path, version)))
  }

  return { pin, read }
}

/** Production supplies context exclusively through explicit mentions. It has no
 * ambient file state, change history, callbacks, or background task. */
export function openMentionWatch(): WatchStore {
  const refuse = async (): Promise<never> => {
    throw new CommandError("forbidden", "File watches are local only. Mention a linked file instead.")
  }
  const get = async (roomId: string) => ({ roomId, paths: [] })
  return {
    get,
    scope: async roomId => ({ roomId, watch: await get(roomId) }),
    tree: async roomId => ({ roomId, entries: [] }),
    lists: async () => [],
    state: async () => ({ files: [] }),
    changesSince: async () => [],
    changes: async () => [],
    change: async () => undefined,
    remove: async () => {},
    pruneChanges: async () => 0,
    onListsChanged: () => () => {},
    setList: refuse,
    removeEntry: refuse,
    saveState: refuse,
    openCard: refuse,
    settleCard: refuse,
    noteDigest: refuse,
    report(_context, error) { throw error },
  }
}
