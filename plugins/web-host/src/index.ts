import type { PluginRegistrations } from "@duck/contracts"

/**
 * The web host (§11): the package that serves the one build of the app and the
 * socket beside it. Its manifest makes it a plugin — the host discovers it, and
 * a build that replaces it swaps one folder — but it registers nothing: the
 * server is started by the composition root, because the two things it needs,
 * the built app's path and the core's client hub, are the root's to give and no
 * plugin service carries them (see the contract note in the report).
 */
export default function register(): PluginRegistrations {
  return {}
}

export {
  createWebHost,
  createPageStore,
  type HostConnection,
  type HostLog,
  type HostMount,
  type HostSocket,
  type PluginFolder,
  type WebHost,
  type WebHostOptions,
} from "./server"

export { createEmbeddedHost, type EmbeddedRelease } from "./embedded"
export type { AppAddress, WebAccess } from "./app-server"
