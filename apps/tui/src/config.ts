import { lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, sep } from "node:path"
import { isMap, parseDocument } from "yaml"
import { defaults, parsePreferences, preferenceKeys, type TuiConfig } from "./preferences"

function read(file: string) {
  if (!lstatSync(file, { throwIfNoEntry: false })) return undefined
  // Follow existing dotfile links, but never replace a broken link or open a device or pipe.
  if (!statSync(file).isFile()) throw new Error("Expected a regular file")
  return readFileSync(file, "utf8")
}

/** Only decode the tui mapping. Leave the rest of this document, including comments, in YAML form. */
function documentFor(source: string | undefined) {
  const document = parseDocument(source ?? "")
  if (document.errors.length || document.warnings.length || (document.contents !== null && !isMap(document.contents))) {
    throw new Error("Invalid configuration document")
  }
  const section = document.get("tui", true)
  if (section !== undefined && !isMap(section)) throw new Error("Expected a tui mapping")
  return { document, section }
}

/** One terminal's last good settings and the file revision they came from. */
export class Preferences {
  private revision?: string
  private legacyRevision?: string
  private config = defaults
  warning = ""

  constructor(readonly file: string, private readonly legacyFile?: string) { this.reload() }

  get current() { return this.config }

  get displayPath() {
    const home = homedir()
    return this.file.startsWith(home + sep) ? `~${this.file.slice(home.length)}` : this.file
  }

  reload() {
    try {
      const source = read(this.file)
      const { section } = documentFor(source)
      const legacy = !section && this.legacyFile ? read(this.legacyFile) : undefined
      this.config = section ? parsePreferences(section.toJSON())
        : legacy === undefined ? defaults : parsePreferences(JSON.parse(legacy))
      this.revision = source
      this.legacyRevision = legacy
      this.warning = ""
    } catch {
      this.warning = "Cannot load config.yaml · check the file, then press r in TUI preferences"
    }
  }

  save(next: TuiConfig): string | undefined {
    if (this.warning) return this.warning
    try {
      const normalized = parsePreferences(next)
      if (read(this.file) !== this.revision) return "config.yaml changed · r reload before saving"
      const { document, section } = documentFor(this.revision)
      if (!section) {
        if (this.legacyFile && read(this.legacyFile) !== this.legacyRevision) return "tui.json changed · r reload before saving"
        document.set("tui", normalized)
      } else {
        for (const key of preferenceKeys) section.set(key, normalized[key])
      }
      const contents = document.toString({ lineWidth: 0 })
      // Preserve links to a dotfiles checkout. Rename only a complete file on the same volume.
      const target = this.revision === undefined ? this.file : realpathSync(this.file)
      mkdirSync(dirname(target), { recursive: true, mode: 0o700 })
      const temp = `${target}.${crypto.randomUUID()}.tmp`
      try {
        writeFileSync(temp, contents, { flag: "wx", mode: 0o600 })
        renameSync(temp, target)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
          try { unlinkSync(temp) } catch { /* Creation may have failed. */ }
        }
        throw error
      }
      this.config = normalized
      this.revision = contents
      this.legacyRevision = undefined
    } catch {
      return "Could not save config.yaml · check the file and folder permissions"
    }
  }
}
