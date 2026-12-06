import { createModels, createProvider, envApiKeyAuth, type Model } from "@earendil-works/pi-ai";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { createRegistry, defineExtension, defineTool, Harness } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { obj, str } from "@earendil-works/pi-schema";
import { rmSync } from "node:fs";
import { partialMessage } from "./live.ts";

// The gateway hands the whole tool call over in one SSE delta, so this check answers the
// remaining question with a local OpenAI-compatible server that chunks the tool arguments.
const HTML = `<section><h1>Tides</h1>${"Tides rise because gravity pulls hardest on the water nearest the Moon. ".repeat(12)}</section>`;
const ARGUMENTS = JSON.stringify({ html: HTML });
const PIECES = 12;
const CHUNK = Math.ceil(ARGUMENTS.length / PIECES);
const DELAY_MS = 60;

process.env.SPIKE_FAKE_KEY = "local";

const sse = (event: unknown) => `data: ${JSON.stringify(event)}\n\n`;
let requests = 0;

const server = Bun.serve({
	port: 0,
	async fetch(request) {
		const url = new URL(request.url);
		if (!url.pathname.endsWith("/chat/completions")) return new Response("not found", { status: 404 });
		requests++;
		const toolRound = requests === 1;
		const base = { id: "chatcmpl-local", object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model: "local-sse" };
		const stream = new ReadableStream({
			async start(controller) {
				const encoder = new TextEncoder();
				const send = (delta: unknown, finish: string | null = null) => {
					controller.enqueue(encoder.encode(sse({ ...base, choices: [{ index: 0, delta, finish_reason: finish }] })));
				};
				if (!toolRound) {
					send({ role: "assistant", content: "stored." });
					send({}, "stop");
					controller.enqueue(encoder.encode("data: [DONE]\n\n"));
					controller.close();
					return;
				}
				send({ role: "assistant", content: "" });
				for (let offset = 0; offset < ARGUMENTS.length; offset += CHUNK) {
					const piece = ARGUMENTS.slice(offset, offset + CHUNK);
					send({ tool_calls: [{ index: 0, id: "call_local", type: "function", function: { name: "render", arguments: piece } }] });
					await Bun.sleep(DELAY_MS);
				}
				send({}, "tool_calls");
				controller.enqueue(encoder.encode("data: [DONE]\n\n"));
				controller.close();
			},
		});
		return new Response(stream, { headers: { "content-type": "text/event-stream" } });
	},
});

const model: Model<"openai-completions"> = {
	id: "local-sse",
	name: "Local SSE",
	api: "openai-completions",
	provider: "local",
	baseUrl: `http://127.0.0.1:${server.port}/v1`,
	reasoning: false,
	input: ["text"],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 32_000,
	maxTokens: 4_096,
};

const models = createModels();
models.setProvider(
	createProvider({
		id: "local",
		name: "local sse",
		baseUrl: model.baseUrl,
		auth: { apiKey: envApiKeyAuth("local key", ["SPIKE_FAKE_KEY"]) },
		models: [model],
		api: openAICompletionsApi(),
	}),
);

const render = defineTool({
	name: "render",
	description: "Render an HTML document on the canvas",
	parameters: obj({ html: str() }),
	execute: async (args: { html: string }) => ({
		output: [{ type: "text", text: `rendered chars=${args.html.length}` }],
	}),
});

const registry = createRegistry();
registry.install(defineExtension({ name: "spike", tools: [render] }));
rmSync("./check4b.sqlite", { force: true });
const storage = await openNodeSqliteStorage("./check4b.sqlite");
const harness = await Harness.open(storage, { models, registry }, context);
const root = await harness.root(context, { agent: { model: { provider: "local", modelId: "local-sse" } } });

const watch = await root.watch(context);
type Frame = { at: number; html: number; keys: string };
const frames: Frame[] = [];
let t0 = 0;
watch.start(async (call) => {
	if (call.kind !== "value") return;
	const message = partialMessage(call.value);
	if (!message) return;
	const block = message.content.find((entry) => entry.type === "toolCall");
	if (!block || block.type !== "toolCall") return;
	const args = block.arguments as { html?: unknown };
	frames.push({
		at: Date.now() - t0,
		html: typeof args.html === "string" ? args.html.length : 0,
		keys: Object.keys(block.arguments as object).join("|"),
	});
});

t0 = Date.now();
const submission = await root.submit({ type: "input", content: "Call render once." }, context);
const settled = await submission.wait(context);
await watch.stop();
server.stop(true);

console.log("settled:", settled.status, settled.type, "in", Date.now() - t0, "ms");
console.log("partial frames carrying a toolCall:", frames.length);
for (const frame of frames) console.log(`  +${frame.at}ms htmlLen=${frame.html} keys=${frame.keys}`);
const growing = frames.some((frame, index) => index > 0 && frame.html > (frames[index - 1]?.html ?? 0));
console.log("html grew across frames:", growing, "| largest partial html:", Math.max(0, ...frames.map((frame) => frame.html)), "| final html:", HTML.length);
console.log("kinds =", (await root.entries({ order: "ascending" }, 20, undefined, context)).items.map((entry) => entry.kind).join(","));

await harness.close(context);
console.log("check4b:", frames.length > 1 && growing ? "PASS | partial tool arguments visible and growing" : "FAIL");
