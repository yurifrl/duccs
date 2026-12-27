import type { CommandTable } from "../client/commands"
import type { FileLibrary } from "../file-library"

/** Only the local workspace owner can register library.saveAs. */
export function registerLibrary({ commands, library }: { commands: CommandTable; library: FileLibrary }): void {
  commands.on("library.list", async () => ({ files: await library.list() }))
  commands.on("library.create", library.create)
  commands.on("library.read", library.read)
  commands.on("library.write", library.write)
  commands.on("library.link", library.link)
  commands.on("library.delete", library.remove)
}
