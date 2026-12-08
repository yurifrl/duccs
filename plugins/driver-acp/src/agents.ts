import type { SessionConfigOption, SessionConfigSelect } from "@agentclientprotocol/sdk"
import { providerEntry, type CustomAgent, type ProjectPaths, type ProviderModel, type StatePort } from "@duck/contracts"
import { readSettingsFile } from "@duck/contracts/settings-file"

/** The id the source that lists the person's custom agents registers as (§3). */
export const ACP_PROVIDER_SOURCE_ID = "acp"

/**
 * The ACP agents the person added, as a turn reads them (§3): what the Custom ACP agent dialog
 * wrote, with the variables added to every turn on its provider folded in. Read from the settings
 * document on every call, so an agent added in the page runs without a restart; the module the
 * contract puts that read in is the one home of the file's location and shape (§11).
 */
export function configuredAgents(paths: Pick<ProjectPaths, "settingsFile">): CustomAgent[] {
  const settings = readSettingsFile(paths.settingsFile)
  return settings.customAgents.map((agent) => ({
    ...agent,
    env: { ...agent.env, ...providerEntry(settings, agent.id).env },
  }))
}

/** What this run has learned about one agent, as its provider's row shows it (§3). */
export interface AgentFacts {
  /** The models the agent's last session offered, in the order it listed them. */
  models?: ProviderModel[]
  /** The version the agent named for itself. */
  version?: string
  /** The last answer to the agent's own usage command. */
  usage?: string
}

/** Where one fact about an agent is kept, under this plugin's own prefix (§2); nothing writes it but this module. */
function factsKey(agentId: string, fact: keyof AgentFacts): string {
  return `acp:agent:${agentId}:${fact}`
}

/**
 * Keeps what this run learned about an agent for its provider's row (§3), a fact at a time: reading
 * the row starts no process, so what a turn saw is the only place the models and the version come
 * from, and the usage task is the only place the usage answer does.
 */
export async function rememberAgent(state: StatePort, agentId: string, facts: AgentFacts): Promise<void> {
  if (facts.models !== undefined) await state.set(factsKey(agentId, "models"), facts.models)
  if (facts.version !== undefined) await state.set(factsKey(agentId, "version"), facts.version)
  if (facts.usage !== undefined) await state.set(factsKey(agentId, "usage"), facts.usage)
}

/** What this run has learned about an agent (§3), for the row its provider source answers with. */
export async function seenFacts(state: StatePort, agentId: string): Promise<AgentFacts> {
  const [models, version, usage] = await Promise.all([
    state.get<ProviderModel[]>(factsKey(agentId, "models")),
    state.get<string>(factsKey(agentId, "version")),
    state.get<string>(factsKey(agentId, "usage")),
  ])
  return {
    ...(models === undefined ? {} : { models }),
    ...(version === undefined ? {} : { version }),
    ...(usage === undefined ? {} : { usage }),
  }
}

/** The model selector a session offers, when it offers one (§3): the option a duck's model names. */
export function modelOption(
  options: readonly SessionConfigOption[] | null | undefined,
): (SessionConfigOption & SessionConfigSelect) | undefined {
  return (options ?? []).find(
    (option): option is SessionConfigOption & SessionConfigSelect =>
      option.type === "select" && option.category === "model",
  )
}

/** The choices of a model selector, its groups flattened, in the order the agent lists them (§3). */
export function choicesOf(option: SessionConfigSelect): { value: string; name: string }[] {
  return option.options.flatMap((choice) => ("options" in choice ? choice.options : [choice]))
}

/** The models one session offers (§3): the ids a duck names in its `ModelRef`, and the names a list shows. */
export function modelsOf(options: readonly SessionConfigOption[] | null | undefined): ProviderModel[] {
  const option = modelOption(options)
  return option === undefined ? [] : choicesOf(option).map((choice) => ({ id: choice.value, name: choice.name }))
}
