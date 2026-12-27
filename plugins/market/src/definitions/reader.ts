import { readFileSync } from "node:fs"
import { basename, extname, join } from "node:path"

import { type DuckSpec, MarketBlockSchema, type MarketEntry, type MarketEntryKind } from "@duck/contracts"

import type { InstallHost } from "../install"
import { duckReader } from "./duck"
import { issue } from "./issue"

/**
 * A definition file (§9): one YAML file that describes one thing a person can add to the app.
 * The file says what it is with `kind` (a duck when it says nothing), may say `addOnFirstStart`,
 * and may carry a `market` block with what its marketplace card shows; everything else is the
 * thing itself, and is read by the reader of its kind.
 *
 * Readers are the extension point. A new kind of definition — a skill, a channel template — is
 * one reader added to `READERS`; the folder source, the marketplace and the settings page learn
 * nothing new.
 */

/** What a reader makes of one file: the row the marketplace lists, and how it is installed. */
export interface Definition {
  entry: MarketEntry
  /**
   * Whether the file asks to be added for the person the first time the app sees it, instead of
   * waiting in the marketplace for them to add it (§9). The file says so with `addOnFirstStart`.
   */
  addOnFirstStart: boolean
  /** The name the host knows the installed thing by: a duck's id, a skill's folder. */
  installs: string
  /**
   * The document the definition installs, when its kind is one document a person can read: a
   * duck's spec (§9). The marketplace shows it before anything is added.
   */
  spec?: DuckSpec
  install(host: InstallHost, expectedVersion?: number): Promise<void>
}

/** What a reader is handed: the file's own fields, and what the folder source knows about it. */
export interface DefinitionFile {
  /** The absolute path, so a refusal can name the file. */
  path: string
  /** The file's name without its extension: the id of a definition that names none. */
  stem: string
  /** The fields of the thing itself, with `kind` and `market` already taken off. */
  body: Record<string, unknown>
  /** The row fields every kind shares, filled from the `market` block and the file. */
  row: Pick<MarketEntry, "tagline" | "author" | "license" | "tags" | "source" | "tier">
}

export interface DefinitionReader {
  kind: MarketEntryKind
  read(file: DefinitionFile): Omit<Definition, "addOnFirstStart">
}

/** Every kind of definition this build reads, by the `kind` a file states. */
export const READERS: Readonly<Record<string, DefinitionReader>> = {
  [duckReader.kind]: duckReader,
}

/** The kind a file is when it states none. */
const DEFAULT_KIND = duckReader.kind

/** The extensions a definition file may have. */
export const DEFINITION_GLOB = "**/*.{yaml,yml}"

/** Keep the installation and marketplace in the same deterministic file order. */
export function definitionFiles(folder: string) {
  return [...new Bun.Glob(DEFINITION_GLOB).scanSync({ cwd: folder })].sort().map(file => join(folder, file))
}

/** Only the release's own first-start definitions belong to the installation. */
export function bundledDucks(pluginsRoot: string): DuckSpec[] {
  const folder = join(pluginsRoot, "market", "definitions")
  return definitionFiles(folder).flatMap(file => {
    const definition = readDefinition(file)
    return definition.addOnFirstStart && definition.spec ? [definition.spec] : []
  })
}

/** Reads one definition file, or throws the one line that says what is wrong with it. */
export function readDefinition(path: string): Definition {
  const text = readFileSync(path, "utf8")
  let parsed: unknown
  try {
    parsed = Bun.YAML.parse(text)
  } catch (error) {
    throw new Error(`${path} is not YAML: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`${path} does not describe one thing: its top level is not a set of fields`)
  }
  const {
    kind = DEFAULT_KIND,
    market,
    addOnFirstStart = false,
    ...body
  } = parsed as Record<string, unknown>
  if (typeof addOnFirstStart !== "boolean") {
    throw new Error(`${path}: addOnFirstStart is true or false`)
  }
  const reader = typeof kind === "string" ? READERS[kind] : undefined
  if (reader === undefined) {
    throw new Error(
      `${path} is a "${String(kind)}", which this build cannot read; it reads ${Object.keys(READERS).join(", ")}`,
    )
  }
  const card = MarketBlockSchema.safeParse(market ?? {})
  if (!card.success) {
    throw new Error(`${path}: market.${issue(card.error)}`)
  }
  const definition = reader.read({
    path,
    stem: basename(path, extname(path)),
    body,
    row: {
      tagline: card.data.tagline ?? "",
      author: card.data.author ?? "",
      license: card.data.license ?? "",
      tags: card.data.tags ?? [],
      // A file is its own source: the path, pinned by the hash of what it says now.
      source: { git: path, ref: new Bun.CryptoHasher("sha256").update(text).digest("hex").slice(0, 12) },
      tier: "community",
    },
  })
  return { ...definition, addOnFirstStart }
}
