import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/providers/faux"

import { callStarted, config, echo, open, parkedCalls, scripted, words } from "./test-support"

/**
 * A stand-in for the app's process, used by the crash tests (§5, §13): it opens the engine, admits one turn that parks a
 * call and a second whose call has not parked yet, and then holds the process open so the test can kill it without
 * warning. Nothing here answers a call; that is the next process's job.
 */
const folder = process.argv[2]
if (folder === undefined) throw new Error("crash-child: pass the data folder")

const { faux, models, model } = scripted()
faux.setResponses([
  fauxAssistantMessage(fauxToolCall("echo", { text: "crash" }), { stopReason: "toolUse" }),
  fauxAssistantMessage(fauxToolCall("echo", { text: "unfinished" }), { stopReason: "toolUse" }),
])
const engine = await open(folder, models)
const parkedRoom = "room-1:duck-1"
await engine.configure(parkedRoom, config(model, [{ ...echo, afterCrash: "rerun" }]))
await engine.submit(parkedRoom, words("go"), "ref-1")
const parked = await parkedCalls(engine, parkedRoom)

// A second duck whose turn asked for its call and was cut off before the tool task parked: the crash lands mid-call, so
// recovery has to re-run a safe tool, not just find a call already waiting (§5).
const unfinishedRoom = "room-2:duck-2"
await engine.configure(unfinishedRoom, config(model, [{ ...echo, afterCrash: "rerun" }]))
await engine.submit(unfinishedRoom, words("go"), "ref-2")
await callStarted(engine, unfinishedRoom)

process.stdout.write(`parked ${JSON.stringify(parked)}\n`)
await new Promise(() => undefined)
