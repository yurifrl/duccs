import { readFileSync } from "node:fs";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai/models";
import { fauxProvider, fauxAssistantMessage } from "@earendil-works/pi-ai/providers/faux";
import { createRegistry, defineSignal, defineTool, defineExtension, Harness } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { obj, str } from "@earendil-works/pi-schema";

const context = BACKGROUND_CONTEXT;
const Answer = defineSignal({ name: "spike.answer", version: 1, schema: obj({ text: str() }) });

const ask = defineTool({
	name: "ask",
	description: "Ask the person something and wait",
	parameters: obj({ q: str() }),
	replay: "safe",
	async execute(args, api) {
		const state = await api.readSignal(Answer, "answer", context);
		if (state?.kind === "value") return { output: [{ type: "text", text: `person said ${state.value.text}` }] };
		if (state?.kind === "expired") return { output: [{ type: "text", text: "expired" }], isError: true };
		return { kind: "sleep", checkpoint: {}, signals: [Answer.key("answer")] };
	},
});

const registry = createRegistry();
registry.install(defineExtension({ name: "spike", tools: [ask] }));
const faux = fauxProvider();
const models = createModels();
models.setProvider(faux.provider);
faux.setResponses([fauxAssistantMessage("answered after the signal")]);

const storage = await openNodeSqliteStorage("./park.sqlite");
const harness = await Harness.open(storage, { models, registry }, context);
const root = await harness.root(context);
const taskId = Number(readFileSync("./parked-task-id.txt", "utf8").trim());
const before = await root.entries({ order: "ascending" }, 20, undefined, context);
console.log("before signal:", before.items.map((r: any) => r.kind).join(","), "wake =", JSON.stringify(harness.wake()));
const delivered = await harness.signal(taskId as any, Answer, "answer", { text: "yes, 42" }, context);
console.log("signal result =", JSON.stringify(delivered));
harness.resume();
await root.waitForIdle(context);
const after = await root.entries({ order: "ascending" }, 20, undefined, context);
console.log("after signal:", after.items.map((r: any) => r.kind).join(","));
const tr = after.items.filter((r: any) => r.kind === "pi.tool-result")[0] as any;
console.log("tool-result =", JSON.stringify(tr?.data ?? null).slice(0, 300));
console.log("tool text =", JSON.stringify(tr?.model?.[0]?.content ?? null).slice(0, 300));
await harness.close(context);
