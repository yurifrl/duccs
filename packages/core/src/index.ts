export { type Core, type CoreOptions, type ProductionCoreOptions, createCore } from "./core"

export {
  createLogger,
  describeError,
  type LogEntry,
  type Logger,
  type LoggerOptions,
  type LogLevel,
  scopedLog,
} from "./log"

export { type DocumentStore, type DocumentStoreOptions, openDocumentStore } from "./storage/documents"
export {
  acquireLock,
  type LockOwner,
  readLockOwner,
  liveLockOwner,
  type StorageLock,
  StorageLockError,
} from "./storage/lock"
export {
  DOCUMENT_KIND_VERSIONS,
  DocumentKindError,
  MIGRATIONS,
  type Migration,
  type MigrationOptions,
  type MigrationResult,
  SchemaVersionError,
  assertDocumentKinds,
  migrate,
  pruneBackups,
} from "./storage/migrations"
export { createHookBus, type HookBus, type HookBusOptions, type HookEntry, isHookName } from "./hooks/bus"

export {
  createPluginHost,
  type LoadReport,
  type PluginFailure,
  type PluginHost,
  type PluginHostOptions,
  type BundledPlugin,
  type PluginOrigin,
} from "./plugins/host"
export { createTableSet, type RegistrationIds, type RegistrationTables } from "./plugins/registrations"
/** The gate the composition root checks its own bundled manifests against before shipping (§2). */
export { satisfiesBuildVersion } from "./plugins/manifest"

export {
  type ClientConnection,
  type ClientHub,
  type ClientHubOptions,
  type ClientSocket,
  createClientHub,
} from "./client/connection"
export {
  type CommandClient,
  type CommandHandler,
  type CommandTable,
  createCommandTable,
} from "./client/commands"

export { createDuckSession, type DuckSession, type TurnReport, type TurnRequest } from "./ducks/session"
export { type DuckRegistry, openDuckRegistry, versionDocumentId } from "./ducks/registry"
export { type RoutedWake, routeEvent, routeWakes } from "./ducks/router"
export { type ResolvedDuck, resolveDuck } from "./ducks/resolve"
export { createToolPipeline, type ToolPipeline } from "./ducks/tool-pipeline"
export { createWaitTable, type WaitTable } from "./engine/waits"
export { type RoomLog, openRoomLog } from "./rooms/log"
export { type RoomStore, openRoomStore } from "./rooms/rooms"
export { openSurfaceStore } from "./rooms/surfaces"
export { ensurePaths, resolvePaths } from "./storage/paths"
export { type WatchStore, openWatchStore } from "./rooms/watch"
