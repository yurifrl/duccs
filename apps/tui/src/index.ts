import { createCliRenderer } from "@opentui/core"
import { paper } from "./screen"
import { terminal as mount } from "./terminal"
import { composeViews } from "./views"

export { mount }

export async function main(): Promise<void> {
  if (!process.stdout.isTTY || !process.stdin.isTTY) throw new Error("ducc tui requires an interactive terminal")
  const { openClient, loadAlternatives } = await import("@duck/app/runtime")
  const views = composeViews(await loadAlternatives())
  let disconnected = false
  const stop = Promise.withResolvers<void>()
  const client = await openClient("tui", { onDisconnect() { disconnected = true; stop.resolve() } })
  try {
    const renderer = await createCliRenderer({ backgroundColor: process.env.NO_COLOR ? undefined : paper, exitOnCtrlC: false })
    try {
      const app = mount(renderer, client, stop.resolve, views)
      try {
        await Promise.race([stop.promise, renderer.closed])
      } finally {
        app.dispose()
      }
    } finally {
      renderer.destroy()
      await renderer.closed
    }
    if (disconnected) throw new Error("DUCC disconnected. Reopen ducc tui to reconnect.")
  } finally {
    await client.close()
  }
}
