import { type RenderContext, type Renderable, type TextChunk } from "@opentui/core";
import type { Block, Chat, Message, Source } from "../data";
import { C, YOU, agent, bold, faint, faintItalic, fg, italic, micro, muted, mutedItalic } from "../theme";
import { column, text } from "../ui";
import { figure, gline, hiddenBody, table } from "./blocks";

export interface ThreadState {
	expandedDiffs: Set<string>;
	openHidden: Set<string>;
}

export const messageKey = (chat: Chat, index: number): string => `${chat.id}#${index}`;

/* ------------------------------------------------------------------ */
/* blocks                                                              */
/* ------------------------------------------------------------------ */

function renderBlock(ctx: RenderContext, block: Block): Renderable[] {
	const out: Renderable[] = [];
	out.push(text(ctx, [micro(block.label), block.note ? faint(`  ${block.note}`) : faint("")], { wrapMode: "none", height: 1, marginTop: 1 }));

	switch (block.kind) {
		case "summary": {
			if (block.title) out.push(text(ctx, bold(fg(C.ink)(block.title)), { wrapMode: "word", width: "100%" }));
			for (const item of block.items ?? []) {
				if (typeof item === "string") out.push(text(ctx, [faint("· "), fg(C.slate)(item)], { wrapMode: "word", width: "100%" }));
			}
			break;
		}
		case "video": {
			out.push(
				text(ctx, [faint("▶ "), bold(fg(C.ink)(block.title ?? "video")), faint(block.dur ? `  ${block.dur}` : "")], {
					wrapMode: "none",
					height: 1,

				}),
			);
			if (block.metaLine) out.push(text(ctx, faint(block.metaLine), { wrapMode: "none", height: 1 }));
			break;
		}
		case "deck": {
			out.push(text(ctx, bold(fg(C.ink)(block.title ?? "deck")), { wrapMode: "word", width: "100%" }));
			if (block.meta) out.push(text(ctx, faint(block.meta), { wrapMode: "none", height: 1 }));
			const pct = block.pct ?? 0;
			const filled = Math.round((pct / 100) * 20);
			out.push(
				gline(ctx, [fg(C.slate)("█".repeat(filled)), faint("░".repeat(Math.max(0, 20 - filled))), faint(`  ${pct}%`)], {
					wrapMode: "none",
					height: 1,
				}),
			);
			for (const line of block.lines ?? []) out.push(text(ctx, muted(line), { wrapMode: "word", width: "100%" }));
			break;
		}
		case "image": {
			if (block.title) out.push(text(ctx, bold(fg(C.ink)(block.title)), { wrapMode: "word", width: "100%" }));
			for (const line of block.lines ?? []) out.push(gline(ctx, faint(line), { wrapMode: "none" }));
			break;
		}
		case "table": {
			out.push(...table(ctx, { cols: block.cols ?? [], rows: block.rows ?? [] }));
			break;
		}
		case "stats": {
			const chunks: TextChunk[] = [];
			for (const item of block.items ?? []) {
				if (typeof item !== "object" || !("v" in item)) continue;
				if (chunks.length) chunks.push(faint("   "));
				chunks.push(bold(fg(C.ink)(item.v)), faint(` ${item.k}`));
			}
			out.push(gline(ctx, chunks));
			break;
		}
		case "diagram": {
			const nodes = block.nodes ?? [];
			const chunks: TextChunk[] = [];
			nodes.forEach((node, i) => {
				if (i) chunks.push(faint("  →  "));
				chunks.push(fg(C.slate)(node));
			});
			out.push(gline(ctx, chunks));
			break;
		}
		case "mermaid": {
			for (const line of block.lines ?? []) out.push(gline(ctx, fg(C.slate)(line), { wrapMode: "none" }));
			break;
		}
		case "grid": {
			for (const item of block.items ?? []) {
				if (typeof item !== "object" || !("t" in item)) continue;
				out.push(gline(ctx, [bold(fg(C.ink)(item.t)), faint(`  ${item.d}`)]));
			}
			break;
		}
		case "slides": {
			out.push(text(ctx, micro(block.kicker ?? "slides"), { wrapMode: "none", height: 1 }));
			out.push(text(ctx, bold(fg(C.ink)(block.title ?? "")), { wrapMode: "word", width: "100%" }));
			out.push(gline(ctx, [faint(`${block.i ?? 1} / ${block.n ?? 1}  ·  `), fg(C.slate)(block.foot ?? "next")], { wrapMode: "none", height: 1 }));
			break;
		}
		case "code": {
			if (block.title) out.push(text(ctx, italic(fg(C.slate)(block.title)), { wrapMode: "word", width: "100%" }));
			for (const line of block.lines ?? []) out.push(gline(ctx, fg(C.slate)(line), { wrapMode: "none" }));
			break;
		}
		case "warning": {
			out.push(gline(ctx, bold(fg(C.del)(block.title ?? "warning")), { wrapMode: "word" }));
			if (block.text) out.push(gline(ctx, muted(block.text), { wrapMode: "word" }));
			break;
		}
		default: {
			if (block.title) out.push(text(ctx, bold(fg(C.ink)(block.title)), { wrapMode: "word", width: "100%" }));
			if (block.text) out.push(text(ctx, muted(block.text), { wrapMode: "word", width: "100%" }));
			break;
		}
	}
	if (block.cap) out.push(text(ctx, faint(block.cap), { wrapMode: "word", width: "100%" }));
	return out;
}

function sourceBlock(ctx: RenderContext, source: Source): Renderable[] {
	const out: Renderable[] = [];
	out.push(
		text(ctx, [micro("source"), faint(`  ${source.domain} · ${source.path}`)], {
			wrapMode: "none",
			height: 1,
			marginTop: 1,

		}),
	);
	out.push(text(ctx, italic(faint(source.url)), { wrapMode: "none", height: 1 }));
	out.push(text(ctx, bold(fg(C.ink)(source.head)), { wrapMode: "word", width: "100%", marginTop: 1 }));
	out.push(gline(ctx, mutedItalic(source.quote)));
	for (const line of source.code) out.push(gline(ctx, fg(C.slate)(line), { wrapMode: "none" }));
	return out;
}

/* ------------------------------------------------------------------ */
/* one message body                                                    */
/* ------------------------------------------------------------------ */

function renderMessageBody(ctx: RenderContext, chat: Chat, message: Message, index: number, state: ThreadState): Renderable[] {
	const out: Renderable[] = [];
	const key = messageKey(chat, index);

	if (message.title) out.push(text(ctx, bold(fg(C.ink)(message.title)), { wrapMode: "word", width: "100%" }));
	if (message.blurb) out.push(text(ctx, muted(message.blurb), { wrapMode: "word", width: "100%" }));
	if (message.text) out.push(text(ctx, fg(C.slate)(message.text), { wrapMode: "word", width: "100%" }));

	if (message.refs?.length) {
		const refs = message.refs.map((ref) => (ref.kind === "agent" ? `@${ref.id}` : ref.id)).join(" · ");
		out.push(text(ctx, [faint("  ↳ "), italic(faint(refs))], { wrapMode: "none", height: 1, width: "100%" }));
	}

	if (message.figure) out.push(figure(ctx, message.figure, message.figcap));

	if (message.diff?.length) {
		const open = state.expandedDiffs.has(key);
		out.push(
			text(ctx, [faint(open ? "▾ " : "▸ "), faint(`${message.diff.length} diff lines`)], {
				wrapMode: "none",
				height: 1,
				marginTop: 1,
			}),
		);
		if (open) {
			for (const [kind, raw] of message.diff) {
				const color = kind === "add" ? C.add : kind === "del" ? C.del : kind === "hunk" ? C.muted : C.slate;
				out.push(gline(ctx, fg(color)(raw), { wrapMode: "none" }));
			}
		}
	}

	if (message.variants?.length) {
		out.push(text(ctx, micro("alternatives"), { wrapMode: "none", height: 1, marginTop: 1 }));
		for (const [title, note] of message.variants) {
			out.push(gline(ctx, [fg(C.slate)(title), faint(`  ${note}`)], { wrapMode: "word" }));
		}
	}

	for (const block of message.blocks ?? []) out.push(...renderBlock(ctx, block));
	if (message.source) out.push(...sourceBlock(ctx, message.source));

	if (message.cmd) {
		out.push(
			text(ctx, [faint("▸ "), italic(faint(message.cmd.cmd)), faint(`  ${message.cmd.label}`)], {
				wrapMode: "none",
				height: 1,
				marginTop: 1,
			}),
		);
	}

	if (message.hidden) {
		const open = state.openHidden.has(key);
		out.push(
			text(
				ctx,
				[
					faint(open ? "▾ " : "▸ "),
					micro("hidden"),
					faint(`  ${message.hidden.title}`),
					faint(open ? "" : `   ${message.hidden.promise}`),
				],
				{ wrapMode: "none", height: 1, marginTop: 1 },
			),
		);
		if (open) out.push(...hiddenBody(ctx, message.hidden.body));
	}

	if (message.foot) out.push(text(ctx, italic(faint(message.foot)), { wrapMode: "word", width: "100%", marginTop: 1 }));

	if (message.replies?.length) {
		const quotes = column(ctx, { width: "100%", flexShrink: 0, marginTop: 1 });
		for (const reply of message.replies) {
			quotes.add(text(ctx, [faint("> "), faint(bold(reply.who)), faint(`  ${reply.text}`)], { wrapMode: "none", height: 1, width: "100%" }));
		}
		out.push(quotes);
	}

	return out;
}

/* ------------------------------------------------------------------ */
/* the flow                                                            */
/* ------------------------------------------------------------------ */

export function buildThread(ctx: RenderContext, chat: Chat, state: ThreadState) {
	const flow = column(ctx, { width: "100%", flexShrink: 0, paddingBottom: 1 });

	chat.msgs.forEach((message, index) => {
		if (message.kind === "system") {
			flow.add(text(ctx, [faint("—  "), faintItalic(message.text ?? "")], { wrapMode: "word", width: "100%", marginTop: 1 }));
			return;
		}

		const info = message.kind === "you" ? YOU : agent(message.agent);
		const extras: TextChunk[] = [];
		if (message.kind === "edit" && message.file) extras.push(faint(`  ${message.file}`));
		if (message.kind === "edit" && message.stat) {
			const [add, del] = message.stat.split(" ");
			extras.push(faint("   "), fg(C.add)(add ?? ""), faint(" "), fg(C.del)(del ?? ""));
		}

		const block = column(ctx, { width: "100%", flexShrink: 0, marginTop: 1 });
		block.add(
			text(ctx, [fg(info.color)(bold(info.short)), faint(" "), bold(fg(C.ink)(info.name)), faint(message.when ? `  ${message.when}` : ""), ...extras], {
				wrapMode: "none",
				height: 1,
				width: "100%",

			}),
		);

		const parts = renderMessageBody(ctx, chat, message, index, state);
		if (parts.length) {
			const body = column(ctx, { width: "100%", flexShrink: 0, paddingLeft: 3, gap: 0 });
			for (const part of parts) body.add(part);
			block.add(body);
		}
		flow.add(block);
	});
	return flow;
}
