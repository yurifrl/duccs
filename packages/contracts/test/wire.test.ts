import { describe, expect, test } from "bun:test"
import { WIRE_VERSION } from "../src/limits"
import {
  COMMAND_NAMES,
  COMMAND_PAYLOAD_SCHEMAS,
  CORE_COMMAND_NAMES,
  type CommandReply,
  EVENT_NAMES,
  EVENT_PAYLOAD_SCHEMAS,
  PLUGIN_FILE_PATH,
  REPLY_TYPE,
  ReplyFrameSchema,
  WIRE_SOCKET_PATH,
  WIRE_TOKEN_PARAM,
  type WireCommand,
  WireFrameSchema,
} from "../src/wire"

describe("COMMAND_PAYLOAD_SCHEMAS", () => {
  test("every command has a payload schema (§11)", () => {
    expect(Object.keys(COMMAND_PAYLOAD_SCHEMAS).sort()).toEqual([...COMMAND_NAMES].sort())
  })

  test("message.post carries a room, text and optional thread (§6, §11)", () => {
    const schema = COMMAND_PAYLOAD_SCHEMAS["message.post"]
    expect(schema.parse({ roomId: "room-1", text: "look", threadRoot: "msg-1" }).threadRoot).toBe(
      "msg-1",
    )
    expect(() => schema.parse({ text: "look" })).toThrow()
  })

  test("the room view's writes carry a room and the duck they touch (§1, §11)", () => {
    expect(COMMAND_PAYLOAD_SCHEMAS["room.create"].parse({ name: "Duck" }).duckIds).toBeUndefined()
    expect(
      COMMAND_PAYLOAD_SCHEMAS["room.roster.add"].parse({ roomId: "room-1", duckId: "dana" }).duckId,
    ).toBe("dana")
    expect(() => COMMAND_PAYLOAD_SCHEMAS["room.read"].parse({ roomId: "" })).toThrow()
  })

  test("a duck version names a positive version (§8, §11)", () => {
    const schema = COMMAND_PAYLOAD_SCHEMAS["duck.rollback"]
    expect(schema.parse({ duckId: "dana", version: 2, expectedVersion: 4 }).version).toBe(2)
    expect(() => schema.parse({ duckId: "dana", version: 0, expectedVersion: 4 })).toThrow()
    expect(() => schema.parse({ duckId: "dana", version: 2 })).toThrow()
  })

  test("a duck import names the existing version or explicitly creates a new duck", () => {
    const schema = COMMAND_PAYLOAD_SCHEMAS["duck.import"]
    for (const target of [{ entryId: "dana" }, { source: "local" }]) {
      expect(schema.parse({ ...target, expectedVersion: 0 }).expectedVersion).toBe(0)
      expect(schema.parse({ ...target, expectedVersion: 4 }).expectedVersion).toBe(4)
      expect(() => schema.parse(target)).toThrow()
      expect(() => schema.parse({ ...target, expectedVersion: -1 })).toThrow()
    }
  })

  test("a watch read names a room and answers its list (§4, §11)", () => {
    expect(COMMAND_PAYLOAD_SCHEMAS["watch.get"].parse({ roomId: "room-1" }).roomId).toBe("room-1")
  })

  test("a canvas reads one version or lists a surface's versions (§6, §11)", () => {
    expect(
      COMMAND_PAYLOAD_SCHEMAS["surface.read"].parse({ surfaceId: "s1" }).version,
    ).toBeUndefined()
    expect(
      COMMAND_PAYLOAD_SCHEMAS["surface.read"].parse({ surfaceId: "s1", version: 2 }).version,
    ).toBe(2)
    expect(() => COMMAND_PAYLOAD_SCHEMAS["surface.versions"].parse({ surfaceId: "" })).toThrow()
  })

  test("a command frame carries the id its reply answers (§11)", () => {
    const command: WireCommand = {
      v: WIRE_VERSION,
      type: "auth",
      id: "cmd-1",
      payload: { token: "t" },
    }
    expect(WireFrameSchema.parse(command).id).toBe("cmd-1")
  })

  test("an unknown wire version is refused (§11)", () => {
    expect(() =>
      WireFrameSchema.parse({
        v: WIRE_VERSION + 1,
        type: "auth",
        id: "cmd-1",
        payload: { token: "t" },
      }),
    ).toThrow()
  })
})

describe("ReplyFrameSchema", () => {
  test("an ok reply echoes the command id and carries its payload (§11)", () => {
    const reply: CommandReply<"files.complete"> = {
      v: WIRE_VERSION,
      type: REPLY_TYPE,
      id: "cmd-1",
      ok: true,
      payload: { choices: [{ path: "/work/src/a.ts", kind: "file" }] },
    }
    const parsed = ReplyFrameSchema.parse(reply)
    expect(parsed.ok && parsed.id).toBe("cmd-1")
  })

  test("a surface.action reply is its outcome, not a guess (§6, §11)", () => {
    const reply: CommandReply<"surface.action"> = {
      v: WIRE_VERSION,
      type: REPLY_TYPE,
      id: "cmd-2",
      ok: true,
      payload: { kind: "wake", duckId: "duck-1", input: "look again" },
    }
    const parsed = ReplyFrameSchema.parse(reply)
    expect(parsed.ok).toBe(true)
  })

  test("a failed reply carries why instead of a payload (§11)", () => {
    const parsed = ReplyFrameSchema.parse({
      v: WIRE_VERSION,
      type: REPLY_TYPE,
      id: "cmd-2",
      ok: false,
      error: { code: "no-workspace", message: "no folder is open" },
    })
    expect(parsed.ok === false && parsed.error.code).toBe("no-workspace")
  })

  test("a failed reply without a reason is refused (§11)", () => {
    expect(() =>
      ReplyFrameSchema.parse({ v: WIRE_VERSION, type: REPLY_TYPE, id: "cmd-3", ok: false }),
    ).toThrow()
  })
})

describe("EVENT_PAYLOAD_SCHEMAS", () => {
  test("a snapshot ships envelopes, the views and the registries the app reads (§11, §12)", () => {
    const payload = EVENT_PAYLOAD_SCHEMAS.snapshot.parse({
      documents: [{ kind: "room", id: "room-1", version: 3, body: { name: "Room" } }],
      views: [{ pluginId: "watcher", path: "dist/view.js", tabTypes: ["canvas.json-render"] }],
      capabilities: [
        {
          id: "blocks",
          description: "Posts a rendered answer.",
          configSchema: { type: "object", properties: {} },
          tabTypes: [],
        },
      ],
      tabTypes: [{ id: "html", title: "Page", renderer: "html" }],
      renderers: ["json-render"],
      home: "/Users/you",
    })
    expect(payload.documents[0]?.version).toBe(3)
    expect(payload.views[0]?.tabTypes).toEqual(["canvas.json-render"])
    expect(payload.capabilities[0]?.description).toBe("Posts a rendered answer.")
    expect(payload.tabTypes[0]?.renderer).toBe("html")
    expect(payload.renderers).toEqual(["json-render"])
    expect(payload.home).toBe("/Users/you")
  })

  test("a snapshot says whether the core keeps pictures, and an older host says nothing", () => {
    const snapshot = { documents: [], views: [], capabilities: [], tabTypes: [], renderers: [] }
    expect(EVENT_PAYLOAD_SCHEMAS.snapshot.parse(snapshot).pictures).toBeUndefined()
    expect(EVENT_PAYLOAD_SCHEMAS.snapshot.parse({ ...snapshot, pictures: true }).pictures).toBe(true)
  })

  test("a tab type names its renderer by id, so a client never parses one out of a tab (§6, §11)", () => {
    const parsed = EVENT_PAYLOAD_SCHEMAS.snapshot.parse({
      documents: [],
      views: [],
      capabilities: [],
      tabTypes: [
        { id: "html", title: "Page", renderer: "html" },
        { id: "files", title: "Files" },
      ],
      renderers: ["html"],
      home: "/Users/you",
    })
    expect(parsed.tabTypes[0]?.renderer).toBe("html")
    expect(parsed.tabTypes[1]?.renderer).toBeUndefined()
    expect(() =>
      EVENT_PAYLOAD_SCHEMAS.snapshot.parse({
        documents: [],
        views: [],
        capabilities: [],
        tabTypes: [{ id: "t", title: "T", renderer: "svg" }],
        renderers: [],
        home: "/Users/you",
      }),
    ).toThrow()
  })

  test("a capability without its config schema is refused, so no sheet invents fields (§3, §11)", () => {
    expect(() =>
      EVENT_PAYLOAD_SCHEMAS.snapshot.parse({
        documents: [],
        views: [],
        capabilities: [{ id: "blocks", description: "", tabTypes: [] }],
        tabTypes: [],
        renderers: [],
        home: "/Users/you",
      }),
    ).toThrow()
  })

  test("progress streams one part of a turn, keyed by the slot it replaces (§5, §11)", () => {
    const payload = EVENT_PAYLOAD_SCHEMAS.progress.parse({
      roomId: "room-1",
      duckId: "duck-1",
      turnId: "sub-1",
      slot: 2,
      part: { type: "text", text: "coming along" },
    })
    expect(payload.part.type).toBe("text")
    expect(payload.slot).toBe(2)
  })

  test("a replay's parts are marked, so a workshop turn never reads as the room speaking (§8, §11)", () => {
    const live = EVENT_PAYLOAD_SCHEMAS.progress.parse({
      roomId: "room-1",
      duckId: "duck-1",
      turnId: "sub-1",
      slot: 0,
      part: { type: "text", text: "live" },
    })
    expect(live.replay).toBeUndefined()
    const replayed = EVENT_PAYLOAD_SCHEMAS.progress.parse({
      roomId: "room-1",
      duckId: "duck-1",
      turnId: "replay-1",
      slot: 0,
      part: { type: "text", text: "would say" },
      replay: true,
    })
    expect(replayed.replay).toBe(true)
  })

  test("every event has a payload schema (§11)", () => {
    expect(Object.keys(EVENT_PAYLOAD_SCHEMAS).sort()).toEqual([...EVENT_NAMES].sort())
  })

  test("a turn marks its start and its settle, and says how it ended (§2, §4, §5)", () => {
    const started = EVENT_PAYLOAD_SCHEMAS.turn.parse({
      roomId: "room-1",
      duckId: "duck-1",
      turnId: "sub-1",
      state: "started",
    })
    expect(started.state).toBe("started")
    expect(started.outcome).toBeUndefined()

    const settled = EVENT_PAYLOAD_SCHEMAS.turn.parse({
      roomId: "room-1",
      duckId: "duck-1",
      turnId: "sub-1",
      state: "settled",
      outcome: { status: "parked", tokens: 12, costUsd: 0.001 },
    })
    expect(settled.outcome?.status).toBe("parked")

    expect(() =>
      EVENT_PAYLOAD_SCHEMAS.turn.parse({
        roomId: "room-1",
        duckId: "duck-1",
        turnId: "sub-1",
        state: "done",
      }),
    ).toThrow()
  })
})

describe("transport constants", () => {
  test("the socket path and token parameter are the ones both ends agree on (§11)", () => {
    expect(WIRE_SOCKET_PATH).toBe("/ws")
    expect(WIRE_TOKEN_PARAM).toBe("token")
  })

  test("the plugin view route is the one the server serves (§6, §11)", () => {
    expect(PLUGIN_FILE_PATH).toBe("/plugin")
  })

  test("a duck's memories are their own write, because they are not part of its spec (§3, §11)", () => {
    const payload = COMMAND_PAYLOAD_SCHEMAS["duck.memory.set"].parse({
      duckId: "duck-1",
      entries: [{ id: "m1", text: "keeps a turn under 10 ms", at: 10, source: "manual" }],
    })
    expect(payload.entries).toHaveLength(1)
  })
})

describe("the workshop and catalog commands", () => {
  test("prompt.resolve names a duck, and a room only when one is in view (§8, §11)", () => {
    expect(
      COMMAND_PAYLOAD_SCHEMAS["prompt.resolve"].parse({ duckId: "ada" }).roomId,
    ).toBeUndefined()
    expect(
      COMMAND_PAYLOAD_SCHEMAS["prompt.resolve"].parse({ duckId: "ada", roomId: "room-1" }).roomId,
    ).toBe("room-1")
    expect(() => COMMAND_PAYLOAD_SCHEMAS["prompt.resolve"].parse({ duckId: "" })).toThrow()
  })

  test("a replay names the recorded change, and may carry the spec being tried (§8, §11)", () => {
    const schema = COMMAND_PAYLOAD_SCHEMAS["replay.run"]
    expect(schema.parse({ duckId: "ada", changeId: "change-1" }).spec).toBeUndefined()
    expect(() => schema.parse({ duckId: "ada" })).toThrow()
    expect(COMMAND_PAYLOAD_SCHEMAS["replay.list"].parse({ roomId: "room-1" }).roomId).toBe("room-1")
  })

  test("reactions name a room, and one event when a single wake is in question (§8, §11)", () => {
    const schema = COMMAND_PAYLOAD_SCHEMAS["reactions.list"]
    expect(schema.parse({ roomId: "room-1" }).eventId).toBeUndefined()
    expect(schema.parse({ roomId: "room-1", eventId: "change-1" }).eventId).toBe("change-1")
  })

  test("an install names either a catalog row or a pasted link, never both (§9, §11)", () => {
    const schema = COMMAND_PAYLOAD_SCHEMAS["market.install"]
    expect(schema.parse({ entryId: "starter-duck" })).toEqual({ entryId: "starter-duck" })
    expect(schema.parse({ source: "https://github.com/x/y" })).toEqual({
      source: "https://github.com/x/y",
    })
    expect(() =>
      schema.parse({ entryId: "starter-duck", source: "https://github.com/x/y" }),
    ).toThrow()
    expect(COMMAND_PAYLOAD_SCHEMAS["market.list"].parse({ kind: "skill" }).kind).toBe("skill")
  })

  test("the sheet commands carry no payload, and a settings write carries its key beside it (§11)", () => {
    expect(COMMAND_PAYLOAD_SCHEMAS["providers.list"].parse({})).toEqual({})
    const write = COMMAND_PAYLOAD_SCHEMAS["settings.set"].parse({
      settings: {
        providers: { anthropic: { models: { hidden: [] } } },
        capabilityDefaults: {},
        mcp: { servers: {} },
        saveFolders: {},
        definitionFolders: [],
      },
      key: { provider: "anthropic", value: "sk-test" },
    })
    expect(write.key?.value).toBe("sk-test")
  })

  test("a save names one message or one surface version through a target (§10, §11)", () => {
    const schema = COMMAND_PAYLOAD_SCHEMAS["save.run"]
    expect(schema.parse({ target: "markdown", kind: "message", id: "msg-1" }).kind).toBe("message")
    expect(() => schema.parse({ target: "markdown", kind: "surface" })).toThrow()
  })
})

describe("who answers a command", () => {
  test("a command belongs to the core or to a plugin, never both (§11)", () => {
    const core: readonly string[] = CORE_COMMAND_NAMES
    const plugin = COMMAND_NAMES.filter((name) => !core.includes(name))
    expect([...core, ...plugin].sort()).toEqual([...COMMAND_NAMES].sort())
    expect(new Set([...core, ...plugin]).size).toBe(COMMAND_NAMES.length)
    expect(plugin.length).toBeGreaterThan(0)
  })
})
