/**
 * Check 4: does `watch` expose tool-call arguments while the model is still writing them?
 * Real gateway, tool `render(html: string)`, about 300 words of HTML asked for.
 */
import { rmSync } from "node:fs";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import type { ToolCall } from "@earendil-works/pi-ai";
import { createRegistry, defineExtension, defineTool, Harness } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { obj, str } from "@earendil-works/pi-schema";
import { entryKinds } from "./dump.ts";
import { partialMessage } from "./live.ts";
import { modelRef, models } from "./provider.ts";

rmSync("./check4.sqlite", { force: true });

const render = defineTool({
	name: "render",
	description: "Render an HTML document on the canvas",
	parameters: obj({ html: str() }),
	execute: async (args: { html: string }) => {
		console.log(`[tool render ran] htmlChars=${args.html.length} head=${JSON.stringify(args.html.slice(0, 60))}`);
		console.log(`[tool render ran] htmlTail=${JSON.stringify(args.html.slice(-60))}`);
		return { output: [{ type: "text", text: `rendered chars=${args.html.length}` }] };
	},
});

type Partial = { at: number; blocks: string; calls: ToolCall[] };
const partials: Partial[] = [];
let generationFrames = 0;
let t0 = 0;

const registry = createRegistry();
registry.install(defineExtension({ name: "spike", tools: [render] }));
const storage = await openNodeSqliteStorage("./check4.sqlite");
const harness = await Harness.open(storage, { models, registry }, context);
const root = await harness.root(context, { agent: { model: modelRef } });

const watch = await root.watch(context);
watch.start(async (call) => {
	if (call.kind !== "value") return;
	const message = partialMessage(call.value);
	if (!message) return;
	const blocks = message.content.map((block) => block.type).join("|");
	generationFrames++;
	const calls = message.content.filter((block): block is ToolCall => block.type === "toolCall");
	partials.push({ at: Date.now(), blocks, calls });
});

t0 = Date.now();
const submission = await root.submit(
	{
		type: "input",
		content:
			"Call the render tool exactly once: html must be one complete HTML document with about 300 words of visible prose about ocean tides. Then reply with only the tool's result, do not repeat the html.",
	},
	context,
);
const settled = await submission.wait(context);
await watch.stop();

console.log("settled:", settled.status, settled.type, "in", Date.now() - t0, "ms");
console.log(
	"generation frames:",
	generationFrames,
	"| frames with a toolCall:",
	partials.filter((frame) => frame.calls.length > 0).length,
);

const shapes = new Map<string, number>();
for (const frame of partials) shapes.set(frame.blocks, (shapes.get(frame.blocks) ?? 0) + 1);
console.log("block shapes:", [...shapes].map(([shape, count]) => `${shape || "<empty>"} x${count}`).join(" ; "));

let sawShortHtml = false;
let sawArgumentsChange = false;
let longest = 0;
let firstAt = -1;
const callFrames = partials.filter((frame) => frame.calls.length > 0);
for (let index = 0; index < callFrames.length; index++) {
	const frame = callFrames[index];
	const call = frame.calls[0];
	if (call === undefined) continue;
	const args = call.arguments as { html?: string };
	const html = typeof args.html === "string" ? args.html : "";
	if (firstAt < 0) firstAt = frame.at - t0;
	if (html.length > 0 && html.length < 100) sawShortHtml = true;
	const previous = callFrames[index - 1]?.calls[0];
	const previousArgs = previous?.arguments as { html?: string } | undefined;
	const previousHtml = typeof previousArgs?.html === "string" ? previousArgs.html : "";
	if (previous !== undefined && previousHtml !== html) sawArgumentsChange = true;
	longest = Math.max(longest, html.length);
	if (index < 10) {
		console.log(`  #${index} +${frame.at - t0}ms id=${call.id} htmlLen=${html.length} blocks=${frame.blocks}`);
	}
}
console.log("first partial toolCall at:", firstAt < 0 ? "none" : `${firstAt}ms`);
console.log(
	"max partial html chars:",
	longest,
	"| arguments changed across frames:",
	sawArgumentsChange,
	"| saw short-but-nonempty html:",
	sawShortHtml,
);

console.log("kinds =", await entryKinds(root, context));
const view = await root.context(context);
for (const message of view.messages) {
	if (message.role === "assistant") {
		for (const block of message.content) {
			if (block.type === "toolCall") {
				const args = block.arguments as { html?: string };
				const html = typeof args.html === "string" ? args.html : "";
				console.log(`committed toolCall: name=${block.name} htmlChars=${html.length}`);
			}
		}
	} else if (message.role === "toolResult") {
		console.log(`toolResult: ${message.toolName} ${JSON.stringify(message.content)}`);
	}
}

console.log(
	"check4: OBSERVED",
	`| partialToolArgumentsVisible=${callFrames.length > 0}`,
	`| generationFrames=${generationFrames}`,
	`| maxPartialHtmlChars=${longest}`,
	"| provider=aihub real network",
);

await harness.close(context);
console.log("closed");
