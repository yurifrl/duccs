import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { randomBytes } from "node:crypto"
import { basename, join, resolve } from "node:path"

import {
  type ChangeCursor,
  ChangeCursorSchema,
  type Settings,
  SettingsSchema,
} from "@duck/contracts"
import { type Core, createCore, createLogger, type Logger, resolvePaths } from "@duck/core"
import {
  addOpenAICompatible,
  createEngine,
  createModelCatalog,
  type EngineHandle,
  type EngineModels,
  openEngineStorage,
} from "@duck/engine-pi"
import { createWebHost, type WebHost } from "@duck/plugin-web-host"

/**
 * The composition root (§1, §12): it opens the one database, builds the engine
 * and the model catalog, hands both to the core together with the page server
 * the web host serves, loads the bundled plugins, and prints the one line that
 * says where the app is. Everything the core cannot read for itself — paths,
 * environment, settings — is decided here.
 */

/** The build's version; a plugin whose `appVersion` this does not satisfy is refused (§2). */
export const APP_VERSION = "0.0.0"

/** How hard the default model thinks when neither the settings nor the duck say (§3). */
export const DEFAULT_THINKING = "medium" as const

/** The model a duck with none set runs on, unless the settings name another (§11). */
export const DEFAULT_PROVIDER = {
  id: "aihub",
  name: "AIHub",
  baseUrl: "https://aihub-gateway.fbrai.dev/v1",
  /** The environment variable the key is read from, first one set wins (§11). */
  keyVar: "AIHUB_API_KEY",
  model: "deepseek-v4.1-flash-1017",
  thinking: DEFAULT_THINKING,
} as const

/** The repo this build was started from, where the bundled plugins and the web build live. */
export function repoRoot(): string {
  return resolve(import.meta.dir, "../../..")
}

/** The settings a file leaves out: a project that never wrote one still has a working app (§11). */
function emptySettings(): Settings {
  return { modelKeys: {}, mcp: { servers: {} }, saveFolders: {} }
}

/** The settings document, merged over the defaults so a partial file is still a file (§11). */
export function readSettings(file: string): Settings {
  if (!existsSync(file)) return emptySettings()
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"))
  } catch {
    return emptySettings()
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return emptySettings()
  return SettingsSchema.parse({ ...emptySettings(), ...(parsed as Record<string, unknown>) })
}

/**
 * The default duck model: the settings' one when they name it, else `DEFAULT_PROVIDER`'s
 * (§11). Both carry a thinking level, so a duck that names a model without one still
 * runs at a level the app chose instead of the provider's default (§3).
 */
export function defaultModel(settings: Settings): Settings["defaultModel"] {
  const named = settings.defaultModel ?? {
    provider: DEFAULT_PROVIDER.id,
    model: DEFAULT_PROVIDER.model,
  }
  return named.thinking === undefined ? { ...named, thinking: DEFAULT_THINKING } : named
}

/**
 * Puts a key the settings carry into the environment the catalog reads, without
 * ever writing it out (§11). The environment wins, so a shell export is never
 * overridden.
 */
function applyModelKey(settings: Settings): void {
  const stored = settings.modelKeys[DEFAULT_PROVIDER.id]
  if (stored === undefined || stored.length === 0) return
  if (process.env[DEFAULT_PROVIDER.keyVar] !== undefined) return
  process.env[DEFAULT_PROVIDER.keyVar] = stored
}

/** The catalog the engine reads at each request: one OpenAI-compatible provider (§5, §11). */
export function buildCatalog(): EngineModels {
  const catalog = createModelCatalog()
  addOpenAICompatible(catalog, {
    id: DEFAULT_PROVIDER.id,
    name: DEFAULT_PROVIDER.name,
    baseUrl: DEFAULT_PROVIDER.baseUrl,
    apiKeys: [DEFAULT_PROVIDER.keyVar],
    models: [{ id: DEFAULT_PROVIDER.model, name: DEFAULT_PROVIDER.model }],
  })
  return catalog
}

export interface StartOptions {
  /** The project folder the app runs on; `.rubber-duck/` is created in it (§12). */
  project: string
  /** A catalog the caller built; the tests hand in the engine's scripted provider (§5). */
  models?: EngineModels
  /** Settings to use instead of the project's file (§11). */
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
function lastOpen(paths: { dataDir: string }): { file: string; at: number | undefined } {
  const file = join(paths.dataDir, "last-open")
  if (!existsSync(file)) return { file, at: undefined }
  const at = Number(readFileSync(file, "utf8").trim())
  return { file, at: Number.isFinite(at) ? at : undefined }
}

/**
 * Starts everything on one project folder (§1): the database first, then the
 * engine, the page server, the core, the web host, the plugins. The lock is
 * taken by the core, so a second process on the same folder is refused before
 * the socket ever listens.
 */
export async function start(options: StartOptions): Promise<Running> {
  const log = options.log ?? createLogger()
  const paths = resolvePaths(options.project)
  const settings = options.settings ?? readSettings(paths.settingsFile)
  applyModelKey(settings)

  const token = randomBytes(24).toString("hex")
  const storage = await openEngineStorage(paths.database)
  const engine = await createEngine({
    storage,
    models: options.models ?? buildCatalog(),
    report: (report) => log.warn("engine", "engine report", { kind: report.kind, error: report.error }),
  })

  let core: Core | undefined
  const host = createWebHost({
    appDist: join(repoRoot(), "apps", "web", "dist"),
    pubDir: join(paths.dataDir, "pub"),
    pluginFolders: () => (core === undefined ? [] : core.plugins.plugins().map((p) => ({ id: p.id, dir: p.dir }))),
    log,
  })

  try {
    core = await createCore({
      storage,
      engine,
      paths,
      project: { name: basename(paths.root), root: paths.root },
      token,
      pages: host.pages,
      appVersion: APP_VERSION,
      settings: { ...settings, defaultModel: defaultModel(settings) },
      bundledPluginsDir: join(repoRoot(), "plugins"),
      log,
    })
  } catch (error) {
    host.close()
    await engine.close()
    throw error
  }
  const running = core

  host.listen({ attach: (socket) => running.clients.attach(socket) })

  const opened = lastOpen(paths)
  const awayMs = opened.at === undefined ? 0 : Math.max(0, Date.now() - opened.at)
  writeFileSync(opened.file, String(Date.now()))

  await running.load()
  await running.resume()
  await running.opened(
    ChangeCursorSchema.parse({
      // The cursor the window last saw is the project's own; `app` names it before a room is open (§4).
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
