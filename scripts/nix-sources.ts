#!/usr/bin/env bun
import { readFile, writeFile } from "node:fs/promises"
import { resolve } from "node:path"
import { parseArgs } from "node:util"
import { TARGETS, assetUrl, cliFile, desktopFile, tagOf } from "../packages/contracts/src/distribution"
import { channelOf } from "../packages/contracts/src/version"

/** Where the flake reads what a release published, from the repository's root. */
export const SOURCES_PATH = "packaging/nix/sources.json"
const SOURCES = resolve(import.meta.dir, "..", SOURCES_PATH)

export interface NixSources {
  version: string
  /** The commit the release was built from. The release's tag ends up one commit past it. */
  commit: string
  /** By Nix system, such as `aarch64-linux`. */
  systems: Record<string, Record<"desktop" | "cli", { url: string; hash: string }>>
}

/**
 * The files of a release the Nix packages are built from, with the hash Nix checks each
 * download against. `sums` is the path of the release's published SHA256SUMS.
 */
export async function nixSources(sums: string, version: string, commit: string): Promise<NixSources> {
  // The nightly release replaces its files, so a hash of one is wrong by the next push.
  if (channelOf(version) === "nightly") throw new Error(`${version} is a nightly. Nix packages a numbered release.`)
  const tag = tagOf(version)
  // A line of sha256sum: the hex digest, two spaces (or a space and `*`), the file's name.
  const digests = new Map((await readFile(sums, "utf8")).split("\n").flatMap(line => {
    const [, hex, file] = /^([0-9a-f]{64}) [ *](.+)$/.exec(line) ?? []
    return hex && file ? [[file, hex] as const] : []
  }))

  function published(file: string) {
    const hex = digests.get(file)
    if (!hex) throw new Error(`${file} is not in ${sums}`)
    return { url: assetUrl(tag, file), hash: `sha256-${Buffer.from(hex, "hex").toString("base64")}` }
  }

  const systems = TARGETS.filter(target => target.platform === "linux").map(target => {
    const desktop = published(desktopFile("deb", target))
    const cli = published(cliFile(target))
    // Nix names a system by the processor the Rust triple starts with, and the platform.
    return [`${target.rust.split("-")[0]}-${target.platform}`, { desktop, cli }] as const
  })
  return { version, commit, systems: Object.fromEntries(systems) }
}

/**
 * The commit release `version` was built from, as the contents of a sources file record it. Nothing
 * when the file is another release's, as in a tag that does not carry its own sources yet.
 */
export function sourceCommit(sources: unknown, version: string): string | undefined {
  const recorded = sources as Partial<NixSources> | null | undefined
  return recorded?.version === version ? recorded.commit : undefined
}

if (import.meta.main) {
  const { positionals, values } = parseArgs({
    args: Bun.argv.slice(2),
    allowPositionals: true,
    options: { version: { type: "string" }, commit: { type: "string" }, "source-of": { type: "string" } },
  })
  const [file] = positionals
  const asked = values["source-of"]
  if (asked) {
    // A tag made before its release has no sources file, or an older release's.
    const recorded = Bun.file(file ?? SOURCES)
    const commit = sourceCommit((await recorded.exists()) ? await recorded.json() : undefined, asked)
    if (commit) console.log(commit)
  } else {
    if (!file || !values.version || !values.commit)
      throw new Error("Usage: nix-sources.ts --version <version> --commit <sha> <SHA256SUMS> | --source-of <version> [file]")
    const sources = await nixSources(resolve(file), values.version, values.commit)
    await writeFile(SOURCES, JSON.stringify(sources, null, 2) + "\n")
    console.log(`${SOURCES} for ${sources.version}: ${Object.keys(sources.systems).join(", ")}`)
  }
}
