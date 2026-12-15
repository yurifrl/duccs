import { randomBytes } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"

import {
  type ChangeCursor,
  ChangeCursorSchema,
  type SecretStore,
  type Settings,
} from "@duck/contracts"
import { readSettingsFile } from "@duck/contracts/settings-file"
import { type Core, createCore, createLogger, type Logger, resolvePaths, scopedLog } from "@duck/core"
import {
  createEngine,
  createModelCatalog,
  type EngineHandle,
  type EngineModels,
  engineProviders,
  openEngineStorage,
  reactionModel,
} from "@duck/engine-pi"
import { createWebHost, type WebHost } from "@duck/plugin-web-host"

import { keychainSecrets } from "./keychain"

/**
 * The composition root (§1, §12): it opens the one database, builds the engine
 * and the model catalog, hands both to the core together with the page server
 * the web host serves, loads the bundled plugins, and prints the one line that
 * says where the app is. Everything the core cannot read for itself — paths,
 * environment, settings — is decided here.
 */

/** The repo this build was started from, where the bundled plugins and the web build live. */
export function repoRoot(): string {
  return resolve(import.meta.dir, "../../..")
}

/**
 * The build's version (§2): the one the root `package.json` declares, read once here — in the
 * checkout, and in the bundle the desktop shell carries, which is laid out the same way — so a
 * plugin's `appVersion` is compared against a version someone actually bumped. A plugin whose
 * `appVersion` this does not satisfy is refused.
 */
export const APP_VERSION = versionAt(repoRoot())

/** The version one `package.json` declares; a version is the app's own name for itself, so it must say one. */
function versionAt(root: string): string {
  const file = join(root, "package.json")
  const parsed: unknown = JSON.parse(readFileSync(file, "utf8"))
  const version =
    typeof parsed === "object" && parsed !== null && "version" in parsed ? parsed.version : undefined
  if (typeof version !== "string" || version.length === 0) {
    throw new Error(`${file} declares no version, and the plugin gate compares against it`)
  }
  return version
}

/** How hard the default model thinks when neither the settings nor the duck say (§3). */
export const DEFAULT_THINKING = "medium" as const

/**
 * Settings written before the config folder existed sat in the data folder. They move once, the
 * first time the app starts with a config folder that has none, and are never read from the old
 * place again (§11).
 */
function adoptOldSettings(dataDir: string, settingsFile: string): void {
  const old = join(dataDir, "settings.json")
  if (old === settingsFile || existsSync(settingsFile) || !existsSync(old)) return
  mkdirSync(dirname(settingsFile), { recursive: true })
  renameSync(old, settingsFile)
}

/**
 * The default duck model (§11): the settings' one when they name it, else the
 * first model of the engine's reaction chain whose provider has a key here.
 * Both carry a thinking level, so a duck that names a model without one still
 * runs at a level the app chose instead of the provider's default (§3).
 */
export async function defaultModel(
  models: EngineModels,
  settings: Settings,
): Promise<Settings["defaultModel"]> {
  const named = settings.defaultModel
  if (named !== undefined) {
    return named.thinking === undefined ? { ...named, thinking: DEFAULT_THINKING } : named
  }
  try {
    return await reactionModel(models)
  } catch {
    // No provider has a key: the duck sheet says so, and a turn that needs a
    // model refuses with its own line instead of the app dying at start (§11).
    return undefined
  }
}

export interface StartOptions {
  /** The data folder the app runs on, as `resolveDataDir` decided it (§12). */
  dataDir: string
  /** The config folder, as `resolveConfigDir` decided it; the data folder when left out (§11). */
  configDir?: string
  /** A catalog the caller built; the tests hand in the engine's scripted provider (§5). */
  models?: EngineModels
  /** The key store the app runs on; the platform's own unless a test hands one in (§11). */
  secrets?: SecretStore
  /** Settings to use instead of the data folder's file (§11). */
  settings?: Settings
  log?: Logger
}

export interface Running {
  readonly core: Core
  readonly engine: EngineHandle
  readonly host: WebHost
  /** The line the app prints: the loopback address with the token already in it (§11). */
  readonly url: string
  readonly token: string
  /** Closes the socket, releases the folder lock and closes the engine (§5, §12). */
  stop(): Promise<void>
}

/** The file that remembers when the app last ran, so a restart knows how long it was away (§4). */
function lastOpen(dataDir: string): { file: string; at: number | undefined } {
  const file = join(dataDir, "last-open")
  if (!existsSync(file)) return { file, at: undefined }
  const at = Number(readFileSync(file, "utf8").trim())
  return { file, at: Number.isFinite(at) ? at : undefined }
}

/**
 * Starts everything on one data folder (§1): the database first, then the engine,
 * the page server, the core, the web host, the plugins. The lock is taken by the
 * core, so a second process on the same data folder is refused before the socket
 * ever listens.
 */
export async function start(options: StartOptions): Promise<Running> {
  const log = options.log ?? createLogger()
  const paths = resolvePaths(options.dataDir, options.configDir)
  adoptOldSettings(paths.dataDir, paths.settingsFile)
  const settings = options.settings ?? readSettingsFile(paths.settingsFile)
  const secrets = options.secrets ?? keychainSecrets()
  const models = options.models ?? createModelCatalog(secrets, scopedLog(log, "engine"))

  const token = randomBytes(24).toString("hex")
  const storage = await openEngineStorage(paths.database)
  const engine = await createEngine({
    storage,
    models,
    report: (report) =>
      // An Error has no fields of its own to serialize, so its text is what is logged.
      log.warn("engine", "engine report", {
        kind: report.kind,
        error: report.error instanceof Error ? (report.error.stack ?? report.error.message) : report.error,
      }),
  })

  let core: Core | undefined
  const host = createWebHost({
    appDist: join(repoRoot(), "apps", "web", "dist"),
    pubDir: join(paths.dataDir, "pub"),
    pluginFolders: () =>
      core === undefined ? [] : core.plugins.plugins().map((p) => ({ id: p.id, dir: p.dir })),
    log,
  })

  try {
    core = await createCore({
      storage,
      engine,
      paths,
      token,
      pages: host.pages,
      secrets,
      appVersion: APP_VERSION,
      settings: { ...settings, defaultModel: await defaultModel(models, settings) },
      bundledPluginsDir: join(repoRoot(), "plugins"),
      providers: [engineProviders(models)],
      log,
    })
  } catch (error) {
    host.close()
    await engine.close()
    throw error
  }
  const running = core

  host.listen({ attach: (socket) => running.clients.attach(socket) })

  const opened = lastOpen(paths.dataDir)
  const awayMs = opened.at === undefined ? 0 : Math.max(0, Date.now() - opened.at)
  writeFileSync(opened.file, String(Date.now()))

  await running.load()
  await running.resume()
  await running.opened(
    ChangeCursorSchema.parse({
      // The cursor the window last saw is the app's own; `app` names it before a room is open (§4).
      roomId: "app",
      files: {},
      at: opened.at ?? 0,
    }) satisfies ChangeCursor,
    awayMs,
  )

  return {
    core: running,
    engine,
    host,
    url: host.appUrl(token),
    token,
    async stop() {
      running.close()
      host.close()
      await engine.close()
    },
  }
}
