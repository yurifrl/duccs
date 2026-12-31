/**
 * The engine adapter (§5): the one place in the product that knows `@earendil-works/pi-durable` exists, behind the
 * `Engine` port in `@duck/contracts`. `packages/app` opens the selected database once, hands it to
 * `createEngine`, and drives the port; everything else reads through `EngineHandle.reader`.
 */
export {
  createEngine,
  openTransientEngine,
  type EngineHandle,
  type EngineInit,
  type EngineReport,
} from "./adapter"
export { openEngineStorage, type EngineStorageOptions } from "./database"
export { openPostgresStorage } from "./postgres"
export {
  addOpenAICompatible,
  AIHUB,
  availableModels,
  createModelCatalog,
  DEFAULT_REACTION_MODEL,
  REACTION_CHAIN,
  REACTION_FALLBACKS,
  reactionModel,
  type AvailableProvider,
  type EngineModels,
  type OpenAICompatibleModel,
  type OpenAICompatibleProvider,
} from "./model"
export { engineProviders } from "./providers"
