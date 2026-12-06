import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { Harness, createRegistry, defineTool, defineExtension } from "@earendil-works/pi-durable";
import { fauxAssistantMessage, fauxProvider, fauxToolCall, createModels } from "@earendil-works/pi-ai";
import { obj, str } from "@earendil-works/pi-schema";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { rmSync } from "node:fs";

rmSync("./watch.sqlite", { force: true });

const slow = defineTool({
	name: "slow",
	description: "Streams output for a while",
	parameters: obj({ tag: str() }),
	execute: async (args: any, api: any) => {
		for (let i = 1; i <= 3; i++) {
			api.output(`chunk ${i} ${args.tag}\n`);
			await Bun.sleep(400);
		}
		return { output: [{ type: "text", text: `slow done ${args.tag}` }] };
	},
});

const registry = createRegistry();
registry.install(defineExtension({ name: "spike", tools: [slow] }));

const faux = fauxProvider();
const models = createModels();
models.setProvider(faux.provider);
faux.setResponses([
	fauxAssistantMessage(fauxToolCall("slow", { tag: "w1" }), { stopReason: "toolUse" }),
	fauxAssistantMessage("all done from the model"),
]);

const storage = await openNodeSqliteStorage("./watch.sqlite");
const harness = await Harness.open(storage, { models, registry }, context);
const root = await harness.root(context, { agent: { model: { provider: faux.provider.id, modelId: faux.getModel().id }, tools: [slow] } });

const watch = await root.watch(context);
console.log("watch at attach: entries =", watch.value.entries.length);

const seen: { status: string; out: string; gen: boolean; run: boolean; items: number }[] = [];
let peak = "";
watch.start(async (call: any) => {
	if (call.kind !== "value") return;
	const live = (call.value.docs as any)["pi.live"];
	const tool = live?.tools?.[0];
	const out = tool?.output ?? "";
	if (out.length > peak.length) peak = out;
	seen.push({ status: tool?.status ?? "-", out, gen: !!live?.generation, run: !!live?.run, items: call.value.entries.length });
});

const t0 = Date.now();
const sub = await root.submit({ type: "input", content: "go" }, context);
const settled = await sub.wait(context);
console.log("settled:", settled.status, "after", Date.now() - t0, "ms");
await Bun.sleep(300);
watch.stop();

console.log("watch value callbacks =", seen.length);
for (const s of seen) console.log("  run=" + s.run, "gen=" + s.gen, "tool=" + s.status, "items=" + s.items, "out=" + JSON.stringify(s.out));
console.log("peak tool output seen =", JSON.stringify(peak));
console.log("final entries =", (watch.value.entries as any[]).map((i: any) => i.kind).join(","));
await harness.close(context);
console.log("closed");
