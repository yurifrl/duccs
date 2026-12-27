import { randomBytes } from "node:crypto"
import { deploymentOrigin, type DuckSpec, WIRE_LAUNCH_PREFIX } from "@duck/contracts"
import { type BundledPlugin, type Core, type Logger, createCore, createLogger } from "@duck/core"
import { type EngineHandle, type EngineModels, openPostgresStorage } from "@duck/engine-pi"
import { type AppAddress, type EmbeddedRelease, createEmbeddedHost } from "@duck/plugin-web-host"
import { boot } from "./boot"
import { type Identify, signInOptions } from "./google-identity"
import { deploymentKey, openPostgresSecrets, openSignInStore } from "./postgres-secrets"
import { webAccess } from "./web-access"

export interface ProductionBuild {
  appVersion: string
  release: EmbeddedRelease
  bundled: readonly BundledPlugin[]
  bundledDucks?: readonly DuckSpec[]
}

interface ServerOptions {
  databaseUrl: string
  secretsKey?: ReturnType<typeof deploymentKey>
  address: AppAddress
  token: string
  signIn?: ReturnType<typeof signInOptions>
  identify?: Identify
  log?: Logger
  models?: EngineModels
}

export function productionOptions(env: Readonly<Record<string, string | undefined>>): ServerOptions {
  if (env.DUCC_MODE && env.DUCC_MODE !== "production") {
    throw new Error("The production server requires DUCC_MODE=production. Use the desktop launcher for local mode.")
  }
  const databaseUrl = env.DATABASE_URL
  if (!databaseUrl) throw new Error("Set DATABASE_URL to a PostgreSQL database before starting DUCC.")
  const hostname = env.DUCC_HOST ?? "127.0.0.1"
  const port = env.DUCC_PORT ?? "3000"
  if (!/^\d+$/.test(port) || Number(port) > 65535) throw new Error("Invalid DUCC_PORT")
  let origin: string | undefined
  if (env.DUCC_ORIGIN) {
    const url = deploymentOrigin(env.DUCC_ORIGIN)
    if (!url) throw new Error("DUCC_ORIGIN must be an exact HTTPS or loopback origin without a path or query.")
    origin = url.origin
  }
  if (!["127.0.0.1", "localhost", "::1"].includes(hostname) && !origin) {
    throw new Error("Set DUCC_ORIGIN when listening beyond loopback.")
  }
  if ((origin || env.DUCC_TOKEN !== undefined) && (env.DUCC_TOKEN?.trim().length ?? 0) < 32) {
    throw new Error("Set DUCC_TOKEN to at least 32 random characters for a persistent access link.")
  }
  const secretsKey = deploymentKey(env.DUCC_SECRETS_KEY)
  if (secretsKey && env.DUCC_SECRETS_KEY === env.DUCC_TOKEN) {
    throw new Error("Use separate keys for DUCC_SECRETS_KEY and DUCC_TOKEN.")
  }
  const signIn = signInOptions(env)
  return {
    databaseUrl, secretsKey, signIn, address: { hostname, port: Number(port), origin },
    token: env.DUCC_TOKEN ?? randomBytes(24).toString("hex"),
  }
}

export async function startProduction(build: ProductionBuild, options: ServerOptions) {
  const log = options.log ?? createLogger()
  const { token } = options
  let access: ReturnType<typeof webAccess>
  let core: Core<undefined> | undefined
  let engine: EngineHandle | undefined
  let host: Awaited<ReturnType<typeof createEmbeddedHost>> | undefined
  let stopping: Promise<void> | undefined

  async function shutdown() {
    if (host) host.close()
    else access?.close()
    try {
      await core?.commands.idle()
    } finally {
      core?.close()
      await engine?.close()
    }
  }
  const stop = () => (stopping ??= shutdown())

  try {
    const storage = await openPostgresStorage(options.databaseUrl)
    const secrets = await (async () => {
      const [secrets, store] = await Promise.all([
        openPostgresSecrets(storage.host, options.secretsKey),
        openSignInStore(storage.host, options.secretsKey),
      ])
      access = webAccess({ token, ...options.signIn, store, identify: options.identify })
      if (!access && options.address.origin && !options.signIn?.tokenOnly) {
        throw new Error("Set DUCC_SECRETS_KEY for first-run setup or explicitly choose DUCC_AUTH_MODE=token.")
      }
      return secrets
    })().catch(async error => {
      await storage.host.close()
      throw error
    })
    const runtime = await boot({ storage, models: options.models, secrets, log })
    engine = runtime.engine
    // Share an in-flight probe so a stalled database cannot accumulate queries.
    let probe: Promise<boolean> | undefined
    host = await createEmbeddedHost(build.release, {
      ...options.address, access,
      ready() {
        return probe ??= storage.host.get("SELECT 1").then(
          row => !!row, () => false,
        ).finally(() => { probe = undefined })
      },
    })
    core = await createCore({
      ...runtime, token, pages: host.pages, appVersion: build.appVersion,
      bundled: build.bundled, bundledDucks: build.bundledDucks,
    })
    const { failures } = await core.load()
    if (failures.length) {
      throw new Error("Unable to load production plugins: " + failures.map(f => f.pluginId ?? f.dir).join(", "))
    }
    await core.resume()
    const { invalidated } = storage.host
    invalidated?.throwIfAborted()
    host.listen(core.clients)
    return { core, engine, host, invalidated, url: access?.mode() === "google" ? host.origin : host.appUrl(token), stop }
  } catch (error) {
    await stop()
    throw error
  }
}

/** Compiled entry point. Only a one-off loopback session prints a launch credential. */
export async function runProduction(build: ProductionBuild) {
  const options = productionOptions(process.env)
  const app = await startProduction(build, options)
  process.stdout.write(WIRE_LAUNCH_PREFIX + (process.env.DUCC_TOKEN ? app.host.origin : app.url) + "\n")
  // PostgreSQL releases the ownership lock when this session dies. Only a
  // fresh process may reacquire it and rebuild Pi's in-memory state.
  const stop = async (status: number) => {
    app.invalidated?.removeEventListener("abort", lost)
    try {
      await app.stop()
    } catch {
      process.stderr.write("DUCC shutdown failed.\n")
      process.exit(1)
    }
    process.exit(status)
  }
  function lost() {
    process.stderr.write("DUCC lost its database session. Restart to regain ownership.\n")
    void stop(1)
  }
  app.invalidated?.addEventListener("abort", lost, { once: true })
  if (app.invalidated?.aborted) return lost()
  process.once("SIGINT", () => void stop(0))
  process.once("SIGTERM", () => void stop(0))
}
