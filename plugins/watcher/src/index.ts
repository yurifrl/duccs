import type { CoreServices, PluginRegistrations } from "@duck/contracts"

import { filesWatch, watchTools } from "./capability"
import { filesCompleteHook } from "./complete"
import { filesPickHook } from "./pick"
import { createWatcherTask } from "./task"

/**
 * The watcher plugin (§4): the durable task that sees saves and settles cards, the
 * `files.watch` capability whose tools edit a room's watch list, and the `files.complete` and
 * `files.pick` hooks that read the disk for the files panel.
 *
 * It registers no core services of its own: the watcher task reads the host tables through
 * `services.watch` when it starts, and both file hooks read the data folder from
 * `services.paths` so a watched tree never includes it.
 */
export default function register(services: CoreServices): PluginRegistrations {
  return {
    tasks: [createWatcherTask()],
    capabilities: [filesWatch],
    tools: watchTools,
    hooks: [filesCompleteHook(services), filesPickHook(services)],
  }
}
