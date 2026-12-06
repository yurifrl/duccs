import {
  createModels,
  createProvider,
  envApiKeyAuth,
  type Model,
  type MutableModels,
} from "@earendil-works/pi-ai"
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy"

/**
 * The model catalog the engine hands the driver at each request (§5, §11): providers, their credentials from the
 * environment, and the models each one serves. The composition root builds it from settings; the engine only reads it.
 */
export type EngineModels = MutableModels

/** An OpenAI-compatible provider: a gateway URL, the environment variables holding its key, and its models (§11). */
export interface OpenAICompatibleProvider {
  readonly id: string
  readonly name?: string
  readonly baseUrl: string
  /** Environment variables to read the key from, in order; the first one set wins (§11). */
  readonly apiKeys?: readonly string[]
  readonly models: readonly OpenAICompatibleModel[]
}

/** One model an OpenAI-compatible provider serves. */
export interface OpenAICompatibleModel {
  readonly id: string
  readonly name?: string
  readonly contextWindow?: number
  readonly maxTokens?: number
  readonly reasoning?: boolean
}

/** An empty catalog. */
export function createModelCatalog(): EngineModels {
  return createModels()
}

/** Register one OpenAI-compatible provider on a catalog (§11). */
export function addOpenAICompatible(
  catalog: EngineModels,
  provider: OpenAICompatibleProvider,
): void {
  const name = provider.name ?? provider.id
  const models = provider.models.map((model): Model<"openai-completions"> => ({
    id: model.id,
    name: model.name ?? model.id,
    api: "openai-completions",
    provider: provider.id,
    baseUrl: provider.baseUrl,
    reasoning: model.reasoning ?? false,
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: model.contextWindow ?? 128_000,
    maxTokens: model.maxTokens ?? 8_192,
    compat: { supportsDeveloperRole: false, supportsReasoningEffort: provider.models.some((m) => m.reasoning) },
  }))
  catalog.setProvider(
    createProvider({
      id: provider.id,
      name,
      baseUrl: provider.baseUrl,
      auth: { apiKey: envApiKeyAuth(name, provider.apiKeys ?? []) },
      models,
      api: openAICompletionsApi(),
    }),
  )
}
