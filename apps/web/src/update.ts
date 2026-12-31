import type { AppUpdate, UpdateControlProps } from "@duck/ui"
import { useCallback, useEffect, useRef, useState } from "react"

/** Whatever can replace this copy of the app with a newer build. */
export interface Installer {
  /** The build that replaces this one, or nothing when this is the newest. */
  check(): Promise<AppUpdate | undefined>
  /** Installs the build the last check found. In the desktop app this ends with a restart. */
  install(heard: (percent: number) => void): Promise<void>
}

/** How often an open window asks again. It asks for the first time when it opens. */
const ASK_EVERY_MS = 30 * 60_000

/**
 * The desktop shell, which installs the copy this page runs in. It grants its two update
 * commands to this page's address alone. A page opened in a browser is not in the shell and has
 * nothing to install.
 */
export async function shellInstaller(): Promise<Installer | undefined> {
  if (!("__TAURI_INTERNALS__" in globalThis)) return undefined
  const { Channel, invoke } = await import("@tauri-apps/api/core")
  return {
    check: async () => (await invoke<AppUpdate | null>("update_check")) ?? undefined,
    install(heard) {
      const progress = new Channel<number>()
      progress.onmessage = heard
      return invoke<void>("update_install", { progress })
    },
  }
}

/**
 * What the rail's update control shows, or nothing while this is the newest build. A question
 * that fails is a machine that is offline or a build that follows no feed: neither is news, so
 * it shows nothing and the next question may be answered.
 */
export function useAppUpdate(find: () => Promise<Installer | undefined> = shellInstaller): Omit<UpdateControlProps, "top"> | undefined {
  const [update, setUpdate] = useState<AppUpdate>()
  const [installing, setInstalling] = useState<{ percent?: number }>()
  const [failure, setFailure] = useState<string>()
  const installer = useRef<Installer>(undefined)
  const busy = useRef(false)

  useEffect(() => {
    let open = true
    let timer: ReturnType<typeof setInterval> | undefined
    const ask = async () => {
      if (busy.current) return
      try {
        const found = await installer.current?.check()
        if (open && !busy.current) setUpdate(found)
      } catch {
        // Nothing to show.
      }
    }
    void find().then((found) => {
      if (!open || found === undefined) return
      installer.current = found
      void ask()
      timer = setInterval(ask, ASK_EVERY_MS)
    }, () => undefined)
    return () => {
      open = false
      clearInterval(timer)
    }
  }, [find])

  const onInstall = useCallback(async () => {
    const using = installer.current
    if (using === undefined || busy.current) return
    busy.current = true
    setFailure(undefined)
    setInstalling({})
    try {
      await using.install((percent) => setInstalling({ percent }))
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error))
    } finally {
      busy.current = false
      setInstalling(undefined)
    }
  }, [])

  return update === undefined ? undefined : { update, installing, failure, onInstall }
}
