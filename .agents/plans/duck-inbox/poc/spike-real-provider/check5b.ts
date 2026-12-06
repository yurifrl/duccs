/**
 * Check 5, consumer half: reopen the storage the killed process left behind, resume, and check that
 * the interrupted tool round was completed. The marker file counts tool executions across both processes.
 */
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { createRegistry, defineExtension, defineTool, Harness } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { obj, str } from "@earendil-works/pi-schema";
import { assistantText, blockText } from "./dump.ts";
import { models } from "./provider.ts";

const db = process.argv[2] ?? "./crash-real.sqlite";
const marker = process.argv[3] ?? "./marker-real.txt";
const markerBefore = existsSync(marker) ? readFileSync(marker, "utf8").trim().split("\n").filter(Boolean) : [];

const stamp = defineTool({
	name: "stamp",
	description: "Stamp the given tag and return a receipt",
	parameters: obj({ tag: str() }),
	replay: "safe",
	execute: async (args: { tag: string }) => {
		appendFileSync(marker, `rerun ${args.tag}\n`);
		return { output: [{ type: "text", text: `receipt ${args.tag}` }] };
	},
});

const registry = createRegistry();
registry.install(defineExtension({ name: "spike", tools: [stamp] }));
const storage = await openNodeSqliteStorage(db);
const harness = await Harness.open(storage, { models, registry }, context);
const root = await harness.root(context);

const started = Date.now();
harness.resume();
await root.waitForIdle(context);
const elapsed = Date.now() - started;

const page = await root.entries({ order: "ascending" }, 30, undefined, context);
console.log("recovered in", elapsed, "ms");
console.log("kinds =", page.items.map((entry) => entry.kind).join(","));

const view = await root.context(context);
for (const message of view.messages) {
	if (message.role === "toolResult") console.log(`toolResult: ${message.toolName} ${JSON.stringify(blockText(message))}`);
}
const answer = view.messages.flatMap((message) => (message.role === "assistant" ? [assistantText(message)] : [])).join(" ");
console.log("answer:", JSON.stringify(answer.slice(0, 200)));

const markerAfter = existsSync(marker) ? readFileSync(marker, "utf8").trim().split("\n").filter(Boolean) : [];
console.log("marker before resume =", JSON.stringify(markerBefore));
console.log("marker after resume  =", JSON.stringify(markerAfter));

const kinds = page.items.map((entry) => entry.kind);
const pass = kinds.includes("pi.tool-result") && answer.includes("receipt resume");
console.log(
	"check5:",
	pass ? "PASS" : "FAIL",
	`| toolResultCommitted=${kinds.includes("pi.tool-result")} | receiptInAnswer=${answer.includes("receipt resume")} | toolExecutions=${markerAfter.length}`,
);

await harness.close(context);
