import { rmSync } from "node:fs";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { createRegistry, defineExtension, defineTool, Harness } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { num, obj } from "@earendil-works/pi-schema";
import { assistantText, blockText, entryKinds, toolCalls } from "./dump.ts";
import { modelRef, models } from "./provider.ts";

rmSync("./check1.sqlite", { force: true });

const A = 391847;
const B = 582914;
const marker = `MARK-${Math.random().toString(16).slice(2, 10)}`;

const add = defineTool({
	name: "add",
	description: "Add two numbers. Returns the sum and a marker string that only this tool knows.",
	parameters: obj({ a: num(), b: num() }),
	execute: async (args: { a: number; b: number }) => {
		const sum = args.a + args.b;
		console.log(`[tool add ran] ${args.a} + ${args.b} = ${sum}`);
		return { output: [{ type: "text", text: `sum=${sum} marker=${marker}` }] };
	},
});

const registry = createRegistry();
registry.install(defineExtension({ name: "spike", tools: [add] }));

const storage = await openNodeSqliteStorage("./check1.sqlite");
const harness = await Harness.open(storage, { models, registry }, context);
const root = await harness.root(context, { agent: { model: modelRef } });

const t0 = Date.now();
const submission = await root.submit(
	{
		type: "input",
		content:
			`Call the add tool exactly once with a=${A} and b=${B}. ` +
			`Then reply with exactly this one line and nothing else: sum=<the tool's sum> marker=<the tool's marker>`,
	},
	context,
);
const settled = await submission.wait(context);
const settledMs = Date.now() - t0;

const view = await root.context(context);
console.log("settled:", settled.status, settled.type, "in", settledMs, "ms");
console.log("kinds =", await entryKinds(root, context));

let answer = "";
let sawToolCall = false;
for (const message of view.messages) {
	if (message.role === "assistant") {
		const calls = toolCalls(message).map((call) => `${call.name}(${JSON.stringify(call.arguments)})`);
		if (calls.length) sawToolCall = true;
		answer = assistantText(message) || answer;
		console.log("assistant:", JSON.stringify(assistantText(message).slice(0, 300)), calls.length ? "calls=" + calls.join(";") : "");
	} else if (message.role === "toolResult") {
		console.log("toolResult:", message.toolName, JSON.stringify(blockText(message)));
	}
}

const wantSum = String(A + B);
const pass = sawToolCall && answer.includes(marker) && answer.includes(wantSum);
console.log("expected: sum=" + wantSum, "marker=" + marker);
console.log("check1:", pass ? "PASS" : "FAIL", "| toolCalled=" + sawToolCall, "| markerInAnswer=" + answer.includes(marker), "| sumInAnswer=" + answer.includes(wantSum));

await harness.close(context);
console.log("closed");
