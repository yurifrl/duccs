import { describe, expect, test } from "bun:test"
import { MessagePartSchema } from "@duck/contracts"
import { callContext, fakeCore } from "../test-support"
import { askUser, askUserParameters } from "./index"

describe("ask_user", () => {
  test("parks the call on its own id and shows the question", async () => {
    const result = await askUser.execute(
      { question: "Which router?", options: ["expo-router", "react-router"] },
      callContext(fakeCore(), { callId: "call-7" }),
    )

    expect(result.park).toEqual({ wait: "call-7" })
    expect(MessagePartSchema.safeParse(result.part).success).toBe(true)
    expect(result.part).toEqual({
      type: "text",
      text: "Which router?\n\n- expo-router\n- react-router",
    })
    expect(result.output).toBe("Waiting for the answer.")
  })

  test("parks a question with no options on a text part alone", async () => {
    const result = await askUser.execute(
      { question: "What is the goal?" },
      callContext(fakeCore(), { callId: "call-8" }),
    )
    expect(result.park).toEqual({ wait: "call-8" })
    expect(result.part).toEqual({ type: "text", text: "What is the goal?" })
  })

  test("two calls park on different keys, so an answer reaches one of them", async () => {
    const core = fakeCore()
    const first = await askUser.execute({ question: "One?" }, callContext(core, { callId: "a" }))
    const second = await askUser.execute({ question: "Two?" }, callContext(core, { callId: "b" }))
    expect(first.park?.wait).not.toBe(second.park?.wait)
  })

  test("interrupts after a crash rather than asking the same question twice", () => {
    expect(askUser.afterCrash).toBe("interrupt")
  })

  test("refuses a question with no text before the call runs", () => {
    expect(askUserParameters.safeParse({ question: "" }).success).toBe(false)
    expect(askUserParameters.safeParse({ options: ["a"] }).success).toBe(false)
  })
})
