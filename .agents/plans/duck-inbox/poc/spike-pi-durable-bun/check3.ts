import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai/models";
import { fauxProvider, fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import { createRegistry, defineTool, defineExtension, Harness } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { obj, str } from "@earendil-works/pi-schema";

const context = BACKGROUND_CONTEXT;

const echo = defineTool({
	name: "echo_upper",
	description: "Uppercase some text",
	parameters: obj({ text: str() }),
	execute: async (args) => {
		console.log("[tool ran]", args.text);
		return { output: [{ type: "text", text: args.text.toUpperCase() }] };
	},
});

const registry = createRegistry();
registry.install(defineExtension({ name: "spike", tools: [echo] }));

const faux = fauxProvider();
const models = createModels();
models.setProvider(faux.provider);
const modelId = faux.getModel().id;
console.log("faux model =", faux.provider.id, modelId);
faux.setResponses([
	fauxAssistantMessage(fauxToolCall("echo_upper", { text: "hello bun" }), { stopReason: "toolUse" }),
	fauxAssistantMessage("the tool said HELLO BUN"),
]);

const storage = await openNodeSqliteStorage("./turn.sqlite");
const harness = await Harness.open(storage, { models, registry }, context);
const root = await harness.root(context, { agent: { model: { provider: faux.provider.id, modelId }, tools: [echo] } });
const submission = await root.submit({ type: "input", content: "use the tool" }, context);
const settled = await submission.wait(context);
console.log("settled:", settled.status, settled.type);
const page = await root.entries({ order: "ascending" }, 20, undefined, context);
console.log("kinds =", page.items.map((r: any) => r.kind).join(","));
await harness.close(context);
