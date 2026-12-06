import {
	InputRenderable,
	InputRenderableEvents,
	type BoxRenderable,
	type RenderContext,
	type TextChunk,
} from "@opentui/core";
import type { Chat, TabId } from "../data";
import { AGENTS, C, accent, agent, bg, bold, faint, fg, micro, muted } from "../theme";
import { box, clip, column, fit, row, scrollPane, text, vspace } from "../ui";

export const RAIL_WIDTH = 25;
export const CONTEXT_WIDTH = 28;
export const CONTEXT_MIN = 112;
export const RAIL_MIN = 76;

export const TABS: TabId[] = ["chat", "canvas", "files", "explain", "page"];

export function buildTopBar(ctx: RenderContext): BoxRenderable {
	const bar = row(ctx, { width: "100%", height: 1, justifyContent: "space-between", paddingLeft: 1, paddingRight: 1 });
	const left = row(ctx, { height: 1, gap: 1 });
	left.add(text(ctx, bold(fg(C.ink)("duck.")), { wrapMode: "none", height: 1 }));
	left.add(text(ctx, faint("pair-programming inbox"), { wrapMode: "none", height: 1 }));
	left.add(text(ctx, faint("· local"), { wrapMode: "none", height: 1 }));
	bar.add(left);
	bar.add(text(ctx, faint(".rubber-duck"), { wrapMode: "none", height: 1 }));
	return bar;
}

export function buildRoomBar(ctx: RenderContext, chat: Chat, tab: TabId, width: number): BoxRenderable {
	const bar = row(ctx, { width: "100%", height: 1, justifyContent: "space-between", paddingLeft: 1, paddingRight: 1 });
	const left = row(ctx, { height: 1, gap: 1 });
	left.add(text(ctx, bold(fg(C.ink)(`#${chat.id}`)), { wrapMode: "none", height: 1 }));
	if (width >= 104) left.add(text(ctx, faint(chat.tag), { wrapMode: "none", height: 1, flexShrink: 1 }));
	bar.add(left);

	const chunks: TextChunk[] = [];
	const shown = width >= 60 ? TABS : TABS.filter((id) => id === tab);
	shown.forEach((id, i) => {
		if (i > 0) chunks.push(faint("  "));
		if (id === tab) {
			chunks.push(accent("▍"));
			chunks.push(bold(fg(C.ink)(id)));
		} else {
			chunks.push(muted(id));
		}
	});
	bar.add(text(ctx, chunks, { wrapMode: "none", height: 1 }));
	return bar;
}

function sectionLine(textValue: string, count?: number | string, width = RAIL_WIDTH): TextChunk[] {
	const right = count === undefined ? "" : String(count);
	const left = ` ${textValue.toUpperCase()}`;
	const gap = Math.max(1, width - left.length - right.length - 1);
	const chunks: TextChunk[] = [micro(left)];
	if (right) chunks.push(faint(" ".repeat(gap) + right));
	return chunks;
}

export function buildRail(ctx: RenderContext, chats: Chat[], activeId: string): BoxRenderable {
	const rail = column(ctx, { width: RAIL_WIDTH, height: "100%", flexShrink: 0, paddingTop: 1 });
	rail.add(text(ctx, sectionLine("inbox", chats.length), { wrapMode: "none", height: 1 }));

	chats.forEach((chat, i) => {
		const last = i === chats.length - 1;
		const conn = last ? "└─" : "├─";
		const active = chat.id === activeId;
		const label = fit(` ${conn} ${clip(chat.id, RAIL_WIDTH - 9)}`, RAIL_WIDTH - 2);
		const dot = chat.unread ? "●" : " ";
		if (active) {
			rail.add(text(ctx, bg(C.accent)(bold(fg(C.paper)(label + " " + dot))), { wrapMode: "none", height: 1, width: "100%" }));
		} else {
			rail.add(text(ctx, [faint(label), chat.unread ? fg(C.slate)(` ${dot}`) : faint(` ${dot}`)], { wrapMode: "none", height: 1 }));
		}
	});

	rail.add(vspace(ctx, 1));
	rail.add(text(ctx, sectionLine("ducks", Object.keys(AGENTS).length), { wrapMode: "none", height: 1 }));
	const ids = Object.keys(AGENTS);
	ids.forEach((id, i) => {
		const a = agent(id);
		const last = i === ids.length - 1;
		rail.add(
			text(ctx, [faint(` ${last ? "└─" : "├─"} `), muted(clip(a.name, RAIL_WIDTH - 7))], {
				wrapMode: "none",
				height: 1,
			}),
		);
	});

	rail.add(box(ctx, { flexGrow: 1 }));
	return rail;
}

function section(title: string, count?: number | string): TextChunk {
	const right = count === undefined ? "" : String(count);
	const left = title.toUpperCase();
	const gap = Math.max(1, CONTEXT_WIDTH - 2 - left.length - right.length);
	return right ? micro(left + " ".repeat(gap) + right) : micro(left);
}

export interface ContextPane {
	box: BoxRenderable;
	sync(): void;
}

export function buildContext(ctx: RenderContext, chat: Chat): ContextPane {
	const pane = scrollPane(
		ctx,
		{ backgroundColor: C.paper2 },
		{ width: CONTEXT_WIDTH, height: "100%", flexShrink: 0, backgroundColor: C.paper2 },
	);
	const surface = pane.surface;
	// ScrollBox content wrapper.
	const content = column(ctx, { width: "100%", paddingLeft: 1, paddingRight: 1, paddingTop: 1, paddingBottom: 1 });
	surface.add(content);

	content.add(text(ctx, section("plan"), { wrapMode: "none", height: 1 }));
	content.add(text(ctx, fg(C.slate)(chat.canvas.title), { wrapMode: "word", marginTop: 1 }));

	const ul = chat.explain.body.find((b) => b.kind === "ul");
	const heads = chat.explain.body.filter((b) => b.kind === "h3");
	const notes =
		ul && ul.kind === "ul"
			? ul.items.slice(0, 3)
			: heads.flatMap((b) => (b.kind === "h3" ? [b.text] : [])).slice(0, 3);
	content.add(text(ctx, section("notes", notes.length), { wrapMode: "none", height: 1, marginTop: 2 }));
	for (const note of notes) {
		const line = row(ctx, { width: "100%", gap: 1 });
		line.add(text(ctx, faint("·"), { wrapMode: "none", height: 1 }));
		line.add(text(ctx, muted(note), { wrapMode: "word", flexGrow: 1, flexShrink: 1 }));
		content.add(line);
	}

	content.add(text(ctx, section("this room"), { wrapMode: "none", height: 1, marginTop: 2 }));
	content.add(pair(ctx, "messages", String(chat.msgs.length)));
	content.add(pair(ctx, "watching", String(chat.watched.length)));
	content.add(pair(ctx, "canvas", `v${chat.canvas.times.length}`));
	content.add(pair(ctx, "chat", chat.tag));

	content.add(text(ctx, section("watching", chat.watched.length), { wrapMode: "none", height: 1, marginTop: 2 }));
	for (const file of chat.watched) {
		const line = row(ctx, { width: "100%", gap: 1 });
		line.add(text(ctx, faint("›"), { wrapMode: "none", height: 1 }));
		line.add(text(ctx, muted(clip(file, CONTEXT_WIDTH - 5)), { wrapMode: "none", height: 1 }));
		content.add(line);
	}

	return { box: pane.frame, sync: pane.sync };
}

function pair(ctx: RenderContext, key: string, value: string): BoxRenderable {
	const line = row(ctx, { width: "100%", justifyContent: "space-between" });
	line.add(text(ctx, muted(key), { wrapMode: "none", height: 1 }));
	line.add(text(ctx, faint(clip(value, CONTEXT_WIDTH - 12)), { wrapMode: "none", height: 1 }));
	return line;
}

export interface Composer {
	box: BoxRenderable;
	input: InputRenderable;
}

export function buildComposer(ctx: RenderContext, chat: Chat, onSubmit: (value: string) => void): Composer {
	const shell = box(ctx, {
		width: "100%",
		height: 3,
		border: true,
		borderStyle: "single",
		borderColor: C.line2,
		bottomTitle: " enter send ",
		titleColor: C.faint,
		backgroundColor: C.paper,
		flexShrink: 0,
	});
	const line = row(ctx, { width: "100%", height: 1, paddingLeft: 1, paddingRight: 1 });
	line.add(text(ctx, accent("> "), { wrapMode: "none", height: 1 }));
	const input = new InputRenderable(ctx, {
		width: "100%",
		backgroundColor: C.paper,
		focusedBackgroundColor: C.paper,
		textColor: C.ink,
		focusedTextColor: C.ink,
		placeholder: `message #${chat.id}`,
		placeholderColor: C.faint,
		cursorColor: C.accent,
	});
	input.on(InputRenderableEvents.ENTER, () => onSubmit(input.value));
	line.add(input);
	shell.add(line);
	return { box: shell, input };
}

export function buildStatus(ctx: RenderContext, chat: Chat, tab: TabId): BoxRenderable {
	const bar = row(ctx, { width: "100%", height: 1, justifyContent: "space-between", paddingLeft: 1, paddingRight: 1, backgroundColor: C.paper2 });
	const left = row(ctx, { height: 1, gap: 1 });
	left.add(text(ctx, bold(fg(C.ink)(`#${chat.id}`)), { wrapMode: "none", height: 1 }));
	left.add(text(ctx, muted("·"), { wrapMode: "none", height: 1 }));
	left.add(text(ctx, muted(`${tab} · ${chat.msgs.length} messages · ${chat.watched.length} watching`), { wrapMode: "none", height: 1 }));
	bar.add(left);
	bar.add(text(ctx, faint("local · .rubber-duck"), { wrapMode: "none", height: 1 }));
	return bar;
}

/** The contextual key hints; changes with focus and with the view on screen. */
export function buildFooter(ctx: RenderContext, tab: TabId, composing: boolean): BoxRenderable {
	const bar = row(ctx, { width: "100%", height: 1, justifyContent: "space-between", paddingLeft: 1, paddingRight: 1 });
	const keys = composing
		? "esc out   / files   @ ducks   : palette"
		: tab === "chat"
			? "i compose   j/k scroll   tab view   v diff   e hidden"
			: "i compose   j/k scroll   tab view   [ ] version";
	bar.add(text(ctx, faint(keys), { wrapMode: "none", height: 1 }));
	bar.add(text(ctx, faint("? keys   q quit"), { wrapMode: "none", height: 1 }));
	return bar;
}
