import { join } from "node:path"

import type {
  Capability,
  DuckDriver,
  DuckMemory,
  DuckSpec,
  ModelRef,
  ProjectPaths,
  PromptSection,
  Tool,
} from "@duck/contracts"

import { buildSections, joinSections } from "./prompt"

/**
 * A duck resolved into what a turn runs (§3): its prompt in the design's order,
 * the union of the tools its granted capabilities bring, the model to call and
 * the driver that runs it. A spec is data; everything here is looked up, never
 * compiled, so an edit lands on the duck's next turn.
 */

/** The live registration tables, read by id: a plugin loaded later is visible (§2, §3). */
export interface DuckCatalog {
  capabilities: Readonly<Record<string, Capability>>
  drivers: Readonly<Record<string, DuckDriver>>
}

export interface ResolvedDuck {
  spec: DuckSpec
  sections: PromptSection[]
  /** The sections joined in order: what `Engine.configure` receives. */
  system: string
  tools: Tool[]
  model: ModelRef
  /** `"model"` runs in the engine; a code driver returns its parts here (§3). */
  driver: "model" | DuckDriver
  conversationId: string
  /** The folders a duck may reach, mount path to absolute folder (§7). */
  mounts: Record<string, string>
}

export interface ResolveOptions {
  /** The room the duck answers in; its conversation is per room (§3, §5). */
  roomId: string
  catalog: DuckCatalog
  /** The app's default model, used by a duck that names none (§3, §11). */
  defaultModel?: ModelRef
  memories?: DuckMemory
  /** Adds the `prompt.build` hook's sections before the text is joined (§2). */
  addSections?: (sections: PromptSection[]) => Promise<PromptSection[]>
  /** The project's data folders, so a duck's mounts resolve inside them (§7). */
  paths: Pick<ProjectPaths, "rooms" | "ducks" | "skills">
}

/** One conversation per duck per room, named so the engine and the core agree (§5). */
export function conversationFor(roomId: string, duckId: string): string {
  return `${roomId}#${duckId}`
}

export async function resolveDuck(spec: DuckSpec, options: ResolveOptions): Promise<ResolvedDuck> {
  const granted = spec.capabilities
    .map((grant) => options.catalog.capabilities[grant.id])
    .filter((capability): capability is Capability => capability !== undefined)

  const sections = buildSections({
    spec,
    memories: options.memories?.entries.map((entry) => entry.text) ?? [],
    capabilities: granted,
  })
  const finalSections =
    options.addSections === undefined ? sections : await options.addSections(sections)

  const model = modelFor(spec.model, options.defaultModel)
  if (model === undefined) {
    throw new Error(`duck "${spec.id}" names no model and the app default model is unset`)
  }

  return {
    spec,
    sections: finalSections,
    system: joinSections(finalSections),
    tools: toolsOf(granted),
    model,
    driver: driverFor(spec, options.catalog),
    conversationId: conversationFor(options.roomId, spec.id),
    mounts: mountsFor(spec, options),
  }
}

function toolsOf(capabilities: readonly Capability[]): Tool[] {
  const byName = new Map<string, Tool>()
  for (const capability of capabilities) {
    for (const tool of capability.tools) if (!byName.has(tool.name)) byName.set(tool.name, tool)
  }
  return [...byName.values()]
}

/**
 * The model one duck runs: its own when it names one, else the app's default.
 * A duck that names a model but no thinking level inherits the default's, so
 * the level is a setting the app makes once and a duck may override (§3).
 */
function modelFor(own: ModelRef | undefined, fallback: ModelRef | undefined): ModelRef | undefined {
  const base = own ?? fallback
  if (base === undefined) return undefined
  if (base.thinking !== undefined) return base
  const thinking = fallback?.thinking
  return thinking === undefined ? base : { ...base, thinking }
}

function driverFor(spec: DuckSpec, catalog: DuckCatalog): "model" | DuckDriver {
  if (spec.driver === "model") return "model"
  const driver = catalog.drivers[spec.driver]
  if (driver === undefined) {
    throw new Error(`duck "${spec.id}" runs driver "${spec.driver}", which no plugin registered`)
  }
  return driver
}

/**
 * What a duck can reach (§7): `workspace` grants `/work` and `/home`, an attached
 * skill adds `/skills/<name>`, and the root's watch list is `/watch`. A mount a
 * duck did not earn is absent from its context.
 */
export function mountsFor(
  spec: DuckSpec,
  options: { roomId: string; paths: Pick<ProjectPaths, "rooms" | "ducks" | "skills"> },
): Record<string, string> {
  const mounts: Record<string, string> = {}
  const capabilityIds = spec.capabilities.map((grant) => grant.id)
  if (capabilityIds.includes("workspace")) {
    mounts["/work"] = join(options.paths.rooms, options.roomId, "work")
    mounts["/home"] = join(options.paths.ducks, spec.id, "home")
  }
  for (const skill of spec.skills) mounts[`/skills/${skill}`] = join(options.paths.skills, skill)
  return mounts
}

/** The room and duck a conversation id names; the inverse of `conversationFor`. */
export function parseConversation(conversationId: string): { roomId: string; duckId: string } {
  const at = conversationId.lastIndexOf("#")
  if (at <= 0 || at === conversationId.length - 1) {
    throw new Error(`"${conversationId}" is not a duck conversation id`)
  }
  return { roomId: conversationId.slice(0, at), duckId: conversationId.slice(at + 1) }
}
