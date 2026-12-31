import { describe, expect, test } from "bun:test"

import {
  CHANNEL_AGENT_CAPABILITY,
  CHANNEL_AGENT_DRIVER,
  CHANNEL_AGENT_ID,
  channelAgentSpec,
  DEFAULT_CHANNEL_CERTAINTY,
  DuckSpecSchema,
  leadingAddress,
  runsIn,
} from "../src"

const DUCKS = [
  { id: "loop", name: "Loop Duck" },
  { id: "quack", name: "quack" },
  { id: "loopy", name: "Loopy" },
]

describe("the address a message opens with", () => {
  test("names the ducks at the start, by id or by name, whatever the case", () => {
    expect(leadingAddress("@Loop Duck @QUACK what do you think?", DUCKS)).toEqual({ duckIds: ["loop", "quack"], everyone: false })
    expect(leadingAddress("  @quack, @loop: ideas?", DUCKS)).toEqual({ duckIds: ["quack", "loop"], everyone: false })
  })

  test("takes the longest name that fits, so one duck's name inside another's is not it", () => {
    expect(leadingAddress("@loopy look", DUCKS).duckIds).toEqual(["loopy"])
    expect(leadingAddress("@loops look", DUCKS).duckIds).toEqual([])
  })

  test("a name inside the sentence addresses nobody", () => {
    expect(leadingAddress("can @quack look at this?", DUCKS)).toEqual({ duckIds: [], everyone: false })
    expect(leadingAddress("@quack and then @loop", DUCKS).duckIds).toEqual(["quack"])
  })

  test("@everyone names them all, and a duck is named once", () => {
    expect(leadingAddress("@everyone thoughts?", DUCKS)).toEqual({ duckIds: [], everyone: true })
    expect(leadingAddress("@quack @quack hi", DUCKS).duckIds).toEqual(["quack"])
  })
})

describe("the channel's own agent", () => {
  const room = { name: "Hall", description: "C++ exercises", duckIds: ["loop"], agent: { enabled: true, rules: ["tests go to loop"], certainty: 0.8 } }
  const ducks = [{ id: "loop", name: "Loop Duck", title: "loops", description: "Explains loops." }]

  test("is a duck spec derived from the channel: its name, purpose, rules and ducks", () => {
    const spec = channelAgentSpec(room, ducks)

    expect(DuckSpecSchema.parse(spec)).toEqual(spec)
    expect(spec).toMatchObject({ id: CHANNEL_AGENT_ID, name: "Hall", driver: CHANNEL_AGENT_DRIVER })
    expect(spec.capabilities).toEqual([
      { id: CHANNEL_AGENT_CAPABILITY, config: { description: "C++ exercises", rules: ["tests go to loop"], certainty: 0.8 } },
    ])
    expect(spec.instructions).toContain("C++ exercises")
    expect(spec.instructions).toContain("- tests go to loop")
    expect(spec.instructions).toContain("- Loop Duck (id loop, loops): Explains loops.")
  })

  test("a channel that sets nothing still has a usable agent", () => {
    const spec = channelAgentSpec({ name: "Hall" }, [])
    expect(spec.capabilities[0]?.config).toEqual({ description: "", rules: [], certainty: DEFAULT_CHANNEL_CERTAINTY })
  })

  test("runs in its channel only while it is on; a roster duck always does", () => {
    expect(runsIn(room, CHANNEL_AGENT_ID)).toBe(true)
    expect(runsIn({ ...room, agent: { ...room.agent, enabled: false } }, CHANNEL_AGENT_ID)).toBe(false)
    expect(runsIn({ duckIds: ["loop"] }, CHANNEL_AGENT_ID)).toBe(false)
    expect(runsIn({ duckIds: ["loop"] }, "loop")).toBe(true)
  })
})
