import { mkdirSync } from "node:fs"
import { join } from "node:path"

import {
  MODEL_DRIVER_ID,
  type Capability,
  type DuckDriver,
  type DuckMemory,
  type DuckSpec,
  type ModelRef,
  type ProjectPaths,
  type PromptSection,
  type ProviderSource,
  type ResolvedSection,
  type Tool,
} from "@duck/contracts"

import { listProviders } from "../providers/dispatch"
import { type BuiltSection, buildSections, joinSections } from "./prompt"
import { readSkillIndex } from "./skills"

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
  /** Where the providers come from: the duck's model names one, and it names the driver (§2, §3). */
  providers: Readonly<Record<string, ProviderSource>>
}

export interface ResolvedDuck {
  spec: DuckSpec
  sections: ResolvedSection[]
  /** The sections joined in order: what `Engine.configure` receives. */
  system: string
  tools: Tool[]
  /** Which capability granted each tool, by tool name, for the workshop (§5, §8). */
  toolSources: Record<string, string>
  /** The model the duck runs; absent for a code duck, which calls none (§3). */
  model: ModelRef | undefined
  /** `"model"` runs in the engine; a driver a plugin registered runs the turn here (§3). */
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
  /** The project's folders, so a duck's mounts resolve inside them (§7). */
  paths: Pick<ProjectPaths, "rooms" | "ducks" | "skills">
}

/** One conversation per duck per room, named so the engine and the core agree (§5). */
export function conversationFor(roomId: string, duckId: string): string {
  return `${roomId}#${duckId}`
}

export async function resolveDuck(spec: DuckSpec, options: ResolveOptions): Promise<ResolvedDuck> {
  const grants = grantsFor(spec, options.catalog)

  const sections = buildSections({
    spec,
    memories: options.memories?.entries.map((entry) => entry.text) ?? [],
    capabilities: grants,
    skills: readSkillIndex(spec.skills, options.paths.skills),
  })
  const finalSections =
    options.addSections === undefined ? sections : await options.addSections(sections)

  const model = modelFor(spec.model, options.defaultModel)

  const mounts = mountsFor(spec, options)
  ensureMountDirs(mounts)

  return {
    spec,
    sections: finalSections.map(resolvedSection),
    system: joinSections(finalSections),
    tools: toolsOf(grants),
    toolSources: sourcesOf(grants),
    model,
    driver: await driverFor(spec, model, options.catalog),
    conversationId: conversationFor(options.roomId, spec.id),
    mounts,
  }
}

/** One section with where it came from: a hook's section names its own id (§8). */
function resolvedSection(section: PromptSection): ResolvedSection {
  const built = section as Partial<BuiltSection>
  const source = built.source ?? "hook"
  const sourceId = built.sourceId ?? (source === "hook" ? section.id : undefined)
  return {
    id: section.id,
    order: section.order,
    text: section.text,
    source,
    ...(sourceId === undefined ? {} : { sourceId }),
  }
}

/** One capability a duck's spec grants, resolved against what this build registered (§3). */
export interface DuckGrant {
  capability: Capability
  config: unknown
}

/**
 * The capabilities a duck's spec grants, in the order the spec names them, skipping any this
 * build does not have. The one place a grant becomes a capability, so the tools a duck holds
 * and the config each was granted to it are read from the same resolution (§3, §5).
 */
export function grantsFor(spec: DuckSpec, catalog: DuckCatalog): DuckGrant[] {
  return spec.capabilities.flatMap((grant) => {
    const capability = catalog.capabilities[grant.id]
    return capability === undefined ? [] : [{ capability, config: grant.config }]
  })
}

/** The tools a duck holds through its grants, each name once, first grant winning (§3, §5). */
export function toolsOf(grants: readonly DuckGrant[]): Tool[] {
  const byName = new Map<string, Tool>()
  for (const { capability } of grants) {
    for (const tool of capability.tools) if (!byName.has(tool.name)) byName.set(tool.name, tool)
  }
  return [...byName.values()]
}

/** The grant that put a tool in a duck's hands, or `undefined` when none did (§3, §5). */
export function grantOf(grants: readonly DuckGrant[], toolName: string): DuckGrant | undefined {
  return grants.find((grant) => grant.capability.tools.some((tool) => tool.name === toolName))
}

/** The capability that granted each tool, first grant winning, as `toolsOf` does (§8). */
function sourcesOf(grants: readonly DuckGrant[]): Record<string, string> {
  const sources: Record<string, string> = {}
  for (const { capability } of grants) {
    for (const tool of capability.tools) {
      if (sources[tool.name] === undefined) sources[tool.name] = capability.id
    }
  }
  return sources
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

/**
 * Which loop runs a duck (§3): a duck that is code names its own driver, and every other duck runs on
 * the driver of the provider its model names. A provider no source lists is refused by name, as a
 * driver nobody registered is, so a turn that cannot run says why in one line instead of landing on
 * the engine with a model it cannot serve.
 */
async function driverFor(
  spec: DuckSpec,
  model: ModelRef | undefined,
  catalog: DuckCatalog,
): Promise<"model" | DuckDriver> {
  if (spec.driver !== undefined) return registered(`duck "${spec.id}"`, spec.driver, catalog)
  if (model === undefined) {
    throw new Error(`duck "${spec.id}" names no model and the app default model is unset`)
  }
  const listed = await listProviders(Object.values(catalog.providers))
  const provider = listed.find((row) => row.id === model.provider)
  if (provider === undefined) {
    throw new Error(`duck "${spec.id}" names provider "${model.provider}", which no source lists`)
  }
  return registered(`provider "${provider.id}"`, provider.driver, catalog)
}

function registered(owner: string, driverId: string, catalog: DuckCatalog): "model" | DuckDriver {
  // The engine's loop is built in, so no table holds it and no plugin can take it away.
  if (driverId === MODEL_DRIVER_ID) return MODEL_DRIVER_ID
  const driver = catalog.drivers[driverId]
  if (driver === undefined) {
    throw new Error(`${owner} runs driver "${driverId}", which no plugin registered`)
  }
  return driver
}

/**
 * What a duck can reach (§7): `workspace` grants `/work` and `/home`, and an
 * attached skill adds `/skills/<name>`. A mount a duck did not earn is absent
 * from its context.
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

/**
 * Makes the folders a duck writes into exist before a turn runs: `/work` and
 * `/home` are the core's own and are created on demand. `/watch` and `/skills`
 * belong to the project and the install, so a missing one stays missing — a
 * duck is told there is no such folder rather than handed an empty one.
 */
function ensureMountDirs(mounts: Record<string, string>): void {
  for (const mount of ["/work", "/home"]) {
    const dir = mounts[mount]
    if (dir !== undefined) mkdirSync(dir, { recursive: true })
  }
}

/** The room and duck a conversation id names; the inverse of `conversationFor`. */
export function parseConversation(conversationId: string): { roomId: string; duckId: string } {
  const at = conversationId.lastIndexOf("#")
  if (at <= 0 || at === conversationId.length - 1) {
    throw new Error(`"${conversationId}" is not a duck conversation id`)
  }
  return { roomId: conversationId.slice(0, at), duckId: conversationId.slice(at + 1) }
}
