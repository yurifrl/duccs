import { type Channel, channelOf } from "./version"
import { z } from "zod"

/** The repository this app is built in. Its releases and its issues are both found from here. */
export const REPOSITORY = "https://github.com/yurifrl/duccs"

/**
 * Where this app is published and what each published file is called. A build names its outputs
 * from here, the feed lists them from here, and an installed copy finds the build that replaces
 * it from here, so the three cannot drift apart.
 */
const RELEASES = `${REPOSITORY}/releases`

/** The rolling release that every build of main replaces. */
export const NIGHTLY_TAG = "nightly"

/** The file in a release that names its build and lists its installers, in the shape Tauri's updater reads. */
export const FEED_FILE = "latest.json"

/**
 * The public half of the key every update is signed with. An installed copy accepts only what the
 * private half signed, and that half lives in the repository's secrets and nowhere in the source.
 */
export const UPDATE_PUBLIC_KEY =
  "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IEYxQjE0NTlGQTQ1MTA5MkUKUldRdUNWR2tuMFd4OFZjTHE5MVVxS2pkOVRwNHlEM0crMDBwVVBhVEZmTVVkQjU5M1NrUThEa1cK"

/** The release a build is published under. */
export function tagOf(version: string): string {
  return channelOf(version) === "nightly" ? NIGHTLY_TAG : `v${version}`
}

export function assetUrl(tag: string, file: string): string {
  return `${RELEASES}/download/${tag}/${file}`
}

/** Where a build looks for the one that replaces it. GitHub's `latest` never names a prerelease, so it is the newest release. */
export function feedUrl(channel: Channel): string {
  return channel === "nightly" ? assetUrl(NIGHTLY_TAG, FEED_FILE) : `${RELEASES}/latest/download/${FEED_FILE}`
}

/** Every platform a build is made for, under the name each tool gives it. */
export const TARGETS = [
  { id: "macos-arm64", platform: "darwin", arch: "arm64", rust: "aarch64-apple-darwin", bun: "bun-darwin-arm64", updater: "darwin-aarch64" },
  { id: "macos-x64", platform: "darwin", arch: "x64", rust: "x86_64-apple-darwin", bun: "bun-darwin-x64", updater: "darwin-x86_64" },
  { id: "linux-x64", platform: "linux", arch: "x64", rust: "x86_64-unknown-linux-gnu", bun: "bun-linux-x64", updater: "linux-x86_64" },
  { id: "linux-arm64", platform: "linux", arch: "arm64", rust: "aarch64-unknown-linux-gnu", bun: "bun-linux-arm64", updater: "linux-aarch64" },
  { id: "windows-x64", platform: "win32", arch: "x64", rust: "x86_64-pc-windows-msvc", bun: "bun-windows-x64", updater: "windows-x86_64" },
  { id: "windows-arm64", platform: "win32", arch: "arm64", rust: "aarch64-pc-windows-msvc", bun: "bun-windows-arm64", updater: "windows-aarch64" },
] as const

export type Target = (typeof TARGETS)[number]

export function targetOf(id: string): Target {
  const target = TARGETS.find(target => target.id === id)
  if (!target) throw new Error(`No build is made for ${id}. Choose one of ${TARGETS.map(({ id }) => id).join(", ")}.`)
  return target
}

/** The platform this process runs on. */
export function hostTarget(platform: string = process.platform, arch: string = process.arch): Target {
  const target = TARGETS.find(target => target.platform === platform && target.arch === arch)
  if (!target) throw new Error(`No build is made for ${platform} ${arch}`)
  return target
}

/**
 * The installers a desktop release holds. `suffix` ends the published file's name. `updates`
 * says whether an installed copy of that kind replaces itself with the file: a disk image is only
 * ever opened by a person, and the app inside it is replaced by the `app` archive.
 */
export const INSTALLERS = {
  app: { suffix: ".app.tar.gz", platform: "darwin", updates: true },
  dmg: { suffix: ".dmg", platform: "darwin", updates: false },
  appimage: { suffix: ".AppImage", platform: "linux", updates: true },
  deb: { suffix: ".deb", platform: "linux", updates: true },
  nsis: { suffix: "-setup.exe", platform: "win32", updates: true },
} as const

export type Installer = keyof typeof INSTALLERS

/** The installer the platform's own feed name points at, for a copy that cannot say which kind it is. */
const USUAL: Record<Target["platform"], Installer> = { darwin: "app", linux: "appimage", win32: "nsis" }

export function desktopFile(kind: Installer, target: Target): string {
  return `DUCCS-${target.id}${INSTALLERS[kind].suffix}`
}

export function cliFile(target: Target): string {
  return `ducc-${target.id}.tar.gz`
}

/** The names Tauri's updater looks an installer up by: its own kind first, then the platform alone. */
export function desktopKeys(kind: Installer, target: Target): string[] {
  if (!INSTALLERS[kind].updates) return []
  const own = `${target.updater}-${kind}`
  return USUAL[target.platform] === kind ? [own, target.updater] : [own]
}

/** The name the command line build of a platform is listed under. Tauri's updater never asks for it. */
export function cliKey(target: Target): string {
  return `cli-${target.id}`
}

const signed = z.strictObject({ url: z.url(), signature: z.string().min(1) })

export const UpdateFeedSchema = z.strictObject({
  version: z.string().min(1),
  notes: z.string(),
  pub_date: z.iso.datetime(),
  platforms: z.record(z.string(), signed),
})
export type UpdateFeed = z.infer<typeof UpdateFeedSchema>

/** What one build job hands to the job that publishes: each file it made, under every name the feed lists it by. */
export const FeedPartSchema = z.record(z.string(), z.strictObject({ file: z.string().min(1), signature: z.string().min(1) }))
export type FeedPart = z.infer<typeof FeedPartSchema>
