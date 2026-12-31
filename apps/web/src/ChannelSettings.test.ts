import { describe, expect, test } from "bun:test"
import { DEFAULT_CHANNEL_CERTAINTY, DEFAULT_PARALLEL_TURNS_PER_ROOM, type Room } from "@duck/contracts"

import { draftOf, modelChoices, settingsOf } from "./ChannelSettings"

const ROOM: Room = { id: "room_1", name: "Hall", duckIds: [], fanOutPerSave: 4 }

describe("a channel's settings", () => {
  test("a channel that set nothing opens with the app's own values, and every duck answering", () => {
    expect(draftOf(ROOM)).toEqual({
      description: "",
      picks: false,
      rules: [],
      certainty: DEFAULT_CHANNEL_CERTAINTY * 100,
      parallelLimit: DEFAULT_PARALLEL_TURNS_PER_ROOM,
    })
  })

  test("what was saved is what opens again", () => {
    const model = { provider: "p", model: "m" }
    const room: Room = {
      ...ROOM, description: "C++", parallelLimit: 4,
      agent: { enabled: true, rules: ["tests go to duck"], certainty: 0.75, model },
    }
    const draft = draftOf(room)

    expect(draft).toEqual({ description: "C++", picks: true, rules: ["tests go to duck"], certainty: 75, model, parallelLimit: 4 })
    // Saving it unchanged writes the same settings, the model included.
    expect(settingsOf(draft)).toEqual({
      description: "C++", parallelLimit: 4,
      agent: { enabled: true, rules: ["tests go to duck"], certainty: 0.75, model },
    })
  })

  test("empty rule lines are dropped, and the numbers stay in bounds", () => {
    const saved = settingsOf(
      { description: "  for tests  ", picks: true, rules: ["  one  ", "", "   "], certainty: 140, parallelLimit: 99 },
    )

    expect(saved).toEqual({
      description: "for tests", parallelLimit: 8,
      agent: { enabled: true, rules: ["one"], certainty: 1 },
    })
    expect(settingsOf({ ...draftOf(ROOM), parallelLimit: 0, certainty: -5 })).toMatchObject({
      parallelLimit: 1, agent: { certainty: 0 },
    })
  })

  test("the picker offers every model of every provider, and choosing none means the app's own", () => {
    const catalog = {
      providers: [
        { id: "aihub", name: "AI Hub", models: [{ id: "m1", name: "Model One" }, { id: "m2", name: "Model Two" }] },
        { id: "empty", name: "Empty", models: [] },
      ],
    } as never

    expect(modelChoices(catalog).map((choice) => [choice.label, choice.model])).toEqual([
      ["AI Hub · Model One", { provider: "aihub", model: "m1" }],
      ["AI Hub · Model Two", { provider: "aihub", model: "m2" }],
    ])
    expect(modelChoices(undefined)).toEqual([])
    const { model: _, ...none } = { ...draftOf(ROOM), picks: true, model: { provider: "aihub", model: "m1" } }
    expect(settingsOf(none).agent).not.toHaveProperty("model")
    expect(settingsOf({ ...none, model: { provider: "aihub", model: "m2" } }).agent.model).toEqual({ provider: "aihub", model: "m2" })
  })
})
