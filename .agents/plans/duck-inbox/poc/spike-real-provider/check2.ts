import { rmSync } from "node:fs";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { createRegistry, Harness } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { assistantText } from "./dump.ts";
import { partialMessage, partialText } from "./live.ts";
import { modelRef, models } from "./provider.ts";

rmSync("./check2.sqlite", { force: true });

const registry = createRegistry();
const storage = await openNodeSqliteStorage("./check2.sqlite");
const harness = await Harness.open(storage, { models, registry }, context);

const prompt = "Write four short sentences about how tides work. No tool calls.";

for (let run = 1; run <= 3; run++) {
	const conversation = await harness.createConversation({ ownership: { kind: "ownerless" }, agent: { model: modelRef } }, context);
	const watch = await conversation.watch(context);

	let t0 = 0;
	let firstGenerationMs = -1;
	let firstTextMs = -1;
	let updates = 0;
	let partialChars = 0;
	watch.start(async (call) => {
		if (call.kind !== "value") return;
		const view = call.value;
		const message = partialMessage(view);
		if (!message) return;
		updates++;
		if (firstGenerationMs < 0) firstGenerationMs = Date.now() - t0;
		const text = partialText(message);
		if (text.length > 0) {
			if (firstTextMs < 0) firstTextMs = Date.now() - t0;
			partialChars = Math.max(partialChars, text.length);
		}
	});

	t0 = Date.now();
	const submission = await conversation.submit({ type: "input", content: prompt }, context);
	const settled = await submission.wait(context);
	const settledMs = Date.now() - t0;
	await watch.stop();

	const view = await conversation.context(context);
	const answer = view.messages.map((message) => (message.role === "assistant" ? assistantText(message) : "")).join("");
	console.log(
		`run ${run}: settled=${settled.status}/${settled.type} settledMs=${settledMs} firstGenerationMs=${firstGenerationMs} firstTextMs=${firstTextMs} partialUpdates=${updates} maxPartialChars=${partialChars} answerChars=${answer.length}`,
	);
	console.log(`  answer: ${JSON.stringify(answer.slice(0, 160))}`);
}

await harness.close(context);
console.log("closed");
