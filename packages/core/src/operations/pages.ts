import { isChannelTab, updatedPage } from "@duck/contracts"
import { roomTabs } from "../rooms/rooms"
import type { Core } from "../core"

export function registerPages({ commands, documents }: Pick<Core, "commands" | "documents">): void {
  commands.on("tab.list", async ({ roomId }) => {
    const tabs = await roomTabs(documents, roomId)
    return {
      tabs: tabs.filter(tab => tab.surfaceId === undefined),
      pages: tabs.filter(tab => !isChannelTab(tab)),
    }
  })

  commands.on("page.update", (update) => {
    const key = { kind: "tab" as const, id: update.tabId }
    return documents.mutate([{ ...key, expectedVersion: update.expectedVersion }], ([document]) => {
      const body = updatedPage(document?.body, update)
      return { unit: { documents: [{ ...key, body }] }, result: null }
    })
  })
}
