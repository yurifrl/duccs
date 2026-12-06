import { describe, expect, test } from "bun:test"
import { WIRE_VERSION } from "../src/limits"
import {
  COMMAND_NAMES,
  COMMAND_PAYLOAD_SCHEMAS,
  EVENT_PAYLOAD_SCHEMAS,
  PLUGIN_FILE_PATH,
  REPLY_TYPE,
  ReplyFrameSchema,
  SURFACE_PAGE_PATH,
  WIRE_SOCKET_PATH,
  WIRE_TOKEN_PARAM,
  WireFrameSchema,
  type CommandReply,
  type WireCommand,
} from "../src/wire"

describe("COMMAND_PAYLOAD_SCHEMAS", () => {
  test("every command has a payload schema (§11)", () => {
    expect(Object.keys(COMMAND_PAYLOAD_SCHEMAS).sort()).toEqual([...COMMAND_NAMES].sort())
  })

  test("message.post carries a room, text and optional thread (§6, §11)", () => {
    const schema = COMMAND_PAYLOAD_SCHEMAS["message.post"]
    expect(
      schema.parse({ roomId: "room-1", text: "look", threadRoot: "msg-1" }).threadRoot,
    ).toBe("msg-1")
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
    expect(schema.parse({ duckId: "dana", version: 2 }).version).toBe(2)
    expect(() => schema.parse({ duckId: "dana", version: 0 })).toThrow()
  })

  test("a watch read names a room and answers its list (§4, §11)", () => {
    expect(COMMAND_PAYLOAD_SCHEMAS["watch.get"].parse({ roomId: "room-1" }).roomId).toBe("room-1")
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
    const reply: CommandReply<"files.search"> = {
      v: WIRE_VERSION,
      type: REPLY_TYPE,
      id: "cmd-1",
      ok: true,
      payload: { matches: [{ path: "src/a.ts" }] },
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
  test("a snapshot names the project, ships document envelopes and the views to import (§11, §12)", () => {
    const payload = EVENT_PAYLOAD_SCHEMAS.snapshot.parse({
      project: { name: "rubber-duck", root: "/tmp/rubber-duck" },
      documents: [{ kind: "room", id: "room-1", version: 3, body: { name: "Room" } }],
      views: [{ pluginId: "watcher", path: "dist/files-tab.js", tabTypes: ["files"] }],
    })
    expect(payload.project.name).toBe("rubber-duck")
    expect(payload.documents[0]?.version).toBe(3)
    expect(payload.views[0]?.tabTypes).toEqual(["files"])
  })

  test("a snapshot without a project is refused (§11)", () => {
    expect(() => EVENT_PAYLOAD_SCHEMAS.snapshot.parse({ documents: [], views: [] })).toThrow()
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
})

describe("transport constants", () => {
  test("the socket path and token parameter are the ones both ends agree on (§11)", () => {
    expect(WIRE_SOCKET_PATH).toBe("/ws")
    expect(WIRE_TOKEN_PARAM).toBe("token")
  })

  test("the plugin view and published page routes are the ones the server serves (§6, §11)", () => {
    expect(PLUGIN_FILE_PATH).toBe("/plugin")
    expect(SURFACE_PAGE_PATH).toBe("/page")
  })

  test("a duck's memories are their own write, because they are not part of its spec (§3, §11)", () => {
    const payload = COMMAND_PAYLOAD_SCHEMAS["duck.memory.set"].parse({
      duckId: "duck-1",
      entries: [{ id: "m1", text: "keeps a turn under 10 ms", at: 10 }],
    })
    expect(payload.entries).toHaveLength(1)
  })
})
