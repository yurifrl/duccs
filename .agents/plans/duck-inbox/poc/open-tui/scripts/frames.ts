#!/usr/bin/env bun
/**
 * Throwaway capture driver: renders the five comparison states through the
 * OpenTUI test renderer and writes styled span JSON (fg/bg per span) so a
 * plain build step can turn them into HTML. Deleted after capturing.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createTestRenderer } from "@opentui/core/testing";
import { App } from "../src/app";
import { C } from "../src/theme";

const states = [
	["thread-top", "one-pass", "chat", 0],
	["thread-bottom", "one-pass", "chat", 999],
	["canvas", "one-pass", "canvas", 0],
	["catalog", "messages-catalog", "chat", 0],
	["page", "one-pass", "page", 0],
] as const;

mkdirSync("/tmp/duckcaps/ot", { recursive: true });
const setup = await createTestRenderer({ width: 120, height: 40, backgroundColor: C.paper });
const app = new App(setup.renderer, () => {});
app.mount();

for (const [name, chat, tab, scroll] of states) {
	app.open(chat, tab, scroll);
	// open() only scrolls when scroll > 0; reset explicitly so states are isolated.
	app.panel.scrollTo({ x: 0, y: scroll });
	await setup.renderOnce();
	const frame = setup.captureSpans();
	const lines = frame.lines.map((line) =>
		line.spans.map((span) => {
			const [r, g, b, a] = span.fg.toInts();
			const [br, bg, bb, ba] = span.bg.toInts();
			return { t: span.text, f: [r, g, b, a], b: [br, bg, bb, ba], a: span.attributes };
		}),
	);
	writeFileSync(`/tmp/duckcaps/ot/${name}.json`, JSON.stringify({ cols: frame.cols, rows: frame.rows, lines }));
	console.log(name, frame.cols, frame.rows, lines.length);
}

app.dispose();
await setup.dispose();
