import type { CoreServices, PluginRegistrations } from "@duck/contracts"

import { filesWatch, watchTools } from "./capability"
import { FILES_TAB_TYPE, watcherDriver, watcherDuck } from "./duck"
import { filesPickHook } from "./pick"
import { filesSearchHook } from "./search"
import { createWatcherTask } from "./task"

/**
 * The watcher plugin (§4): the durable task that sees saves and settles cards,
 * the `files.watch` capability whose tools edit a room's watch list, the duck
 * whose driver turns a change set into edit cards, the `files` tab type the
 * watch is shown in, and the `files.search` and `files.pick` hooks.
 *
 * It registers no core services of its own: the watcher task reads the host
 * tables through `services.watch` when it starts, and the two file hooks read
 * the data folder from `services.paths` so a watched tree never includes it.
 */
export default function register(services: CoreServices): PluginRegistrations {
  return {
    tasks: [createWatcherTask()],
    capabilities: [filesWatch],
    tools: watchTools,
    ducks: [watcherDuck],
    tabTypes: [{ id: FILES_TAB_TYPE, title: "files" }],
    drivers: [watcherDriver],
    hooks: [filesSearchHook(services), filesPickHook(services)],
  }
}
