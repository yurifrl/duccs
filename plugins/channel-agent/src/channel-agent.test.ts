import { describe, expect, test } from "bun:test"
import {
  CHANNEL_AGENT_ID,
  channelAgentSpec,
  type DuckInput,
  type HandOffRequest,
  PASS_TO_MODEL,
} from "@duck/contracts"

import { channelAgentDriver } from "./driver"
import { CHANNEL_QUESTION, checkRequest, decide, JEV_ENDPOINT } from "./jev"

const DUCKS = [
  { id: "cpp", name: "C++ Tutor", title: "c++ tutor", description: "Explains C++ syntax." },
  { id: "html", name: "HTML Duck", title: "html page", description: "Builds one HTML page." },
]
const ROOM = { name: "Hall", description: "C++ exercises", agent: { enabled: true, rules: ["tests go to cpp"], certainty: 0.6 } }

function input(message = "where do i declare a vector?"): DuckInput {
  return {
    spec: channelAgentSpec(ROOM, DUCKS),
    roomId: "room_1",
    conversationId: `room_1#${CHANNEL_AGENT_ID}`,
    instruction: message,
    digest: "you: hello",
    pictures: [],
    blind: false,
  }
}

/** A driver whose Jev answers with these scores, and what it then asked the core to do. */
function driverWith(scores: Record<string, number> | Error, options: { key?: string; refuse?: boolean } = {}) {
  const requests: { url: string; body: any; auth: string | null }[] = []
  const handed: HandOffRequest[] = []
  const explained: unknown[] = []
  const driver = channelAgentDriver(
    {
      ducks: {
        roster: async () => DUCKS as never,
        handOff: async (request) => {
          handed.push(request)
          return options.refuse
            ? { kind: "refused", reason: "none of those ducks is here" }
            : { kind: "handed", duckIds: [...request.duckIds] }
        },
        explain: async (request) => {
          explained.push(request.decision)
        },
        call: async () => ({ kind: "refused", reason: "unused" }),
        get: async () => undefined,
        save: async () => {},
      },
      keys: { get: async () => ("key" in options ? options.key : "saved-key") },
      log: { debug() {}, info() {}, warn() {}, error() {} },
    },
    {
      env: {},
      fetch: (async (url: string, init: RequestInit) => {
        requests.push({
          url, body: JSON.parse(String(init.body)), auth: new Headers(init.headers).get("authorization"),
        })
        if (scores instanceof Error) throw scores
        const answers = Object.fromEntries(Object.entries(scores).map(([id, noul]) => [id, { type: "noul", noul }]))
        return new Response(JSON.stringify({ answers }), { status: 200 })
      }) as never,
    },
  )
  return { driver, requests, handed, explained }
}

describe("the quick check's request", () => {
  test("asks one yes/no question per duck from its description, and one for the channel", () => {
    const body = checkRequest({ message: "hi", history: "", config: { description: "C++", rules: ["r"] }, ducks: DUCKS })

    expect(Object.keys(body.questions)).toEqual(["cpp", "html", CHANNEL_QUESTION])
    expect(body.questions.cpp).toMatchObject({ type: "noul", criteria: { true: expect.stringContaining("Explains C++ syntax.") } })
    expect(body.state).toEqual({ channel: "C++", rules: ["r"], history: "", message: "hi" })
  })
})

describe("what the scores decide", () => {
  test("the ducks at or above the certainty answer", () => {
    expect(decide({ cpp: 0.9, html: 0.6, channel: 0.7 }, DUCKS, 0.6)).toEqual({ kind: "ducks", duckIds: ["cpp", "html"] })
    expect(decide({ cpp: 0.9, html: 0.59, channel: 0.1 }, DUCKS, 0.6)).toEqual({ kind: "ducks", duckIds: ["cpp"] })
  })

  test("the channel answers when no duck is sure enough, or when it is surer than every duck", () => {
    expect(decide({ cpp: 0.5, html: 0.1, channel: 0.2 }, DUCKS, 0.6)).toEqual({ kind: "channel" })
    expect(decide({ cpp: 0.65, html: 0.1, channel: 0.8 }, DUCKS, 0.6)).toEqual({ kind: "channel" })
    // A high "channel" score that does not beat the best duck changes nothing.
    expect(decide({ cpp: 0.93, html: 0.1, channel: 0.72 }, DUCKS, 0.6)).toEqual({ kind: "ducks", duckIds: ["cpp"] })
  })
})

describe("the channel agent's turn", () => {
  test("hands the message to the ducks the check picked, with no model and nothing posted", async () => {
    const { driver, requests, handed, explained } = driverWith({ cpp: 0.93, html: 0.02, channel: 0.3 })

    expect(await driver.run(input())).toEqual([])

    // What the check found is handed to the core, which keeps it with the turn.
    expect(explained).toEqual([{ scores: { cpp: 0.93, html: 0.02, channel: 0.3 }, certainty: 0.6 }])

    expect(handed).toEqual([{ roomId: "room_1", conversationId: `room_1#${CHANNEL_AGENT_ID}`, duckIds: ["cpp"] }])
    expect(requests).toHaveLength(1)
    expect(requests[0]).toMatchObject({ url: JEV_ENDPOINT, auth: "Bearer saved-key" })
    // The channel's own words reach the check: its description, its rules, the recent lines.
    expect(requests[0]?.body.state).toEqual({
      channel: "C++ exercises", rules: ["tests go to cpp"], history: "you: hello", message: "where do i declare a vector?",
    })
  })

  test("passes the turn to the model when the check says the channel should answer", async () => {
    const { driver, handed } = driverWith({ cpp: 0.3, html: 0.1, channel: 0.9 })

    expect(await driver.run(input("hey, what is this channel for?"))).toBe(PASS_TO_MODEL)
    expect(handed).toEqual([])
  })

  test("passes the turn to the model when the check fails, so the message is not lost", async () => {
    const { driver, handed } = driverWith(new Error("network down"))

    expect(await driver.run(input())).toBe(PASS_TO_MODEL)
    expect(handed).toEqual([])
  })

  test("passes the turn to the model with no key, without calling Jev", async () => {
    const { driver, requests } = driverWith({ cpp: 0.9 }, { key: undefined })

    expect(await driver.run(input())).toBe(PASS_TO_MODEL)
    expect(requests).toEqual([])
  })

  test("passes the turn to the model when the hand-off is refused", async () => {
    const { driver } = driverWith({ cpp: 0.9, html: 0.1, channel: 0.1 }, { refuse: true })

    expect(await driver.run(input())).toBe(PASS_TO_MODEL)
  })
})
