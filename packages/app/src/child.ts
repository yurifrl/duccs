import { createModels } from "@earendil-works/pi-ai/models"
import { fauxAssistantMessage, fauxProvider } from "@earendil-works/pi-ai/providers/faux"

import { start } from "./compose"

/**
 * The whole app, as the end-to-end test starts it (§1): the same composition
 * root, with the engine's scripted provider in place of a real model, so a test
 * can watch a save become a card and a duck's answer without a key (§5).
 *
 * It prints one line once everything runs — the port, the token and the model
 * ref a duck saved by the test should carry — and then stays up until it is
 * signalled.
 */

const dataDir = process.argv[2]
if (dataDir === undefined) throw new Error("usage: child <data folder>")

const faux = fauxProvider()
// One factory, so every turn answers the same way: a group may settle more than once in a run.
faux.setResponses([() => fauxAssistantMessage("Noted: the file changed.")])
const models = createModels()
models.setProvider(faux.provider)
const model = { provider: faux.provider.id, model: faux.getModel().id }

const running = await start({
  dataDir,
  models,
  settings: {
    providers: [],
    capabilityDefaults: {},
    mcp: { servers: {} },
    saveFolders: {},
    definitionFolders: [],
    defaultModel: model,
  },
})

process.stdout.write(
  `duck-ready ${JSON.stringify({ port: running.host.port, token: running.token, model })}\n`,
)

const stop = (): void => {
  void running.stop().finally(() => process.exit(0))
}
process.on("SIGINT", stop)
process.on("SIGTERM", stop)
