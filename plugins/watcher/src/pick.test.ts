import { describe, expect, test } from "bun:test"

import { ProjectPathsSchema } from "@duck/contracts"

import { type DialogResult, type DialogSpawner, dialogFor, filesPickHook, NO_DIALOG } from "./pick"

const DATA = "/Users/you/Library/Application Support/DUCC"

/** The core services this hook reads, with the data folder no pick may name (§12). */
const services = {
  paths: ProjectPathsSchema.parse({
    dataDir: DATA,
    database: `${DATA}/duck.sqlite`,
    lock: `${DATA}/duck.lock`,
    skills: `${DATA}/skills`,
    plugins: `${DATA}/plugins`,
    ducks: `${DATA}/ducks`,
    rooms: `${DATA}/rooms`,
    market: `${DATA}/market`,
    pub: `${DATA}/pub`,
    pictures: `${DATA}/pictures`,
    configDir: DATA,
    settingsFile: `${DATA}/settings.json`,
  }),
}

const PAYLOAD = { roomId: "one-pass" }
const DRAFT = { paths: [] as string[] }

/** A spawner that answers with one recorded result and keeps what it was asked to run. */
function answering(result: DialogResult): DialogSpawner & { runs: string[][] } {
  const runs: string[][] = []
  const spawner = (async (program: string, args: readonly string[], _signal: AbortSignal) => {
    runs.push([program, ...args])
    return result
  }) as DialogSpawner & { runs: string[][] }
  spawner.runs = runs
  return spawner
}

describe("files.pick", () => {
  test("answers every chosen path, once each, as the app stores it", async () => {
    const spawner = answering({
      code: 0,
      stdout: "/Users/you/src/a.go\n/Users/you/src/b.go\n/Users/you/src/a.go\n",
      stderr: "",
    })
    const hook = filesPickHook(services, { platform: "darwin", spawner })

    const picked = await hook.handler(PAYLOAD, DRAFT)

    expect(picked).toEqual({ paths: ["/Users/you/src/a.go", "/Users/you/src/b.go"] })
    expect(spawner.runs[0]?.[0]).toBe("osascript")
  })

  test("a dismissed dialog is no answer at all, not a failure", async () => {
    const hook = filesPickHook(services, {
      platform: "darwin",
      spawner: answering({ code: 1, stdout: "", stderr: "" }),
    })

    expect(await hook.handler(PAYLOAD, DRAFT)).toEqual({ paths: [] })
  })

  test("a dialog that fails says why, in one line", async () => {
    const hook = filesPickHook(services, {
      platform: "darwin",
      spawner: answering({ code: 1, stdout: "", stderr: "boom\ntrace\n" }),
    })

    expect(await hook.handler(PAYLOAD, DRAFT)).toEqual({
      error: "the file dialog failed: boom",
    })
  })

  test("drops a line that names no place on this computer", async () => {
    const hook = filesPickHook(services, {
      platform: "darwin",
      spawner: answering({ code: 0, stdout: "main.go\n/Users/you/src/a.go\n", stderr: "" }),
    })

    expect(await hook.handler(PAYLOAD, DRAFT)).toEqual({ paths: ["/Users/you/src/a.go"] })
  })

  test("drops the app's own data folder, which no watch may touch", async () => {
    const hook = filesPickHook(services, {
      platform: "darwin",
      spawner: answering({ code: 0, stdout: `${DATA}/rooms/one-pass\n`, stderr: "" }),
    })

    expect(await hook.handler(PAYLOAD, DRAFT)).toEqual({ paths: [] })
  })

  test("refuses a second dialog while one is open, then takes the next", async () => {
    let answer: (result: DialogResult) => void = () => undefined
    const held = new Promise<DialogResult>((resolve) => {
      answer = resolve
    })
    const hook = filesPickHook(services, { platform: "darwin", spawner: () => held })

    const first = hook.handler(PAYLOAD, DRAFT)
    expect(await hook.handler(PAYLOAD, DRAFT)).toEqual({
      error: "a file dialog is already open",
    })
    answer({ code: 0, stdout: "/Users/you/src/a.go\n", stderr: "" })
    expect(await first).toEqual({ paths: ["/Users/you/src/a.go"] })
    // The dialog closed, so the next press opens a new one.
    expect(await hook.handler(PAYLOAD, DRAFT)).toEqual({ paths: ["/Users/you/src/a.go"] })
  })

  test("a panel nobody answers is killed at the deadline and reads as a cancel", async () => {
    let signalled: AbortSignal | undefined
    const never: DialogSpawner = (_program, _args, signal) => {
      signalled = signal
      return new Promise<DialogResult>(() => undefined)
    }
    const hook = filesPickHook(services, { platform: "darwin", spawner: never, deadlineMs: 20 })

    expect(await hook.handler(PAYLOAD, DRAFT)).toEqual({ paths: [] })
    expect(signalled?.aborted).toBe(true)
    // The deadline ended the dialog, not the person: the next press opens a new one.
    expect(await hook.handler(PAYLOAD, DRAFT)).toEqual({ paths: [] })
  })

  test("a dialog program that is not installed reads as no dialog", async () => {
    const missing: DialogSpawner = () => {
      const error = new Error("spawn osascript ENOENT") as Error & { code: string }
      error.code = "ENOENT"
      return Promise.reject(error)
    }
    const hook = filesPickHook(services, { platform: "darwin", spawner: missing })

    expect(await hook.handler(PAYLOAD, DRAFT)).toEqual({ error: NO_DIALOG })
  })

  test("a platform with no dialog program says so without spawning anything", async () => {
    const spawner = answering({ code: 0, stdout: "/Users/you/src/a.go\n", stderr: "" })
    const hook = filesPickHook(services, {
      platform: "linux",
      spawner,
      which: () => null,
    })

    expect(await hook.handler(PAYLOAD, DRAFT)).toEqual({ error: NO_DIALOG })
    expect(spawner.runs).toEqual([])
  })
})

describe("dialogFor", () => {
  test("macOS drives NSOpenPanel through osascript", () => {
    const dialog = dialogFor("darwin", "/Users/you")

    expect(dialog?.program).toBe("osascript")
    expect(dialog?.args[3]).toContain("NSOpenPanel")
    expect(dialog?.args[3]).toContain("setCanChooseDirectories(true)")
    // A bare osascript has no bundle, so the panel needs an activation policy
    // to come up in front of the window that asked for it (§7).
    expect(dialog?.args[3]).toContain("NSApplicationActivationPolicyAccessory")
    expect(dialog?.args[3]).toContain("activateIgnoringOtherApps(true)")
    // The response is a bridged NSInteger, so it is compared to the bridged
    // constant; a bare `=== 1` never matches and the pick reads as a cancel.
    expect(dialog?.args[3]).toContain("$.NSModalResponseOK")
    // console.log in osascript writes to stderr, which the hook reads as the
    // failure text: a pick logged that way arrives as an empty answer (§7).
    expect(dialog?.args[3]).toContain("fileHandleWithStandardOutput")
    expect(dialog?.args[3]).not.toContain("console.log")
  })

  test("Linux takes the first of zenity and kdialog it finds", () => {
    const zenity = dialogFor("linux", "/home/you", (program) =>
      program === "zenity" ? "/usr/bin/zenity" : null,
    )
    expect(zenity?.program).toBe("/usr/bin/zenity")
    expect(zenity?.args).toContain("--multiple")

    const kdialog = dialogFor("linux", "/home/you", (program) =>
      program === "kdialog" ? "/usr/bin/kdialog" : null,
    )
    expect(kdialog?.program).toBe("/usr/bin/kdialog")
    expect(kdialog?.args).toContain("--separate-output")
  })

  test("Linux with neither program has no dialog", () => {
    expect(dialogFor("linux", "/home/you", () => null)).toBeUndefined()
  })

  test("Windows opens the forms dialog with several files", () => {
    const dialog = dialogFor("win32", "C:\\Users\\you")

    expect(dialog?.args[3]).toContain("Multiselect = $true")
  })

  test("any other platform has no dialog", () => {
    expect(dialogFor("freebsd", "/home/you")).toBeUndefined()
  })
})
