import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai/models";
import { fauxProvider, fauxAssistantMessage } from "@earendil-works/pi-ai/providers/faux";
import { createRegistry, defineTool, defineExtension, Harness } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { obj, str } from "@earendil-works/pi-schema";

const mode = process.argv[2] as "safe" | "unsafe";
const db = process.argv[3]!;
const context = BACKGROUND_CONTEXT;

const slow = defineTool({
	name: "slow",
	description: "Takes five seconds",
	parameters: obj({ tag: str() }),
	replay: mode,
	execute: async (args) => {
		const { appendFileSync } = await import("node:fs");
		appendFileSync(process.argv[4] ?? "/dev/null", `rerun  ${args.tag}\n`);
		return { output: [{ type: "text", text: `slow done ${args.tag}` }] };
	},
});

const registry = createRegistry();
registry.install(defineExtension({ name: "spike", tools: [slow] }));
const faux = fauxProvider();
const models = createModels();
models.setProvider(faux.provider);
faux.setResponses([fauxAssistantMessage("recovered and answered")]);

const storage = await openNodeSqliteStorage(db);
const harness = await Harness.open(storage, { models, registry }, context);
const root = await harness.root(context);
harness.resume();
await root.waitForIdle(context);
const page = await root.entries({ order: "ascending" }, 30, undefined, context);
console.log("kinds =", page.items.map((r: any) => r.kind).join(","));
const tr = page.items.filter((r: any) => r.kind === "pi.tool-result");
for (const r of tr) console.log("tool-result =", JSON.stringify((r as any).data ?? (r as any)).slice(0, 300));
await harness.close(context);
