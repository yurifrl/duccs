import type { RenderContext, Renderable } from "@opentui/core";
import type { CanvasComp, Chat, ExplainBlock, TabId } from "../data";
import { PAGE, REPO } from "../data";
import { C, bold, faint, fg, italic, micro, muted, mutedItalic } from "../theme";
import { box, column, text } from "../ui";
import { figure, gline, hiddenBody, table } from "./blocks";

export interface PanelState {
	version: number;
	openHidden: Set<string>;
}

export const TAB_LABELS: Array<[TabId, string]> = [
	["chat", "chat"],
	["canvas", "canvas"],
	["files", "files"],
	["explain", "explain"],
	["page", "page"],
];

function heading(ctx: RenderContext, kicker: string, meta: string, title: string, deck?: string) {
	const w = column(ctx, { width: "100%", flexShrink: 0, marginTop: 1 });
	w.add(
		box(ctx, { width: "100%", height: 1, flexDirection: "row", justifyContent: "space-between", flexShrink: 0 }),
	);
	const head = w.getChildren().at(-1);
	if (head) {
		head.add(text(ctx, micro(kicker), { wrapMode: "none", height: 1 }));
		head.add(text(ctx, faint(meta), { wrapMode: "none", height: 1 }));
	}
	w.add(text(ctx, bold(fg(C.ink)(title)), { wrapMode: "word", width: "100%", marginTop: 1 }));
	if (deck) w.add(text(ctx, muted(deck), { wrapMode: "word", width: "100%" }));
	return w;
}

function note(ctx: RenderContext, value: string) {
	return text(ctx, faint(value), { wrapMode: "none", height: 1, marginTop: 1 });
}

/* ------------------------------------------------------------------ */
/* canvas                                                              */
/* ------------------------------------------------------------------ */

function compBody(ctx: RenderContext, comp: CanvasComp, state: PanelState): Renderable[] {
	const out: Renderable[] = [];
	if (comp.body?.p) out.push(text(ctx, muted(comp.body.p), { wrapMode: "word", width: "100%" }));
	if (comp.body?.table) out.push(...table(ctx, comp.body.table));
	if (comp.body?.quote) out.push(gline(ctx, mutedItalic(`“${comp.body.quote}”`)));
	if (comp.body?.fine) out.push(text(ctx, italic(faint(comp.body.fine)), { wrapMode: "word", width: "100%", marginTop: 1 }));

	switch (comp.kind) {
		case "principle": {
			out.push(text(ctx, bold(fg(C.ink)(comp.line ?? comp.title ?? "")), { wrapMode: "word", width: "100%" }));
			break;
		}
		case "figure": {
			out.push(figure(ctx, comp.id.includes("loop") ? "loop" : "shelf", comp.figcap) as never);
			break;
		}
		case "code": {
			if (comp.title) out.push(text(ctx, italic(fg(C.slate)(comp.title)), { wrapMode: "word", width: "100%", marginTop: 1 }));
			for (const line of comp.lines ?? []) out.push(gline(ctx, fg(C.slate)(line), { wrapMode: "none" }));
			break;
		}
		case "hidden": {
			const key = `canvas:${comp.id}`;
			const open = state.openHidden.has(key);
			out.push(
				text(ctx, [faint(open ? "▾ " : "▸ "), micro("hidden"), faint(`  ${comp.title ?? comp.kicker}`), faint(open ? "" : "   folded")], {
					wrapMode: "none",
					height: 1,
					marginTop: 1,

				}),
			);
			if (open && comp.body) out.push(...hiddenBody(ctx, comp.body));
			break;
		}
	}
	if (comp.cap) out.push(text(ctx, faint(comp.cap), { wrapMode: "word", width: "100%", marginTop: 1 }));
	return out;
}

function canvasPanel(ctx: RenderContext, chat: Chat, state: PanelState) {
	const canvas = chat.canvas;
	const w = column(ctx, { width: "100%", flexShrink: 0 });
	w.add(heading(ctx, "canvas", `${canvas.from} · v${state.version} · ${canvas.times[state.version - 1] ?? ""}`, canvas.title, canvas.deck));

	const comps = canvas.comps.filter((comp) => comp.since <= state.version);
	for (const comp of comps) {
		const block = column(ctx, { width: "100%", flexShrink: 0, marginTop: 1 });
		block.add(
			text(ctx, [micro(comp.kicker), faint(`   v${comp.since} · ${canvas.times[comp.since - 1] ?? ""}`)], {
				wrapMode: "none",
				height: 1,

			}),
		);
		const body = column(ctx, { width: "100%", flexShrink: 0, paddingLeft: 2, gap: 0 });
		for (const part of compBody(ctx, comp, state)) body.add(part);
		block.add(body);
		w.add(block);
	}

	w.add(
		text(ctx, [faint(`${comps.length} components built by ${canvas.from.replace(/^from /, "")}`), faint("   [ ] cycles versions")], {
			wrapMode: "none",
			height: 1,
			marginTop: 1,

		}),
	);
	return w;
}

/* ------------------------------------------------------------------ */
/* files                                                               */
/* ------------------------------------------------------------------ */

function filesPanel(ctx: RenderContext, chat: Chat) {
	const w = column(ctx, { width: "100%", flexShrink: 0 });
	w.add(heading(ctx, "files", "file watcher · one line per file", "Files this room reads.", "The watcher keeps one line per file. An edit lands in the chat; a name here is a promise to read it."));

	for (const file of chat.watched) {
		const meta = REPO[file] ?? { dir: "./", when: "recently" };
		w.add(
			text(ctx, [fg(C.accent)("● "), fg(C.ink)(file), faint(`   ${meta.dir}   ${meta.when}`)], {
				wrapMode: "none",
				height: 1,
				marginTop: 1,

			}),
		);
	}

	const rest = Object.keys(REPO).filter((file) => !chat.watched.includes(file));
	if (rest.length) {
		w.add(note(ctx, "in the room, not watched"));
		for (const file of rest) {
			const meta = REPO[file]!;
			w.add(text(ctx, [faint("○ "), faint(file), faint(`   ${meta.dir}   ${meta.when}`)], { wrapMode: "none", height: 1 }));
		}
	}

	w.add(
		text(ctx, [fg(C.slate)("/files"), muted(" configures watching inline, connected to the input bar — not a popup.")], {
			wrapMode: "word",
			width: "100%",
			marginTop: 1,
		}),
	);
	w.add(text(ctx, faint("edits are picked up automatically · switch one off, or add another by name"), { wrapMode: "word", width: "100%" }));
	return w;
}

/* ------------------------------------------------------------------ */
/* explain                                                             */
/* ------------------------------------------------------------------ */

function explainBlock(ctx: RenderContext, block: ExplainBlock): Renderable[] {
	switch (block.kind) {
		case "h3":
			return [text(ctx, [faint("## "), bold(fg(C.ink)(block.text))], { wrapMode: "word", width: "100%", marginTop: 1 })];
		case "p":
			return [text(ctx, fg(C.slate)(block.text), { wrapMode: "word", width: "100%" })];
		case "ul":
			return block.items.map((item) => text(ctx, [faint("· "), fg(C.slate)(item)], { wrapMode: "word", width: "100%" }));
		case "note":
			return [text(ctx, [micro("note"), italic(faint(`  ${block.text}`))], { wrapMode: "word", width: "100%", marginTop: 1 })];
	}
}

function explainPanel(ctx: RenderContext, chat: Chat) {
	const explain = chat.explain;
	const w = column(ctx, { width: "100%", flexShrink: 0 });
	w.add(heading(ctx, "explain", "explainer duck · markdown", explain.title, explain.lede));
	for (const block of explain.body) for (const part of explainBlock(ctx, block)) w.add(part);
	w.add(note(ctx, "one markdown page per room · prose and lists only"));
	return w;
}

/* ------------------------------------------------------------------ */
/* page                                                                */
/* ------------------------------------------------------------------ */

function pagePanel(ctx: RenderContext) {
	const w = column(ctx, { width: "100%", flexShrink: 0 });
	w.add(heading(ctx, "page", `html duck · sandboxed · ${PAGE.version}`, PAGE.title, PAGE.deck));

	w.add(text(ctx, [micro("frame"), faint(`  ${PAGE.frameUrl}  ·  ${PAGE.version}`)], { wrapMode: "none", height: 1, marginTop: 1 }));
	w.add(text(ctx, micro(PAGE.eyebrow), { wrapMode: "none", height: 1 }));
	w.add(text(ctx, bold(fg(C.ink)(PAGE.h)), { wrapMode: "word", width: "100%", marginTop: 1 }));
	w.add(text(ctx, [micro(PAGE.method), faint(`  ${PAGE.path}  ·  ${PAGE.stable}`)], { wrapMode: "none", height: 1 }));
	w.add(text(ctx, muted(PAGE.lede), { wrapMode: "word", width: "100%" }));

	w.add(note(ctx, "params"));
	for (const part of table(ctx, PAGE.params)) w.add(part);

	w.add(note(ctx, "response"));
	for (const line of PAGE.response) w.add(gline(ctx, fg(C.slate)(line), { wrapMode: "none" }));
	w.add(text(ctx, italic(faint(PAGE.hint)), { wrapMode: "word", width: "100%" }));

	w.add(note(ctx, PAGE.rate.kicker));
	w.add(text(ctx, muted(PAGE.rate.text), { wrapMode: "word", width: "100%" }));

	w.add(text(ctx, [micro("figure"), faint(`  ${PAGE.figure.caption}`)], { wrapMode: "none", height: 1, marginTop: 1 }));
	for (const read of PAGE.figure.reads) w.add(gline(ctx, faint(read), { wrapMode: "none" }));
	w.add(text(ctx, faint(PAGE.figure.figcap), { wrapMode: "word", width: "100%" }));

	w.add(note(ctx, "comment any block · notes land in the chat"));
	return w;
}

export function buildPanel(ctx: RenderContext, chat: Chat, tab: TabId, state: PanelState): Renderable {
	if (tab === "canvas") return canvasPanel(ctx, chat, state);
	if (tab === "files") return filesPanel(ctx, chat);
	if (tab === "explain") return explainPanel(ctx, chat);
	return pagePanel(ctx);
}
