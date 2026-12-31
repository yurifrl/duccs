import type { HookHandler, HookSubscription, MaybeAsync, PathChoice } from "@duck/contracts"
import { describe, expect, test, vi } from "bun:test"

import { createHookBus, isHookName } from "./bus"
import { duckSpec, quietLogger } from "../testing"

function choice(path: string): PathChoice {
  return { path, kind: "file" }
}

function complete(handler: HookHandler<"files.complete">): HookSubscription {
  return { hook: "files.complete", handler }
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
    bus.register(complete(() => ({ choices: [choice("a.ts")] })), "one")
    bus.register(complete(() => ({ choices: [choice("b.ts")] })), "two")

    const answer = await bus.emit("files.complete", { prefix: "/work/" })

    expect(answer?.choices?.map((hit) => hit.path)).toEqual(["a.ts", "b.ts"])
  })

  test("only genuinely unanswered clicks permit a duck wake", async () => {
    const bus = createHookBus({ log: quietLogger(), deadlineMs: 5 })
    const click = () => bus.emit("surface.action", {
      surfaceId: "page", version: 1, elementId: "next", name: "turn", params: {},
    })
    expect(await click()).toEqual({ kind: "unhandled" })
    bus.register({ hook: "surface.action", handler: () => undefined }, "declined")
    expect(await click()).toEqual({ kind: "unhandled" })
    bus.register({ hook: "surface.action", handler() { throw new Error("private failure") } }, "failed")
    await expect(click()).rejects.toThrow("Surface action failed")
    bus.unregister("failed")
    bus.register({ hook: "surface.action", handler: () => slow(100) }, "slow")
    await expect(click()).rejects.toThrow("Surface action failed")
    bus.register({ hook: "surface.action", handler: () => ({ outcome: { kind: "handled", version: 2 } }) }, "owner")
    expect(await click()).toEqual({ kind: "handled", version: 2 })
  })

  test("a throwing handler is skipped and the walk continues", async () => {
    const bus = createHookBus({ log: quietLogger() })
    bus.register(
      complete(() => {
        throw new Error("boom")
      }),
      "bad",
    )
    bus.register(complete(() => ({ choices: [choice("kept.ts")] })), "good")

    const answer = await bus.emit("files.complete", { prefix: "/work/" })

    expect(answer?.choices?.map((hit) => hit.path)).toEqual(["kept.ts"])
  })

  test("a slow handler is skipped once its deadline passes", async () => {
    vi.useFakeTimers()
    try {
      const bus = createHookBus({ log: quietLogger(), deadlineMs: 5 })
      bus.register(complete(() => slow(200)), "slow")
      bus.register(complete(() => ({ choices: [choice("fast.ts")] })), "fast")

      const emitting = bus.emit("files.complete", { prefix: "/work/" })
      vi.advanceTimersByTime(5)
      const answer = await emitting

      expect(answer?.choices?.map((hit) => hit.path)).toEqual(["fast.ts"])
    } finally {
      vi.useRealTimers()
    }
  })

  test("unloading a plugin removes every handler it registered", async () => {
    const bus = createHookBus({ log: quietLogger() })
    bus.register(complete(() => ({ choices: [choice("gone.ts")] })), "plugin-a")
    bus.register(complete(() => ({ choices: [choice("stays.ts")] })), "plugin-b")

    bus.unregister("plugin-a")

    expect(bus.handlerCount("files.complete")).toBe(1)
    const answer = await bus.emit("files.complete", { prefix: "/work/" })
    expect(answer?.choices?.map((hit) => hit.path)).toEqual(["stays.ts"])
  })

  test("a name nobody emits is not a hook", () => {
    expect(isHookName("files.complete")).toBe(true)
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
