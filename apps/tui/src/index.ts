import { join } from "node:path"
import { Preferences } from "./config"
import { createCliRenderer } from "@opentui/core"
import { paper } from "./screen"
import { terminal as mount } from "./terminal"
import { composeViews } from "./views"

export { mount }

export async function main(): Promise<void> {
  if (!process.stdout.isTTY || !process.stdin.isTTY) throw new Error("ducc tui requires an interactive terminal")
  const { openClient, loadAlternatives, resolveConfigDir } = await import("@duck/app/runtime")
  const preferences = new Preferences(
    join(resolveConfigDir(process.env, "Ducc"), "config.yaml"),
    join(resolveConfigDir(), "tui.json"),
  )
  const views = composeViews(await loadAlternatives())
  let disconnected = false
  const stop = Promise.withResolvers<void>()
  const client = await openClient("tui", { onDisconnect() { disconnected = true; stop.resolve() } })
  try {
    const renderer = await createCliRenderer({ backgroundColor: process.env.NO_COLOR ? undefined : paper, exitOnCtrlC: false })
    try {
      const app = mount(renderer, client, stop.resolve, views, preferences)
      try {
        await Promise.race([stop.promise, renderer.closed])
      } finally {
        app.dispose()
      }
    } finally {
      renderer.destroy()
      await renderer.closed
    }
    if (disconnected) throw new Error("DUCCS disconnected. Reopen ducc tui to reconnect.")
  } finally {
    await client.close()
  }
}
