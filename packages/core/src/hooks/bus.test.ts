import type {
  FileMatch,
  HookHandler,
  HookSubscription,
  MaybeAsync,
  WatchList,
} from "@duck/contracts"
import { describe, expect, test, vi } from "bun:test"

import { createHookBus, isHookName } from "./bus"
import { duckSpec, quietLogger } from "../testing"

const WATCH: WatchList = { roomId: "r1", paths: ["src/**"] }

function match(path: string): FileMatch {
  return { path }
}

function search(handler: HookHandler<"files.search">): HookSubscription {
  return { hook: "files.search", handler }
}

/** A handler that answers after `ms`, so the deadline is the only thing that ends it. */
function slow(ms: number): MaybeAsync<undefined> {
  return new Promise((resolve) => {
    setTimeout(() => resolve(undefined), ms)
  })
}

describe("hook bus", () => {
  test("handlers run in registration order and their answers fold together", async () => {
    const bus = createHookBus({ log: quietLogger() })
    bus.register(search(() => ({ matches: [match("a.ts")] })), "one")
    bus.register(search(() => ({ matches: [match("b.ts")] })), "two")

    const answer = await bus.emit("files.search", { query: "a", watch: WATCH })

    expect(answer?.matches?.map((hit) => hit.path)).toEqual(["a.ts", "b.ts"])
  })

  test("a throwing handler is skipped and the walk continues", async () => {
    const bus = createHookBus({ log: quietLogger() })
    bus.register(
      search(() => {
        throw new Error("boom")
      }),
      "bad",
    )
    bus.register(search(() => ({ matches: [match("kept.ts")] })), "good")

    const answer = await bus.emit("files.search", { query: "kept", watch: WATCH })

    expect(answer?.matches?.map((hit) => hit.path)).toEqual(["kept.ts"])
  })

  test("a slow handler is skipped once its deadline passes", async () => {
    vi.useFakeTimers()
    try {
      const bus = createHookBus({ log: quietLogger(), deadlineMs: 5 })
      bus.register(search(() => slow(200)), "slow")
      bus.register(search(() => ({ matches: [match("fast.ts")] })), "fast")

      const emitting = bus.emit("files.search", { query: "fast", watch: WATCH })
      vi.advanceTimersByTime(5)
      const answer = await emitting

      expect(answer?.matches?.map((hit) => hit.path)).toEqual(["fast.ts"])
    } finally {
      vi.useRealTimers()
    }
  })

  test("unloading a plugin removes every handler it registered", async () => {
    const bus = createHookBus({ log: quietLogger() })
    bus.register(search(() => ({ matches: [match("gone.ts")] })), "plugin-a")
    bus.register(search(() => ({ matches: [match("stays.ts")] })), "plugin-b")

    bus.unregister("plugin-a")

    expect(bus.handlerCount("files.search")).toBe(1)
    const answer = await bus.emit("files.search", { query: "", watch: WATCH })
    expect(answer?.matches?.map((hit) => hit.path)).toEqual(["stays.ts"])
  })

  test("a name nobody emits is not a hook", () => {
    expect(isHookName("files.search")).toBe(true)
    expect(isHookName("files.sorched")).toBe(false)
  })
})

describe("prompt.build", () => {
  test("every handler's sections arrive in the order they registered", async () => {
    const bus = createHookBus({ log: quietLogger() })
    bus.register(
      {
        hook: "prompt.build",
        handler: () => ({ sections: [{ id: "one", order: 70, text: "first" }] }),
      },
      "plugin-a",
    )
    bus.register(
      {
        hook: "prompt.build",
        handler: () => ({ sections: [{ id: "two", order: 71, text: "second" }] }),
      },
      "plugin-b",
    )

    const built = await bus.emit("prompt.build", {
      spec: duckSpec({ id: "quack" }),
      sections: [{ id: "base", order: 0, text: "rules" }],
    })

    expect(built.sections?.map((section) => section.text)).toEqual(["first", "second"])
  })
})
