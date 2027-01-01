import { afterAll, beforeAll, expect, test } from "bun:test"
import type { AppUpdate } from "@duck/contracts"
import { act } from "react"
import type { Installer } from "./update"

let unregister: () => Promise<void>
beforeAll(async () => {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator")
  await GlobalRegistrator.register()
  unregister = () => GlobalRegistrator.unregister()
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true)
})
afterAll(async () => unregister())

const found: AppUpdate = { version: "0.3.0", current: "0.2.1", notes: "**Fixes**\n- a1 one\n" }

/** Renders the hook and keeps what it last returned. */
async function use(find: () => Promise<Installer | undefined>) {
  const { createRoot } = await import("react-dom/client")
  const { useAppUpdate } = await import("./update")
  const seen: { current: ReturnType<typeof useAppUpdate> } = { current: undefined }
  function Probe() {
    seen.current = useAppUpdate(find)
    return null
  }
  const root = createRoot(document.createElement("div"))
  await act(async () => root.render(<Probe />))
  return { seen, unmount: () => act(async () => root.unmount()) }
}

test("a page that nothing can update shows nothing", async () => {
  const { shellInstaller } = await import("./update")
  expect(await shellInstaller()).toBeUndefined()
  const hook = await use(async () => undefined)
  expect(hook.seen.current).toBeUndefined()
  await hook.unmount()
})

test("a newer build is shown as soon as the window opens, and installing it reports its progress", async () => {
  let finish = () => {}
  const heard: number[] = []
  const installer: Installer = {
    check: async () => found,
    install: (progress) => new Promise<void>((resolve) => {
      progress(40)
      heard.push(40)
      finish = resolve
    }),
  }
  const hook = await use(async () => installer)
  expect(hook.seen.current?.update).toEqual(found)
  expect(hook.seen.current?.installing).toBeUndefined()

  await act(async () => void hook.seen.current!.onInstall())
  expect(hook.seen.current?.installing).toEqual({ percent: 40 })
  await act(async () => finish())
  expect(hook.seen.current?.installing).toBeUndefined()
  expect(hook.seen.current?.failure).toBeUndefined()
  await hook.unmount()
})

test("a page in a browser asks the core, and an install that needs a restart says so afterwards", async () => {
  const { coreInstaller } = await import("./update")
  const waiting = { ...found, notes: "", blocked: "It is installed and starts the next time DUCCS does." }
  const asked: string[] = []
  let installed = false
  const hook = await use(async () => coreInstaller(async (id) => {
    asked.push(id)
    if (id === "update.install") {
      installed = true
      return { ok: true, payload: { installed: found.version } }
    }
    return { ok: true, payload: { current: found.current, update: installed ? waiting : found } }
  }))
  expect(hook.seen.current?.update).toEqual(found)

  await act(async () => void hook.seen.current!.onInstall())
  expect(asked).toEqual(["update.check", "update.install", "update.check"])
  expect(hook.seen.current?.update).toEqual(waiting)
  expect(hook.seen.current?.installing).toBeUndefined()
  await hook.unmount()

  const without = await use(async () => coreInstaller(async () => (
    { ok: false, error: { code: "usage", message: "Unknown command." } }
  )))
  expect(without.seen.current).toBeUndefined()
  await without.unmount()
})

test("a failed install keeps the build in view with the reason, and a failed question shows nothing", async () => {
  const hook = await use(async () => ({
    check: async () => found,
    install: async () => { throw "The download stopped." },
  }))
  await act(async () => void hook.seen.current!.onInstall())
  expect(hook.seen.current?.update).toEqual(found)
  expect(hook.seen.current?.failure).toBe("The download stopped.")
  await hook.unmount()

  const offline = await use(async () => ({
    check: async () => { throw new Error("offline") },
    install: async () => {},
  }))
  expect(offline.seen.current).toBeUndefined()
  await offline.unmount()
})

test("a failure that arrives with a check is shown until the next attempt", async () => {
  const attempt = Promise.withResolvers<void>()
  const failed = { ...found, failure: "the core did not stop in time" }
  const hook = await use(async () => ({ check: async () => failed, install: () => attempt.promise }))
  expect(hook.seen.current?.failure).toBe(failed.failure)
  await act(async () => void hook.seen.current!.onInstall())
  expect(hook.seen.current?.failure).toBeUndefined()
  await act(async () => attempt.resolve())
  await hook.unmount()
})

test("a failed install can be tried again, even when the feed cannot be reached in between", async () => {
  let checks = 0
  const second = Promise.withResolvers<void>()
  const attempts = [
    () => Promise.reject(new Error("The download stopped.")),
    () => second.promise,
  ]
  const hook = await use(async () => ({
    check: async () => {
      checks += 1
      if (checks > 1) throw new Error("offline")
      return found
    },
    install: () => attempts.shift()!(),
  }))
  await act(async () => void hook.seen.current!.onInstall())
  expect(checks).toBe(2)
  expect(hook.seen.current?.failure).toBe("The download stopped.")
  expect(hook.seen.current?.update).toEqual(found)

  await act(async () => void hook.seen.current!.onInstall())
  expect(attempts).toEqual([])
  expect(hook.seen.current?.installing).toEqual({})
  expect(hook.seen.current?.failure).toBeUndefined()
  await act(async () => second.resolve())
  expect(hook.seen.current?.installing).toBeUndefined()
  expect(hook.seen.current?.failure).toBeUndefined()
  await hook.unmount()
})
