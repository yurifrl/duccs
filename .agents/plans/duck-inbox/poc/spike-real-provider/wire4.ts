/**
 * Wire evidence for check 4: how many SSE chunks carry tool-call arguments from the real gateway.
 * Speaks raw HTTP so nothing in pi-ai or pi-durable can be blamed for the shape.
 */

const key = process.env.AIHUB_API_KEY;
if (!key) {
	console.error("AIHUB_API_KEY is not set — stopping.");
	process.exit(2);
}

const body = {
	model: "deepseek-v4.1-flash-1017",
	messages: [
		{
			role: "user",
			content:
				"Call the write_doc tool exactly once: title must be 'wire', body must be 150 words of prose about tides.",
		},
	],
	stream: true,
	tools: [
		{
			type: "function",
			function: {
				name: "write_doc",
				description: "Store a document with a title and a body",
				parameters: {
					type: "object",
					properties: { title: { type: "string" }, body: { type: "string" } },
					required: ["title", "body"],
				},
			},
		},
	],
};

const response = await fetch("https://aihub-gateway.fbrai.dev/v1/chat/completions", {
	method: "POST",
	headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
	body: JSON.stringify(body),
});
if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);

let sseChunks = 0;
let argumentChunks = 0;
const lengths: number[] = [];
let pending = "";

for await (const bytes of response.body) {
	pending += new TextDecoder().decode(bytes);
	const lines = pending.split("\n");
	pending = lines.pop() ?? "";
	for (const line of lines) {
		if (!line.startsWith("data: ")) continue;
		const payload = line.slice(6).trim();
		if (payload === "[DONE]") continue;
		sseChunks++;
		const event = JSON.parse(payload) as {
			choices?: { delta?: { tool_calls?: { function?: { arguments?: string } }[] } }[];
		};
		for (const choice of event.choices ?? []) {
			for (const call of choice.delta?.tool_calls ?? []) {
				const piece = call.function?.arguments;
				if (piece === undefined) continue;
				argumentChunks++;
				lengths.push(piece.length);
			}
		}
	}
}

console.log("sse chunks:", sseChunks);
console.log("chunks carrying tool-call arguments:", argumentChunks);
console.log("argument piece lengths:", JSON.stringify(lengths));
