#!/usr/bin/env bun
import { readFile, writeFile } from "node:fs/promises"
import { resolve } from "node:path"
import { parseArgs } from "node:util"
import { TARGETS, assetUrl, cliFile, desktopFile, tagOf } from "../packages/contracts/src/distribution"
import { channelOf } from "../packages/contracts/src/version"

/** Where the flake reads what a release published. */
const SOURCES = resolve(import.meta.dir, "../packaging/nix/sources.json")

export interface NixSources {
  version: string
  /** By Nix system, such as `aarch64-linux`. */
  systems: Record<string, Record<"desktop" | "cli", { url: string; hash: string }>>
}

/**
 * The files of a release the Nix packages are built from, with the hash Nix checks each
 * download against. `sums` is the path of the release's published SHA256SUMS.
 */
export async function nixSources(sums: string, version: string): Promise<NixSources> {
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
  return { version, systems: Object.fromEntries(systems) }
}

if (import.meta.main) {
  const { positionals, values } = parseArgs({
    args: Bun.argv.slice(2),
    allowPositionals: true,
    options: { version: { type: "string" } },
  })
  const [sums] = positionals
  if (!sums || !values.version) throw new Error("Usage: nix-sources.ts --version <version> <SHA256SUMS>")
  const sources = await nixSources(resolve(sums), values.version)
  await writeFile(SOURCES, JSON.stringify(sources, null, 2) + "\n")
  console.log(`${SOURCES} for ${sources.version}: ${Object.keys(sources.systems).join(", ")}`)
}
