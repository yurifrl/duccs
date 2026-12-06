import {
	BoxRenderable,
	ScrollBoxRenderable,
	StyledText,
	TextRenderable,
	type BoxOptions,
	type RenderContext,
	type Renderable,
	type ScrollBoxOptions,
	type TextChunk,
	type TextOptions,
} from "@opentui/core";
import { C, fg } from "./theme";

export function box(ctx: RenderContext, options: BoxOptions = {}): BoxRenderable {
	return new BoxRenderable(ctx, options);
}

export function column(ctx: RenderContext, options: BoxOptions = {}): BoxRenderable {
	return box(ctx, { flexDirection: "column", ...options });
}

export function row(ctx: RenderContext, options: BoxOptions = {}): BoxRenderable {
	return box(ctx, { flexDirection: "row", ...options });
}

export type Rich = string | TextChunk | TextChunk[] | StyledText;

export function text(ctx: RenderContext, content: Rich, options: TextOptions = {}): TextRenderable {
	const styled =
		typeof content === "string" || content instanceof StyledText
			? content
			: new StyledText(Array.isArray(content) ? content : [content]);
	return new TextRenderable(ctx, { wrapMode: "word", ...options, content: styled });
}

/** A one-row horizontal rule: a border's top side, never a filled band. */
export function rule(ctx: RenderContext, color: string = C.line2): BoxRenderable {
	return box(ctx, { height: 1, width: "100%", border: ["top"], borderColor: color, backgroundColor: C.paper, flexShrink: 0 });
}

/** A one-column vertical rule; the only separator between panes. */
export function vrule(ctx: RenderContext, color: string = C.line2): BoxRenderable {
	return box(ctx, { width: 1, height: "100%", border: ["left"], borderColor: color, backgroundColor: C.paper, flexShrink: 0 });
}

/** Blank vertical space. */
export function vspace(ctx: RenderContext, height = 1): BoxRenderable {
	return box(ctx, { height, width: "100%", flexShrink: 0 });
}

/** Blank horizontal space. */
export function hspace(ctx: RenderContext, width = 1): BoxRenderable {
	return box(ctx, { width, flexShrink: 0 });
}

export function clear(node: Renderable): void {
	for (const child of [...node.getChildren()]) {
		node.remove(child);
		child.destroy();
	}
}

export function addAll(parent: Renderable, children: Renderable[]): void {
	for (const child of children) parent.add(child);
}

export interface ScrollPane {
	frame: BoxRenderable;
	surface: ScrollBoxRenderable;
	strip: TextRenderable;
	/** One line per viewport row: dim track, lighter thumb, nothing when the content fits. */
	sync(): void;
}

/**
 * A scroll surface with a hand-drawn scrollbar column.
 *
 * The native bar paints a solid block per cell, which reads as a heavy band at
 * both edges of the layout. A terminal scrollbar is a line of dim `│` with a
 * short `┃` thumb, so the gutter is reserved and drawn as text instead.
 */
export function scrollPane(ctx: RenderContext, scrollOptions: ScrollBoxOptions = {}, frameOptions: BoxOptions = {}): ScrollPane {
	const frame = row(ctx, { width: "100%", height: "100%", flexShrink: 0, ...frameOptions });
	const surface = scroll(ctx, {
		width: "auto",
		height: "100%",
		flexGrow: 1,
		flexShrink: 1,
		minWidth: 0,
		verticalScrollbarOptions: { visible: false },
		...scrollOptions,
	});
	const strip = text(ctx, "", { width: 1, height: "100%", wrapMode: "none", flexShrink: 0 });
	frame.add(surface);
	frame.add(strip);

	let seen = "";
	const sync = () => {
		const viewport = Math.max(0, Math.floor(surface.height));
		if (viewport === 0) return;
		const content = surface.scrollHeight;
		const max = content - viewport;
		const thumb = max <= 0 ? 0 : Math.max(1, Math.round((viewport * viewport) / content));
		const start = max <= 0 ? 0 : Math.min(viewport - thumb, Math.round(((viewport - thumb) * surface.scrollTop) / max));
		const mark = `${viewport}:${content}:${surface.scrollTop}`;
		if (mark === seen) return;
		seen = mark;
		if (max <= 0) {
			strip.content = "\n".repeat(Math.max(0, viewport - 1));
			return;
		}
		const chunks: TextChunk[] = [];
		for (let i = 0; i < viewport; i++) {
			const on = i >= start && i < start + thumb;
			chunks.push(on ? fg(C.muted)("┃") : fg(C.line)("│"));
			if (i < viewport - 1) chunks.push(fg(C.line)("\n"));
		}
		strip.content = new StyledText(chunks);
	};

	surface.afterLayout(sync);
	return { frame, surface, strip, sync };
}

/** A scroll surface with one quiet scrollbar column. */
export function scroll(ctx: RenderContext, options: ScrollBoxOptions = {}): ScrollBoxRenderable {
	return new ScrollBoxRenderable(ctx, {
		width: "100%",
		height: "100%",
		backgroundColor: C.paper,
		scrollX: false,
		scrollY: true,
		verticalScrollbarOptions: {
			showArrows: false,
			trackOptions: { backgroundColor: C.paper, foregroundColor: C.line },
		},
		...options,
	});
}

/** Display cells, counted the plain way the fixture needs (no combining marks in play). */
export function cells(value: string): number {
	return [...value].length;
}

/** Truncate to a cell budget, with an ellipsis when something was cut. */
export function clip(value: string, max: number): string {
	if (max <= 0) return "";
	const chars = [...value];
	if (chars.length <= max) return value;
	if (max <= 1) return "…";
	return chars.slice(0, max - 1).join("") + "…";
}

/** Clip then pad to an exact cell width, for inverted full-width rows. */
export function fit(value: string, width: number): string {
	const cut = clip(value, width);
	return cut + " ".repeat(Math.max(0, width - cells(cut)));
}
