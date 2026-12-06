import { appendFileSync } from "node:fs";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai/models";
import { fauxProvider, fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import { createRegistry, defineTool, defineExtension, Harness } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { obj, str } from "@earendil-works/pi-schema";

const mode = process.argv[2] as "safe" | "unsafe";
const db = process.argv[3]!;
const marker = process.argv[4]!;
const context = BACKGROUND_CONTEXT;

const slow = defineTool({
	name: "slow",
	description: "Takes five seconds",
	parameters: obj({ tag: str() }),
	replay: mode,
	execute: async (args) => {
		appendFileSync(marker, `start ${mode} ${args.tag}\n`);
		await Bun.sleep(5000);
		appendFileSync(marker, `finish ${mode} ${args.tag}\n`);
		return { output: [{ type: "text", text: `slow done ${args.tag}` }] };
	},
});

const registry = createRegistry();
registry.install(defineExtension({ name: "spike", tools: [slow] }));

const faux = fauxProvider();
const models = createModels();
models.setProvider(faux.provider);
faux.setResponses([fauxAssistantMessage(fauxToolCall("slow", { tag: "t1" }), { stopReason: "toolUse" })]);

const storage = await openNodeSqliteStorage(db);
const harness = await Harness.open(storage, { models, registry }, context);
const root = await harness.root(context, { agent: { model: { provider: faux.provider.id, modelId: faux.getModel().id }, tools: [slow] } });
void root.submit({ type: "input", content: "run the slow tool" }, context);
console.log("submitted, waiting for kill -9");
await Bun.sleep(60_000);
