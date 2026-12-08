import type { CoreServices, PluginRegistrations } from "@duck/contracts"

import { filesWatch, watchTools } from "./capability"
import { FILES_TAB_TYPE, watcherDriver, watcherDuck } from "./duck"
import { filesSearchHook } from "./search"
import { createWatcherTask } from "./task"

/**
 * The watcher plugin (§4): the durable task that sees saves and settles cards,
 * the `files.watch` capability whose tools edit a room's watch list, the duck
 * whose driver turns a change set into edit cards, the `files` tab type the
 * watch is shown in, and the `files.search` hook.
 *
 * The host calls this with `CoreServices`. `services.watch` is the core's host
 * tables; without it the task refuses at start with a message naming exactly
 * what is missing, rather than watching files it cannot record.
 */
export default function register(services: CoreServices): PluginRegistrations {
  return {
    tasks: [createWatcherTask()],
    capabilities: [filesWatch],
    tools: watchTools,
    ducks: [watcherDuck],
    tabTypes: [{ id: FILES_TAB_TYPE, title: "files" }],
    drivers: [watcherDriver],
    hooks: [filesSearchHook(services)],
  }
}

