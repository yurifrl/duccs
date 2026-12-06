import { writeFileSync } from "node:fs";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai/models";
import { fauxProvider, fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import { createRegistry, defineSignal, defineTool, defineExtension, Harness } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { obj, str } from "@earendil-works/pi-schema";

const context = BACKGROUND_CONTEXT;
export const Answer = defineSignal({ name: "spike.answer", version: 1, schema: obj({ text: str() }) });

const ask = defineTool({
	name: "ask",
	description: "Ask the person something and wait",
	parameters: obj({ q: str() }),
	replay: "safe",
	async execute(args, api) {
		const state = await api.readSignal(Answer, "answer", context);
		if (state?.kind === "value") return { output: [{ type: "text", text: `person said ${state.value.text}` }] };
		if (state?.kind === "expired") return { output: [{ type: "text", text: "expired" }], isError: true };
		writeFileSync("./parked-task-id.txt", String(api.taskId));
		console.log("[parking]", api.taskId);
		return { kind: "sleep", checkpoint: {}, signals: [Answer.key("answer")] };
	},
});

const registry = createRegistry();
registry.install(defineExtension({ name: "spike", tools: [ask] }));
const faux = fauxProvider();
const models = createModels();
models.setProvider(faux.provider);
faux.setResponses([fauxAssistantMessage(fauxToolCall("ask", { q: "ok?" }), { stopReason: "toolUse" })]);

const storage = await openNodeSqliteStorage("./park.sqlite");
const harness = await Harness.open(storage, { models, registry }, context);
const root = await harness.root(context, { agent: { model: { provider: faux.provider.id, modelId: faux.getModel().id }, tools: [ask] } });
await root.submit({ type: "input", content: "ask me" }, context);
await Bun.sleep(1500);
const live: any = await root.inspect?.().catch?.(() => undefined);
const page = await root.entries({ order: "ascending" }, 20, undefined, context);
console.log("kinds =", page.items.map((r: any) => r.kind).join(","));
for (const r of page.items) console.log("  ", JSON.stringify(r).slice(0, 400));
console.log("harness.wake() =", JSON.stringify(harness.wake()));
await harness.close(context);
console.log("closed with task parked");
