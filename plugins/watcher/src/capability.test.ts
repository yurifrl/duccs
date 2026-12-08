import { describe, expect, test } from "bun:test"
import { homedir } from "node:os"
import { join } from "node:path"

import type { ToolContext, WatchList, WatchPort } from "@duck/contracts"

import { watchTools } from "./capability"

/** The app's own data folder, as a real install names it (§12). */
const DATA = join(homedir(), "Library", "Application Support", "Duck Legion")

/** The list one tool reads and writes; every other port call is the watcher's own (§4). */
function portOver(paths: string[], onSet?: (list: WatchList) => void): WatchPort {
  let held = paths
  return {
    lists: async () => [{ roomId: "room-1", watch: { roomId: "room-1", paths: held } }],
    get: async (roomId: string) => ({ roomId, paths: held }),
    setList: async (list: WatchList) => {
      onSet?.(list)
      held = [...list.paths]
    },
  } as unknown as WatchPort
}

/** A context as these tools use it: one room, its watch port, and the data folder (§4). */
function contextOver(watch: WatchPort): ToolContext {
  return {
    roomId: "room-1",
    duckId: "watcher",
    conversationId: "conversation-1",
    callId: "call-1",
    mounts: {},
    progress: () => undefined,
    services: { watch, paths: { dataDir: DATA } },
  } as unknown as ToolContext
}

const watchAdd = watchTools.find((tool) => tool.name === "watch_add")!
const watchRemove = watchTools.find((tool) => tool.name === "watch_remove")!

describe("watch_add", () => {
  test("drops an entry that `~/` spells into the app's own data folder (§12)", async () => {
    const saved: WatchList[] = []
    const ctx = contextOver(portOver([], (list) => saved.push(list)))

    const result = await watchAdd.execute(
      { paths: ["~/Library/Application Support/Duck Legion/duck.db"] },
      ctx,
    )

    expect(result.output).toBe(
      "Nothing added: no entry named a place on this computer that a room may watch.",
    )
    expect(saved).toEqual([])
  })

  test("turns a refusal into a line the duck can correct, not a failed turn (§7)", async () => {
    const refused = Object.assign(new Error("`/work/a` is not a place a room may watch"), {
      code: "refused",
    })
    const port = {
      lists: async () => [{ roomId: "room-1", watch: { roomId: "room-1", paths: [] } }],
      setList: async () => {
        throw refused
      },
    } as unknown as WatchPort

    const result = await watchAdd.execute({ paths: ["/work/a"] }, contextOver(port))

    expect(result.output).toBe("Nothing added: `/work/a` is not a place a room may watch")
  })
})

describe("watch_remove", () => {
  test("matches a `~/` entry against the absolute one the list stores (§7)", async () => {
    const stored = join(homedir(), "notes.md")
    const saved: WatchList[] = []
    const ctx = contextOver(portOver([stored, "/work/a"], (list) => saved.push(list)))

    const result = await watchRemove.execute({ paths: ["~/notes.md"] }, ctx)

    expect(result.output).toBe("Removed 1 path; 1 left.")
    expect(saved[0]?.paths).toEqual(["/work/a"])
  })
})
