export const defaultLeader = "Ctrl+D"
export const leaders = [defaultLeader, "Ctrl+G", "Ctrl+X"] as const

/** Only the leader is a global chord. The next key is a plain character. */
export function shortcuts(leader: string = defaultLeader) {
  const shortcut = (key: string) => `${leader} ${key.toUpperCase()}`
  return {
    leader, shortcut,
    inviteShortcut: shortcut("i"),
    newRoomShortcut: shortcut("n"),
    paletteShortcut: shortcut("p"),
    commandHint: `${leader} shortcuts  F1 commands`,
  }
}

export type Shortcuts = ReturnType<typeof shortcuts>
