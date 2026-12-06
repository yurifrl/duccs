import type { Context } from "@earendil-works/chord/context";
import type { AssistantMessage, Message, ToolCall } from "@earendil-works/pi-ai";
import type { Conversation } from "@earendil-works/pi-durable";

/** Text of an assistant message, joining its text blocks. */
export function assistantText(message: AssistantMessage): string {
	return message.content
		.filter((block) => block.type === "text")
		.map((block) => block.text)
		.join("");
}

/** Tool calls of an assistant message. */
export function toolCalls(message: AssistantMessage): ToolCall[] {
	return message.content.filter((block): block is ToolCall => block.type === "toolCall");
}

/** Joined text of a message's content blocks, for a one-line transcript dump. */
export function blockText(message: Message): string {
	if (typeof message.content === "string") return message.content;
	return message.content
		.map((block) => (block.type === "text" ? block.text : `<${block.type}>`))
		.join("");
}

/** The entry kinds of a conversation, oldest first. */
export async function entryKinds(conversation: Conversation, context: Context): Promise<string> {
	const page = await conversation.entries({ order: "ascending" }, 50, undefined, context);
	return page.items.map((record) => record.kind).join(",");
}
