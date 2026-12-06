import { rmSync } from "node:fs";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { createRegistry, Harness } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { partialMessage } from "./live.ts";
import { modelRef, models } from "./provider.ts";

rmSync("./check3.sqlite", { force: true });

const registry = createRegistry();
const storage = await openNodeSqliteStorage("./check3.sqlite");
const harness = await Harness.open(storage, { models, registry }, context);
const root = await harness.root(context, { agent: { model: modelRef } });

const watch = await root.watch(context);

type Frame = { at: number; text: string; thinking: string };
const frames: Frame[] = [];
let partialPayload: string | undefined;
let valueCalls = 0;
let t0 = 0;

watch.start(async (call) => {
	if (call.kind !== "value") return;
	valueCalls++;
	const message = partialMessage(call.value);
	if (!message) return;
	let text = "";
	let thinking = "";
	for (const block of message.content) {
		if (block.type === "text") text += block.text;
		else if (block.type === "thinking") thinking += block.thinking;
	}
	if (!partialPayload && text.length > 0) partialPayload = JSON.stringify(message);
	frames.push({ at: Date.now(), text, thinking });
});

t0 = Date.now();
const submission = await root.submit(
	{ type: "input", content: "Write one paragraph of about 200 words explaining how a bicycle derailleur works. Prose only, no lists, no tool calls." },
	context,
);
const settled = await submission.wait(context);
const settledMs = Date.now() - t0;
await watch.stop();

console.log("valueCalls:", valueCalls, "generationFrames:", frames.length, "settledMs:", settledMs);
console.log("first generation commit at:", frames[0] ? `${frames[0].at - t0}ms` : "none");
for (let index = 0; index < Math.min(frames.length, 8); index++) {
	const frame = frames[index];
	const previous = frames[index - 1];
	const gap = previous ? frame.at - previous.at : 0;
	console.log(
		`  #${index} +${frame.at - t0}ms gap=${gap}ms thinkingLen=${frame.thinking.length} textLen=${frame.text.length} thinkingPrefix=${previous ? frame.thinking.startsWith(previous.thinking) : true} textPrefix=${previous ? frame.text.startsWith(previous.text) : true}`,
	);
}

const gaps = frames.slice(1).map((frame, index) => frame.at - frames[index].at);
if (gaps.length) {
	const sorted = [...gaps].sort((a, b) => a - b);
	const median = sorted[Math.floor(sorted.length / 2)];
	const textFrames = frames.filter((frame) => frame.text.length > 0);
	console.log(`gaps: n=${gaps.length} min=${sorted[0]}ms median=${median}ms max=${sorted[sorted.length - 1]}ms`);
	console.log(`text-bearing frames=${textFrames.length}, first at ${textFrames[0] ? textFrames[0].at - t0 : -1}ms`);
	console.log(`partial payload (pi.live.generation.message), one line: ${(partialPayload ?? "none").slice(0, 400)}`);

	const monotone = frames.every(
		(frame, index) =>
			index === 0 ||
			(frame.thinking.startsWith(frames[index - 1].thinking) && frame.text.startsWith(frames[index - 1].text)),
	);
	console.log(
		"check3:",
		monotone ? "PASS" : "FAIL",
		`| everyFrameIsGrowingPrefix=${monotone} | medianCommitGap=${median}ms | commitsPerSecond=${(frames.length / (settledMs / 1000)).toFixed(1)}`,
	);
} else {
	console.log("check3: FAIL | no generation partial commits observed");
}

await harness.close(context);
console.log("closed");
