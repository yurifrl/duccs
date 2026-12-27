/** Only the leader is a global chord. The next key is a plain character. */
export const leader = "Ctrl+X"
export const shortcut = (key: string) => `${leader} ${key.toUpperCase()}`
export const inviteShortcut = shortcut("i")
export const newRoomShortcut = shortcut("n")
export const paletteShortcut = shortcut("p")
export const commandHint = `${leader} shortcuts  F1 commands`
