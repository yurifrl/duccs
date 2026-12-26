import {
  type AccessPort, type BrowserSender, CODING_LIMITS, CODING_VERSION, type CodingAction,
  type CodingConnect, type CodingEvidence, codingActions, CommandError, type MessageContextPort,
  type WorkspaceBinding,
} from "@duck/contracts"

export interface Attachment extends CodingConnect {
  id: string
  sender: BrowserSender
  link: WorkspaceBinding
  logEpoch: number
}

export async function checkFile(link: WorkspaceBinding, file: Pick<CodingEvidence, "path" | "fileId">) {
  const current = await link.identify(file.path).catch(() => undefined)
  if (!current || current.fileId !== file.fileId || link.signal.aborted) {
    throw new CommandError("stale", "The captured file is no longer linked.")
  }
  return current.absolute
}

/** Each target is local to its authenticated connection, even with another view on the same project. */
export function createAttachments(access: AccessPort, messages: MessageContextPort, detach: (id: string) => void) {
  const sessions = new Map<string, Attachment>()
  const connecting = new Map<string, symbol>()

  async function connect(sender: BrowserSender, input: CodingConnect) {
    if (input.version !== CODING_VERSION) throw new CommandError("upgrade_required", "Update the coding view.")
    const { roomId, workspaceId } = input
    const key = JSON.stringify([sender.id, roomId, workspaceId])
    const attempt = Symbol()
    connecting.set(key, attempt)
    let binding: WorkspaceBinding | undefined
    try {
      const link = binding = await access.bind(roomId, workspaceId, sender.signal)
      const [logEpoch] = await Promise.all([messages.logEpoch(roomId), link.identify(input.target.entry)])
      if (connecting.get(key) !== attempt) throw new CommandError("stale", "Another project selection took precedence.")
      if (link.signal.aborted) throw new CommandError("unavailable", "The project has closed.")
      const id = crypto.randomUUID()
      const actions: CodingAction[] = codingActions.filter((action) => input.actions.includes(action))
      for (const previous of sessions.values()) {
        if (previous.roomId === roomId && previous.workspaceId === workspaceId && previous.sender.id === sender.id) {
          previous.link.release()
        }
      }
      sessions.set(id, { ...input, actions, id, sender, link, logEpoch })
      link.signal.addEventListener("abort", () => {
        sessions.delete(id)
        detach(id)
      }, { once: true })
      return { attachmentId: id, actions, limits: { ...CODING_LIMITS }, logEpoch }
    } catch (error) {
      binding?.release()
      if (error instanceof CommandError) throw error
      throw new CommandError("forbidden", "The target must be in the linked project.")
    } finally {
      if (connecting.get(key) === attempt) connecting.delete(key)
    }
  }

  function owned(sender: BrowserSender, id: string) {
    const session = sessions.get(id)
    if (!session || session.link.signal.aborted) throw new CommandError("expired", "Project no longer attached.")
    if (sender.id !== session.sender.id || sender.signal.aborted) throw new CommandError("forbidden", "Wrong window.")
    return session
  }

  function clear(roomId: string, epoch: number) {
    for (const session of sessions.values()) {
      if (session.roomId === roomId && session.logEpoch !== epoch) session.link.release()
    }
  }

  return { connect, owned, clear }
}
