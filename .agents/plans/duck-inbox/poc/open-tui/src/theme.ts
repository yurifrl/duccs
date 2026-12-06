import { bg, bold, dim, fg, italic, underline, type TextChunk } from "@opentui/core";

export { bg, bold, dim, fg, italic, underline };

export type Chunk = TextChunk;

/**
 * duck's palette. A terminal runs on the normal/dim/bright ramp, so only the
 * paper/ink axis and the duck accents survive; selection and authorship are
 * the only places colour is allowed to fill a cell.
 */
export const C = {
	paper: "#f7f5ef",
	paper2: "#efece3",
	ink: "#2a2a24",
	slate: "#4d483f",
	muted: "#7a7568",
	faint: "#a9a396",
	line: "#ddd8cc",
	line2: "#cfc8b8",
	accent: "#2e6a4e",
	accentDark: "#1e4a3a",
	add: "#2e6a4e",
	del: "#a34434",
	syntax: "#4b5a86",
	structures: "#5a4a7a",
	canvas: "#8a5a24",
	watch: "#8a5a24",
	docs: "#3f6b6b",
	explainer: "#7a6a2a",
	html: "#8a4a3a",
} as const;

export type AgentId =
	| "duck"
	| "syntax"
	| "structures"
	| "canvas"
	| "watch"
	| "docs"
	| "explainer"
	| "html";

export interface AgentInfo {
	name: string;
	role: string;
	short: string;
	color: string;
}

/** A duck is a person in the room: a name, a job and one colour, nothing else. */
export const AGENTS: Record<AgentId, AgentInfo> = {
	duck: { name: "duck", role: "pair programmer", short: "du", color: C.accentDark },
	syntax: { name: "syntax", role: "syntax helper", short: "sy", color: C.syntax },
	structures: { name: "structures", role: "structures", short: "st", color: C.structures },
	canvas: { name: "canvas", role: "canvas", short: "ca", color: C.canvas },
	watch: { name: "watch", role: "file watcher", short: "wa", color: C.watch },
	docs: { name: "docs", role: "documentation", short: "dc", color: C.docs },
	explainer: { name: "explainer", role: "explainer", short: "ex", color: C.explainer },
	html: { name: "html", role: "html page", short: "ht", color: C.html },
};

export const YOU: AgentInfo = { name: "you", role: "you", short: "yo", color: C.ink };

export const agent = (id?: string): AgentInfo => AGENTS[(id ?? "duck") as AgentId] ?? AGENTS.duck;

/* the ramp: everything that is not authorship or selection lives here */
export const ink = fg(C.ink);
export const slate = fg(C.slate);
export const muted = fg(C.muted);
export const faint = fg(C.faint);
export const accent = fg(C.accent);
export const accentDark = fg(C.accentDark);
export const strong = (s: string): Chunk => bold(fg(C.ink)(s));
export const faintItalic = (s: string): Chunk => italic(faint(s));
export const mutedItalic = (s: string): Chunk => italic(muted(s));
export const micro = (s: string): Chunk => bold(faint(s.toUpperCase()));
