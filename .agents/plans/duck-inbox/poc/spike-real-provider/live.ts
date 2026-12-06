import type { AssistantMessage, ToolCall } from "@earendil-works/pi-ai";
import type { ConversationView, LiveState } from "@earendil-works/pi-durable";

/**
 * The `pi.live` document of a view, or undefined.
 * Unchecked cast: the stored document is written by the harness's own `LiveDoc` definition, which `LiveState` mirrors.
 */
export function live(view: ConversationView): LiveState | undefined {
	const doc = view.docs["pi.live"];
	if (!doc) return undefined;
	return doc as unknown as LiveState;
}

/**
 * The committed partial of the running generation, if any.
 * Unchecked cast: `JsonRepresentation<AssistantMessage>` is the same message shape as plain JSON.
 */
export function partialMessage(view: ConversationView): AssistantMessage | undefined {
	const message = live(view)?.generation?.message;
	if (!message) return undefined;
	return message as unknown as AssistantMessage;
}

/** Text blocks of a partial message, joined. */
export function partialText(message: AssistantMessage | undefined): string {
	if (!message) return "";
	return message.content
		.filter((block) => block.type === "text")
		.map((block) => block.text)
		.join("");
}

/** Tool calls of a partial message, arguments as far as they have streamed. */
export function partialToolCalls(message: AssistantMessage | undefined): ToolCall[] {
	if (!message) return [];
	return message.content.filter((block): block is ToolCall => block.type === "toolCall");
}
