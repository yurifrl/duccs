import { rmSync } from "node:fs";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { createRegistry, defineExtension, defineTool, Harness } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { obj, str } from "@earendil-works/pi-schema";
import { modelRef, models } from "./provider.ts";
import { assistantText, entryKinds } from "./dump.ts";

const db = "./concurrent.sqlite";
rmSync(db, { force: true });
rmSync(`${db}-wal`, { force: true });
rmSync(`${db}-shm`, { force: true });

/** A tool whose answer the model cannot guess, so the reply proves the tool ran. */
const makeEcho = (name: string) =>
	defineTool({
		name,
		description: `Return the ${name} secret token`,
		parameters: obj({ tag: str() }),
		execute: async (args: { tag: string }) => ({
			output: [{ type: "text", text: `token=${name}-${args.tag.toUpperCase()}` }],
		}),
	});

const alpha = makeEcho("alpha");
const bravo = makeEcho("bravo");

const registry = createRegistry();
registry.install(defineExtension({ name: "spike", tools: [alpha, bravo] }));

const storage = await openNodeSqliteStorage(db);
const harness = await Harness.open(storage, { models, registry }, context);

const first = await harness.createConversation(
	{
		ownership: { kind: "ownerless" },
		agent: { model: modelRef, tools: [alpha], instructions: "You are the ALPHA agent. Never mention other agents." },
	},
	context,
);
const second = await harness.createConversation(
	{
		ownership: { kind: "ownerless" },
		agent: { model: modelRef, tools: [bravo], instructions: "You are the BRAVO agent. Never mention other agents." },
	},
	context,
);

const firstAgent = await first.agent(context);
const secondAgent = await second.agent(context);
console.log("conversation 1 tools =", firstAgent.tools.map((tool) => tool.name).join(","), "| instructions =", JSON.stringify(firstAgent.instructions));
console.log("conversation 2 tools =", secondAgent.tools.map((tool) => tool.name).join(","), "| instructions =", JSON.stringify(secondAgent.instructions));

const started = Date.now();
const firstRun = first
	.submit({ type: "input", content: "Call the alpha tool with tag='one', then reply with only the token it returned, and name the agent you are." }, context)
	.then((submission) => submission.wait(context));
const secondRun = second
	.submit({ type: "input", content: "Call the bravo tool with tag='two', then reply with only the token it returned, and name the agent you are." }, context)
	.then((submission) => submission.wait(context));
const [firstSettled, secondSettled] = await Promise.all([firstRun, secondRun]);
const elapsed = Date.now() - started;
console.log("both settled:", firstSettled.status, "/", secondSettled.status, "in", elapsed, "ms (concurrently)");

const firstView = await first.context(context);
const secondView = await second.context(context);
const firstAnswer = firstView.messages.flatMap((message) => (message.role === "assistant" ? [assistantText(message)] : [])).join(" ");
const secondAnswer = secondView.messages.flatMap((message) => (message.role === "assistant" ? [assistantText(message)] : [])).join(" ");
console.log("answer 1:", JSON.stringify(firstAnswer.slice(0, 200)));
console.log("answer 2:", JSON.stringify(secondAnswer.slice(0, 200)));
console.log("kinds 1 =", await entryKinds(first, context));
console.log("kinds 2 =", await entryKinds(second, context));
/** The `pi.system` entry data as JSON: the system message the model request is built from. */
const systemEntryJson = async (conversation: typeof first): Promise<string> => {
	const page = await conversation.entries({ order: "ascending" }, 20, undefined, context);
	const entry = page.items.find((item) => item.kind === "pi.system");
	return JSON.stringify(entry ?? {});
};
const firstSystem = await systemEntryJson(first);
const secondSystem = await systemEntryJson(second);
console.log("system 1 =", firstSystem.slice(0, 200));
console.log("system 2 =", secondSystem.slice(0, 200));

const firstCalledAlpha = firstView.messages.some(
	(message) => message.role === "toolResult" && message.toolName === "alpha",
);
const secondCalledBravo = secondView.messages.some(
	(message) => message.role === "toolResult" && message.toolName === "bravo",
);
const crossed =
	firstView.messages.some((message) => message.role === "toolResult" && message.toolName === "bravo") ||
	secondView.messages.some((message) => message.role === "toolResult" && message.toolName === "alpha");
const ownTokens = firstAnswer.includes("alpha-ONE") && secondAnswer.includes("bravo-TWO");
const crossTokens = firstAnswer.includes("bravo-") || secondAnswer.includes("alpha-");
const ownSystem = firstSystem.includes("ALPHA agent") && secondSystem.includes("BRAVO agent");
const crossSystem = firstSystem.includes("BRAVO") || secondSystem.includes("ALPHA");
const pass = firstCalledAlpha && secondCalledBravo && !crossed && ownTokens && !crossTokens && ownSystem && !crossSystem;
console.log(
	"check6:",
	pass ? "PASS" : "FAIL",
	`| alphaOnlyInFirst=${firstCalledAlpha} | bravoOnlyInSecond=${secondCalledBravo} | crossed=${crossed} | ownTokens=${ownTokens} | crossTokens=${crossTokens} | ownSystem=${ownSystem} | crossSystem=${crossSystem}`,
);

await harness.close(context);
console.log("closed");
