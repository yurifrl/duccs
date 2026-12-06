/**
 * The engine adapter (§5): the one place in the product that knows `@earendil-works/pi-durable` exists, behind the
 * `Engine` port in `@duck/contracts`. `packages/app` opens the database once with `openEngineStorage`, hands it to
 * `createEngine`, and drives the port; everything else reads through `EngineHandle.reader`.
 */
export {
  createEngine,
  type EngineHandle,
  type EngineInit,
  type EngineReport,
} from "./adapter"
export { openEngineStorage, type EngineStorageOptions } from "./database"
export { createModelCatalog, addOpenAICompatible, type EngineModels } from "./model"
