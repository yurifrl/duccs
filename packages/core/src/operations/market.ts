import type { Market } from "../market/dispatch"
import type { Core } from "../core"

type Ports = Pick<Core, "commands"> & { market: Market }

export function registerMarket({ commands, market }: Ports): void {
  commands.on("market.list", async (payload) => ({ entries: await market.list(payload) }))

  commands.on("market.inspect", async (payload) => market.inspect(payload))

  commands.on("market.install", async (payload) => market.install(payload))

  commands.on("market.uninstall", async (payload) => {
    await market.uninstall(payload.entryId, payload.expectedCommit)
    return null
  })

  commands.on("market.update", ({ entryId, expectedVersion, expectedCommit }) =>
    market.update(entryId, expectedVersion, expectedCommit))
}
