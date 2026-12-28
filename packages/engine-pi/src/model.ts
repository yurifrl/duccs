import {
  createModels,
  createProvider,
  defaultProviderAuthContext,
  envApiKeyAuth,
  type Model,
  type MutableModels,
  type RefreshModelsContext,
} from "@earendil-works/pi-ai"
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy"
import { cerebrasProvider } from "@earendil-works/pi-ai/providers/cerebras"
import { deepseekProvider } from "@earendil-works/pi-ai/providers/deepseek"
import { googleProvider } from "@earendil-works/pi-ai/providers/google"
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai"
import { openrouterProvider } from "@earendil-works/pi-ai/providers/openrouter"

import type { LogPort, ModelRef, SecretStore } from "@duck/contracts"

import { credentialStore } from "./credentials"

/**
 * The model catalog the engine hands the driver at each request (§5, §11): providers, their credentials from the
 * environment, and the models each one serves. The composition root builds it from settings; the engine only reads it.
 */
export type EngineModels = MutableModels

/** One model an OpenAI-compatible gateway serves (§11). */
export interface OpenAICompatibleModel {
  readonly id: string
  readonly name?: string
  readonly contextWindow?: number
  readonly maxTokens?: number
  readonly reasoning?: boolean
}

/** An OpenAI-compatible provider: a gateway URL, the environment variables holding its key, and its models (§11). */
export interface OpenAICompatibleProvider {
  readonly id: string
  readonly name?: string
  readonly baseUrl: string
  /** The environment variables the key is read from, first one set wins (§11). */
  readonly apiKeys?: readonly string[]
  /** The models to serve before the gateway's own listing arrives, or instead of it when there is none (§11). */
  readonly models: readonly OpenAICompatibleModel[]
  /** Read the served models from the gateway's `/models` endpoint, kept after the first fetch (§11). */
  readonly listModels?: boolean
}

/**
 * The gateway this build defaults to (§11), its listing read rather than shipped so a model the gateway
 * adds becomes selectable without a release. The seeded entry is the current default, which must keep
 * working when the listing is unreachable.
 */
export const AIHUB: OpenAICompatibleProvider = {
  id: "aihub",
  name: "AIHub",
  baseUrl: "https://aihub-gateway.fbrai.dev/v1",
  apiKeys: ["AIHUB_API_KEY", "WORK_AIHUB_API_KEY"],
  // A reasoning model spends its output limit on thinking first, and an entry that names none gets
  // the small default, so a turn that writes a page is cut off with nothing to post. The gateway
  // lists these under other ids, so its listing never fills this in.
  models: [
    { id: "deepseek-v4.1-flash-1017", reasoning: true, maxTokens: 65_536 },
    { id: "aihub/claude-haiku-5.5", reasoning: true, maxTokens: 65_536 },
  ],
  listModels: true,
}

/**
 * The reaction model, then the same request's fallbacks when its provider has no key or the catalog
 * does not serve it (§11). One place decides what a duck with no model set runs on; `DEFAULT_THINKING`
 * in the composition root is the level when neither names one.
 *
 * Measured with `packages/app/scripts/probe-models.ts` on 2026-12-06 over ten reaction turns per
 * model, time to the completed `post_block` call: deepseek-v4-flash on OpenRouter 3.2–3.6 s with
 * every run valid and none failed; gemini-3.1-flash-lite on OpenRouter 2.6–2.9 s but one run in ten
 * missed the deadline looping and another posted malformed arguments, so it follows rather than
 * leads; claude-haiku-5.5 on the AIHub gateway 4.6–4.9 s, deepseek-v4.1-flash-1017 there
 * 5.0–5.9 s; gemini-3.5-flash-lite on Google 0.9–2.6 s but out of quota in most runs. The gateway's
 * own gemini loops instead of stopping after its block, so it is not here.
 */
export const DEFAULT_REACTION_MODEL: ModelRef = {
  provider: "aihub",
  model: "deepseek-v4.1-flash-1017",
  thinking: "medium",
}

/**
 * The chain after the default, tried in order (§11). DeepSeek on the AIHub gateway is the author's
 * choice of default (2026-12-07). The gateway leads because it is the account that is funded: on 2026-12-06 the OpenRouter account ran out of credits, and a provider whose key is set
 * but whose requests answer 402 would otherwise be picked first. Its two models stay as fallbacks for
 * a machine without the gateway's key.
 */
export const REACTION_FALLBACKS: readonly ModelRef[] = [
  { provider: "aihub", model: "aihub/claude-haiku-5.5", thinking: "medium" },
  { provider: "openrouter", model: "deepseek/deepseek-v4-flash", thinking: "medium" },
  { provider: "openrouter", model: "google/gemini-3.1-flash-lite", thinking: "medium" },
  { provider: "google", model: "gemini-3.5-flash-lite", thinking: "medium" },
]

/** The reaction model and its fallbacks, in the order they are tried (§11). */
export const REACTION_CHAIN: readonly ModelRef[] = [DEFAULT_REACTION_MODEL, ...REACTION_FALLBACKS]

/**
 * The first model in the chain whose provider has a key in this environment and whose catalog serves
 * it, so a duck with no model set runs on a model that will actually answer (§11). Throws when none
 * can: a turn with no model would end silently, and the caller needs to say why.
 */
export async function reactionModel(catalog: EngineModels): Promise<ModelRef> {
  for (const ref of REACTION_CHAIN) {
    if (catalog.getModel(ref.provider, ref.model) === undefined) continue
    const auth = await catalog.getAuth(ref.provider).catch(() => undefined)
    if (auth !== undefined) return ref
  }
  throw new Error(
    `no reaction model available: none of ${REACTION_CHAIN.map((ref) => `${ref.provider}/${ref.model}`).join(", ")} has a key set`,
  )
}

/** One provider's models, as a settings page lists them (§11). No key is part of it. */
export interface AvailableProvider {
  readonly id: string
  readonly name: string
  readonly models: readonly OpenAICompatibleModel[]
}

/**
 * What this environment can run right now (§11): only providers whose key resolves, with the models
 * each one serves. A provider whose listing fails is left out rather than failing the whole list.
 */
export async function availableModels(catalog: EngineModels): Promise<readonly AvailableProvider[]> {
  // Refreshing reads the dynamic listings (the gateways' `/models`) and keeps them; a provider whose
  // fetch fails is reported here, not thrown, so its last-known or seeded models still answer.
  await catalog.refresh({ allowNetwork: true }).catch(() => undefined)
  const available: AvailableProvider[] = []
  for (const provider of catalog.getProviders()) {
    const models = await catalog.getAvailable(provider.id).catch(() => [])
    if (models.length === 0) continue
    available.push({
      id: provider.id,
      name: provider.name,
      models: models.map((model) => ({
        id: model.id,
        name: model.name,
        contextWindow: model.contextWindow,
        maxTokens: model.maxTokens,
        reasoning: model.reasoning || undefined,
      })),
    })
  }
  return available
}
/**
 * The catalog this build ships with (§11): every provider whose key is present, each with the models it
 * serves — pi-ai's own catalog where it has one, the gateway's listing where it does not.
 *
 * `secrets` is where the person's saved keys live. Handed over, a saved key owns its provider and the
 * environment answers only when nothing is saved; left out, the environment is the only source, which
 * is what a catalog built with nobody to ask for keys does. A store that cannot answer is said once
 * per provider in `log`, and the environment answers for it (§11).
 */
export function createModelCatalog(secrets?: SecretStore, log?: LogPort): EngineModels {
  const catalog = createModels({
    credentials: secrets === undefined ? undefined : credentialStore(secrets, log),
    // Only the injected store and environment may supply credentials. Even a new provider
    // asking Pi to discover a profile cannot inspect the deployment host's home directory.
    authContext: {
      env: defaultProviderAuthContext().env,
      async fileExists() { return false },
    },
  })
  for (const provider of [
    openaiProvider(),
    openrouterProvider(),
    cerebrasProvider(),
    deepseekProvider(),
    googleProvider(),
  ]) {
    catalog.setProvider(provider)
  }
  addOpenAICompatible(catalog, AIHUB)
  return catalog
}

/** Register one OpenAI-compatible provider on a catalog (§11). */
export function addOpenAICompatible(
  catalog: EngineModels,
  provider: OpenAICompatibleProvider,
): void {
  const name = provider.name ?? provider.id
  const model = (entry: OpenAICompatibleModel): Model<"openai-completions"> => ({
    id: entry.id,
    name: entry.name ?? entry.id,
    api: "openai-completions",
    provider: provider.id,
    baseUrl: provider.baseUrl,
    reasoning: entry.reasoning ?? false,
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: entry.contextWindow ?? 128_000,
    maxTokens: entry.maxTokens ?? 8_192,
    compat: {
      supportsDeveloperRole: false,
      supportsReasoningEffort: provider.models.some((entry) => entry.reasoning),
    },
  })
  catalog.setProvider(
    createProvider({
      id: provider.id,
      name,
      baseUrl: provider.baseUrl,
      auth: { apiKey: envApiKeyAuth(name, provider.apiKeys ?? []) },
      models: provider.models.map(model),
      api: openAICompletionsApi(),
      fetchModels: provider.listModels === true ? (context) => listGatewayModels(provider, context) : undefined,
    }),
  )
}

/** One entry of a gateway's `/models` listing, as the OpenAI-compatible gateways send it (§11). */
interface GatewayEntry {
  readonly id?: unknown
  readonly display_name?: unknown
  readonly capabilities?: {
    readonly mode?: unknown
    readonly max_tokens?: unknown
    readonly max_output_tokens?: unknown
    readonly supports_function_calling?: unknown
    readonly supports_reasoning?: unknown
  }
}

/** A positive finite number out of a listing field, or `undefined` when the gateway left it out (§11). */
function positive(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined
}

/**
 * The models a gateway serves, read from its `/models` endpoint (§11). Only chat models that can call a
 * tool are kept: the engine's whole job is tool use, so a listing entry that cannot take one is not a
 * model this product can run.
 */
async function listGatewayModels(
  provider: OpenAICompatibleProvider,
  context: RefreshModelsContext,
): Promise<readonly Model<"openai-completions">[]> {
  const credential = context.credential
  const key = credential?.type === "oauth" ? credential.access : credential?.key
  if (key === undefined) return []
  const response = await fetch(`${context.baseUrl ?? provider.baseUrl}/models`, {
    headers: { authorization: `Bearer ${key}` },
    signal: context.signal,
  })
  if (!response.ok) throw new Error(`${provider.id} listed no models: HTTP ${response.status}`)
  const body: unknown = await response.json()
  const entries = (body as { data?: unknown })?.data
  if (!Array.isArray(entries)) return []
  const models: Model<"openai-completions">[] = []
  for (const entry of entries as readonly GatewayEntry[]) {
    if (typeof entry.id !== "string" || entry.id === "") continue
    const capabilities = entry.capabilities ?? {}
    if (capabilities.mode !== undefined && capabilities.mode !== "chat") continue
    if (capabilities.supports_function_calling === false) continue
    const contextWindow = positive(capabilities.max_tokens) ?? 128_000
    models.push({
      id: entry.id,
      name: typeof entry.display_name === "string" ? entry.display_name : entry.id,
      api: "openai-completions",
      provider: provider.id,
      baseUrl: provider.baseUrl,
      reasoning: capabilities.supports_reasoning === true,
      input: ["text"],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow,
      maxTokens: positive(capabilities.max_output_tokens) ?? contextWindow,
      compat: {
        supportsDeveloperRole: false,
        supportsReasoningEffort: capabilities.supports_reasoning === true,
      },
    })
  }
  return models
}
