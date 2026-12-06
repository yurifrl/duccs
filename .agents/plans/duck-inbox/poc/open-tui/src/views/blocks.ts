import { type Renderable, type RenderContext, type TextChunk } from "@opentui/core";
import type { HiddenBody } from "../data";
import { C, faint, fg, italic, micro, muted, mutedItalic } from "../theme";
import { column, text } from "../ui";

/** A block line with the dim gutter that marks flowing code, tables and figures. */
export function gline(ctx: RenderContext, chunks: TextChunk | TextChunk[], options: Parameters<typeof text>[2] = {}) {
	const styled = Array.isArray(chunks) ? chunks : [chunks];
	return text(ctx, [faint("│ "), ...styled], { wrapMode: "word", width: "100%", ...options });
}

export function table(ctx: RenderContext, data: { cols: string[]; rows: string[][] }): Renderable[] {
	const cols = data.cols ?? [];
	const rows = data.rows ?? [];
	if (!cols.length) return [];
	const widths = cols.map((c, i) => Math.max(c.length, ...rows.map((r) => (r[i] ?? "").length)) + 2);
	const out: Renderable[] = [];
	out.push(gline(ctx, cols.map((c, i) => micro((c ?? "").padEnd(widths[i] ?? 0)))));
	out.push(gline(ctx, faint(widths.map((w) => "─".repeat(w)).join("")), { wrapMode: "none" }));
	for (const r of rows) {
		out.push(
			gline(ctx, r.map((cell, i) => fg(C.slate)((cell ?? "").padEnd(widths[i] ?? 0))), {
				wrapMode: "none",

			}),
		);
	}
	return out;
}

export function hiddenBody(ctx: RenderContext, body: HiddenBody): Renderable[] {
	const out: Renderable[] = [];
	if (body.p) out.push(text(ctx, muted(body.p), { wrapMode: "word", width: "100%" }));
	if (body.quote) out.push(gline(ctx, mutedItalic(`“${body.quote}”`), { marginTop: 1 }));
	if (body.table) out.push(...table(ctx, body.table));
	if (body.code) {
		out.push(text(ctx, micro(body.code.k), { wrapMode: "none", marginTop: 1 }));
		for (const line of body.code.lines) out.push(gline(ctx, fg(C.slate)(line), { wrapMode: "none" }));
	}
	if (body.figcap) out.push(text(ctx, faint(body.figcap), { wrapMode: "word", width: "100%", marginTop: 1 }));
	if (body.fine) out.push(text(ctx, italic(faint(body.fine)), { wrapMode: "word", width: "100%", marginTop: 1 }));
	return out;
}

/* ------------------------------------------------------------------ */
/* figures: the one thing the fixture draws instead of describing      */
/* ------------------------------------------------------------------ */

const SHELF = [
	"WHAT YOU'VE WALKED             THE SHELF",
	"  [ 3  ] ───────────────▶   0 ──────",
	"  [ 7  ] ───────────────▶   1 ──────",
	"  [ 10 ] ───────────────▶   2 ──  10 · 14",
	"  [ 14 ] ───────────────▶   3 ──  3 · 7",
	"",
	"four items walked once; each drawer opened once",
];

const LOOP = [
	"step      1         2         3         4",
	"        ┌─────┐   ┌─────┐   ┌─────┐   ┌─────┐",
	" item   │  3  │   │  7  │   │ 10  │   │ 14  │",
	"        └──┬──┘   └──┬──┘   └──┬──┘   └──┬──┘",
	"           ▼         ▼         ▼         ▼",
	"         i=0       i=1       i=2       i=3",
];

export function figure(ctx: RenderContext, kind: "shelf" | "loop", caption?: string): Renderable {
	const w = column(ctx, { width: "100%", flexShrink: 0, marginTop: 1 });
	for (const line of kind === "loop" ? LOOP : SHELF) {
		w.add(gline(ctx, faint(line), { wrapMode: "none" }));
	}
	if (caption) w.add(text(ctx, faint(caption), { wrapMode: "word", width: "100%", marginTop: 1 }));
	return w;
}
