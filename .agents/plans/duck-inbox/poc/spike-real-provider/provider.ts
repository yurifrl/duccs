import { createModels, createProvider, envApiKeyAuth, type Model } from "@earendil-works/pi-ai";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";

export const MODEL_ID = "deepseek-v4.1-flash-1017";
export const PROVIDER_ID = "aihub";

if (!process.env.AIHUB_API_KEY) {
	console.error("AIHUB_API_KEY is not set — stopping.");
	process.exit(2);
}

export const model: Model<"openai-completions"> = {
	id: MODEL_ID,
	name: "DeepSeek v4.1 Flash (aihub gateway)",
	api: "openai-completions",
	provider: PROVIDER_ID,
	baseUrl: "https://aihub-gateway.fbrai.dev/v1",
	reasoning: false,
	input: ["text"],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 128000,
	maxTokens: 4096,
	compat: { supportsDeveloperRole: false, supportsReasoningEffort: false },
};

export const provider = createProvider({
	id: PROVIDER_ID,
	name: "aihub gateway",
	baseUrl: model.baseUrl,
	auth: { apiKey: envApiKeyAuth("aihub gateway key", ["AIHUB_API_KEY"]) },
	models: [model],
	api: openAICompletionsApi(),
});

export const models = createModels();
models.setProvider(provider);

/** Model reference the durable harness expects in `agent.model`. */
export const modelRef = { provider: PROVIDER_ID, modelId: MODEL_ID };
