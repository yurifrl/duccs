#!/usr/bin/env bun
import { existsSync } from "node:fs"
import { readFile, rm, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import {
  FEED_FILE, FeedPartSchema, type UpdateFeed, UpdateFeedSchema, assetUrl, tagOf,
} from "../packages/contracts/src/distribution"

/**
 * Every build job leaves its installers and the part of the feed that lists them. This joins the
 * parts into the one file an installed copy reads, pointing each entry at where the release
 * serves that file. A name listed twice, or a file that is not there, stops the release: a feed
 * that sends one platform to a missing or a wrong file breaks updates for everyone on it.
 */
export async function writeFeed(dir: string, version: string, notes: string, at: Date): Promise<UpdateFeed> {
  const tag = tagOf(version)
  const platforms: UpdateFeed["platforms"] = {}
  const parts = (await Array.fromAsync(new Bun.Glob("feed-*.json").scan({ cwd: dir }))).sort()
  if (!parts.length) throw new Error(`No build left its part of the feed in ${dir}`)
  for (const name of parts) {
    const part = FeedPartSchema.parse(JSON.parse(await readFile(join(dir, name), "utf8")))
    for (const [key, { file, signature }] of Object.entries(part)) {
      if (key in platforms) throw new Error(`${key} is listed twice, the second time in ${name}`)
      if (!existsSync(join(dir, file))) throw new Error(`${name} lists ${file}, which is not in ${dir}`)
      platforms[key] = { url: assetUrl(tag, file), signature }
    }
  }
  const feed = UpdateFeedSchema.parse({ version, notes, pub_date: at.toISOString(), platforms })
  await writeFile(join(dir, FEED_FILE), JSON.stringify(feed, null, 2) + "\n")
  await Promise.all(parts.map(name => rm(join(dir, name))))
  return feed
}

if (import.meta.main) {
  const { positionals, values } = parseArgs({
    args: Bun.argv.slice(2),
    allowPositionals: true,
    options: { version: { type: "string" }, notes: { type: "string" } },
  })
  const [dir] = positionals
  if (!dir || !values.version || !values.notes) {
    throw new Error("Usage: update-feed.ts --version <version> --notes <file> <folder>")
  }
  const feed = await writeFeed(resolve(dir), values.version, await readFile(values.notes, "utf8"), new Date())
  console.log(`${FEED_FILE} for ${feed.version}: ${Object.keys(feed.platforms).join(", ")}`)
}
