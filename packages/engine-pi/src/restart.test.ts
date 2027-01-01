import { afterEach, describe, expect, test } from "bun:test"
import { spawn } from "node:child_process"
import { join } from "node:path"
import { once } from "node:events"

import type { EngineConfig, ParkedCall } from "@duck/contracts"
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/providers/faux"

import type { EngineHandle } from "./adapter"
import { config, dropFolders, echo, open, parkedCalls, scratch, scripted, words } from "./test-support"

afterEach(dropFolders)

const room = "room-1:duck-1"
const unfinishedRoom = "room-2:duck-2"

/**
 * Run the stand-in app until it reports its parked call, then kill it without warning. The kill is what the restart
 * claim is about: the process has no chance to flush anything (§5, §13).
 */
async function crashAfterParking(folder: string): Promise<ParkedCall[]> {
  const child = spawn(process.execPath, [join(import.meta.dir, "crash-child.ts"), folder], {
    stdio: ["ignore", "pipe", "pipe"],
  })
  let seen = ""
  const line = await new Promise<string>((resolve, reject) => {
    child.stdout.setEncoding("utf8")
    child.stdout.on("data", (chunk: string) => {
      seen += chunk
      const end = seen.indexOf("\n")
      if (end !== -1) resolve(seen.slice(0, end))
    })
    child.on("error", reject)
    child.on("exit", () => reject(new Error(`crash-child exited early: ${seen}`)))
  })
  const prefix = "parked "
  if (!line.startsWith(prefix)) throw new Error(`crash-child said: ${line}`)
  child.kill("SIGKILL")
  await once(child, "exit")
  const parked: ParkedCall[] = JSON.parse(line.slice(prefix.length))
  return parked
}

describe("a restart", () => {
  test("a call that was parked when the process died is still parked and can be answered", async () => {
    const folder = scratch()
    const [before] = await crashAfterParking(folder)
    expect(before?.name).toBe("echo")
    expect(before?.args).toEqual({ text: "crash" })
    // The durability the core cannot invent for itself: the call it must re-run is the one that declared it (§5).
    expect(before?.afterCrash).toBe("rerun")

    const { faux, models, model } = scripted()
    // Recovery asks the model once before the parked call is answered, and that attempt is dropped when the waiting
    // task takes over, so the answer is scripted twice: whichever run survives, the turn ends with it (§5).
    faux.setResponses([fauxAssistantMessage("after the crash"), fauxAssistantMessage("after the crash")])
    const engine = await open(folder, models)
    const resumed = await restore(engine, model)

    expect(resumed).toHaveLength(1)
    // The wait ref survives the restart whole: the same task and the same key are what the core answers (§5).
    expect(resumed[0]?.wait).toEqual(before?.wait)
    expect(resumed[0]?.callId).toBe(before?.callId)

    const waiting = resumed[0]
    if (waiting === undefined) throw new Error("the call was not parked after the restart")
    await engine.signal(waiting.wait, { output: "RE-RAN" })
    await engine.reader.idle(room)

    const entries = await engine.reader.entries(room)
    expect(entries.at(-1)?.content).toBe("after the crash")
    expect(entries.some((entry) => entry.content === "RE-RAN")).toBe(true)
    await engine.close()
  }, 30_000)

  test("an answer the engine cannot use is refused instead of waking the call with nothing", async () => {
    const { faux, models, model } = scripted()
    faux.setResponses([
      fauxAssistantMessage(fauxToolCall("echo", { text: "hi" }), { stopReason: "toolUse" }),
      fauxAssistantMessage("done"),
    ])
    const engine = await open(scratch(), models)
    await engine.configure(room, config(model))
    await engine.submit(room, words("go"), "ref-1")
    const [parked] = await parkedCalls(engine, room)
    if (parked === undefined) throw new Error("the call never parked")
    const wait = parked.wait

    // Not a tool result at all.
    await expect(engine.signal(wait, { nope: true })).rejects.toThrow(TypeError)
    // A task that does not exist: the call is already gone as far as the engine knows.
    await expect(
      engine.signal({ taskId: "999999", key: wait.key }, { output: "lost" }),
    ).rejects.toThrow(/not_found/)

    await engine.signal(wait, { output: "ANSWERED" })
    await engine.reader.idle(room)
    const entries = await engine.reader.entries(room)
    expect(entries.some((entry) => entry.content === "ANSWERED")).toBe(true)
    expect(entries.at(-1)?.content).toBe("done")
    await engine.close()
  }, 30_000)

  test("a parked call and an unfinished safe tool are both parked once resume returns", async () => {
    const folder = scratch()
    await crashAfterParking(folder)

    const { models, model } = scripted()
    const engine = await open(folder, models)
    await engine.configure(room, config(model, [{ ...echo, afterCrash: "rerun" }]))
    await engine.configure(unfinishedRoom, config(model, [{ ...echo, afterCrash: "rerun" }]))

    // The guarantee this asserts: `resume` returns by itself, with every task that can run on its own having run. The
    // parked call was already waiting, and the call the kill cut off mid-run was re-run by its own crash rule and parked;
    // nothing is left running, so both are readable as pending instead of the engine waiting on either (§5).
    await engine.resume()

    expect((await engine.reader.pending(room)).map((call) => call.args)).toEqual([{ text: "crash" }])
    expect((await engine.reader.pending(unfinishedRoom)).map((call) => call.args)).toEqual([
      { text: "unfinished" },
    ])
    await engine.close()
  }, 30_000)
})

/** What the core does on startup: configure the conversation again, then let the engine continue what it left (§5). */
async function restore(engine: EngineHandle, model: EngineConfig["model"]): Promise<ParkedCall[]> {
  await engine.configure(room, config(model, [{ ...echo, afterCrash: "rerun" }]))
  await engine.resume()
  return engine.reader.pending(room)
}
