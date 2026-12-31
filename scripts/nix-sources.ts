#!/usr/bin/env bun
import { writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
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
 * download against. `dir` holds those files as the release publishes them.
 */
export async function nixSources(dir: string, version: string): Promise<NixSources> {
  // The nightly release replaces its files, so a hash of one is wrong by the next push.
  if (channelOf(version) === "nightly") throw new Error(`${version} is a nightly. Nix packages a numbered release.`)
  const tag = tagOf(version)

  async function published(file: string) {
    const built = Bun.file(join(dir, file))
    if (!await built.exists()) throw new Error(`${file} is not in ${dir}`)
    const hash = new Bun.CryptoHasher("sha256")
    for await (const chunk of built.stream()) hash.update(chunk)
    return { url: assetUrl(tag, file), hash: `sha256-${hash.digest("base64")}` }
  }

  const systems = await Promise.all(TARGETS.filter(target => target.platform === "linux").map(async target => {
    const [desktop, cli] = await Promise.all([published(desktopFile("deb", target)), published(cliFile(target))])
    // Nix names a system by the processor the Rust triple starts with, and the platform.
    return [`${target.rust.split("-")[0]}-${target.platform}`, { desktop, cli }] as const
  }))
  return { version, systems: Object.fromEntries(systems) }
}

if (import.meta.main) {
  const { positionals, values } = parseArgs({
    args: Bun.argv.slice(2),
    allowPositionals: true,
    options: { version: { type: "string" } },
  })
  const [dir] = positionals
  if (!dir || !values.version) throw new Error("Usage: nix-sources.ts --version <version> <folder>")
  const sources = await nixSources(resolve(dir), values.version)
  await writeFile(SOURCES, JSON.stringify(sources, null, 2) + "\n")
  console.log(`${SOURCES} for ${sources.version}: ${Object.keys(sources.systems).join(", ")}`)
}
