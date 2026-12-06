/**
 * Check 5, producer half: submit a run whose tool sleeps, and stay alive until killed.
 * The tool appends "start <tag>" before sleeping and "finish <tag>" after, so the marker file
 * shows whether the process died while the tool was running.
 */
import { appendFileSync } from "node:fs";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { createRegistry, defineExtension, defineTool, Harness } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { obj, str } from "@earendil-works/pi-schema";
import { modelRef, models } from "./provider.ts";

const db = process.argv[2] ?? "./crash-real.sqlite";
const marker = process.argv[3] ?? "./marker-real.txt";

const stamp = defineTool({
	name: "stamp",
	description: "Stamp the given tag and return a receipt",
	parameters: obj({ tag: str() }),
	replay: "safe",
	execute: async (args: { tag: string }) => {
		appendFileSync(marker, `start ${args.tag}\n`);
		await Bun.sleep(5000);
		appendFileSync(marker, `finish ${args.tag}\n`);
		return { output: [{ type: "text", text: `receipt ${args.tag}` }] };
	},
});

const registry = createRegistry();
registry.install(defineExtension({ name: "spike", tools: [stamp] }));
const storage = await openNodeSqliteStorage(db);
const harness = await Harness.open(storage, { models, registry }, context);
const root = await harness.root(context, { agent: { model: modelRef } });

void root.submit(
	{ type: "input", content: "Call the stamp tool exactly once with tag='resume', then reply with only the tool's result." },
	context,
);
console.log("SUBMITTED");
await Bun.sleep(120_000);
