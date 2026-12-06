import type { RenderContext } from "@opentui/core";
import type { Chat } from "../data";
import { REPO } from "../data";
import { AGENTS, C, agent, bg, bold, faint, fg } from "../theme";
import { box, fit, scrollPane, text } from "../ui";

export type OverlayId = "help" | "files" | "mentions" | "palette";

export interface OverlayItem {
	id: string;
	label: string;
	detail?: string;
}

export interface OverlayModel {
	id: OverlayId;
	title: string;
	items: OverlayItem[];
}

export function overlayModel(id: OverlayId, chat: Chat): OverlayModel {
	if (id === "help") {
		return {
			id,
			title: "keys",
			items: [
				{ id: "compose", label: "i  /", detail: "compose a message" },
				{ id: "scroll", label: "j  k", detail: "scroll the room" },
				{ id: "ends", label: "g  G", detail: "top / bottom" },
				{ id: "view", label: "tab  1-5", detail: "switch view" },
				{ id: "version", label: "[  ]", detail: "cycle duck versions" },
				{ id: "diff", label: "v", detail: "open the diff" },
				{ id: "hidden", label: "e", detail: "open a folded block" },
				{ id: "files", label: "/files", detail: "what the room reads" },
				{ id: "mentions", label: "@", detail: "mention a duck" },
				{ id: "palette", label: ":", detail: "commands" },
				{ id: "quit", label: "q", detail: "leave the inbox" },
			],
		};
	}
	if (id === "files") {
		const watched = chat.watched.map((file) => ({ id: file, label: file, detail: `${REPO[file]?.dir ?? "./"}  ${REPO[file]?.when ?? ""}` }));
		const rest = Object.keys(REPO)
			.filter((file) => !chat.watched.includes(file))
			.map((file) => ({ id: file, label: file, detail: `${REPO[file]?.dir ?? "./"}  ${REPO[file]?.when ?? ""}` }));
		return { id, title: "files the room reads", items: [...watched, ...rest] };
	}
	if (id === "mentions") {
		return {
			id,
			title: "mention a duck",
			items: Object.keys(AGENTS).map((key) => {
				const info = agent(key);
				return { id: key, label: `@${key}`, detail: info.name };
			}),
		};
	}
	return {
		id,
		title: "commands",
		items: [
			{ id: "tab:chat", label: "chat", detail: "the conversation" },
			{ id: "tab:canvas", label: "canvas", detail: "what the ducks built" },
			{ id: "tab:files", label: "files", detail: "what the room reads" },
			{ id: "tab:explain", label: "explain", detail: "the markdown page" },
			{ id: "tab:page", label: "page", detail: "the HTML duck's page" },
			{ id: "diff", label: "diff", detail: "open the pending diff" },
			{ id: "hidden", label: "hidden", detail: "open folded blocks" },
			{ id: "help", label: "keys", detail: "this list, always here" },
		],
	};
}

const ROWS = 9;

export function buildOverlay(ctx: RenderContext, model: OverlayModel, index: number, cols: number) {
	const width = Math.max(36, Math.min(74, cols - 10));
	const height = Math.min(model.items.length, ROWS) + 2;
	const inner = width - 5;

	const layer = box(ctx, {
		position: "absolute",
		top: 0,
		left: 0,
		width: "100%",
		height: "100%",
		justifyContent: "center",
		alignItems: "center",
		zIndex: 100,
	});
	const popup = box(ctx, {
		width,
		height,
		border: true,
		borderStyle: "single",
		borderColor: C.line2,
		backgroundColor: C.paper2,
		title: ` ${model.title} `,
		titleColor: C.ink,
		bottomTitle: " ↑↓ move · enter select · esc ",
		paddingLeft: 1,
		paddingRight: 1,
		flexDirection: "column",
	});
	const pane = scrollPane(
		ctx,
		{ height: Math.min(model.items.length, ROWS), backgroundColor: C.paper2 },
		{ height: Math.min(model.items.length, ROWS), flexShrink: 0 },
	);
	const list = pane.surface;

	model.items.forEach((item, i) => {
		const selected = i === index;
		const body = item.detail ? `${item.label}  ${item.detail}` : item.label;
		if (selected) {
			list.add(text(ctx, bg(C.accent)(bold(fg(C.paper)(fit(` ${body}`, inner)))), { wrapMode: "none", height: 1, width: "100%" }));
			return;
		}
		list.add(
			text(ctx, [bold(fg(C.ink)(` ${item.label}`)), item.detail ? faint(`  ${item.detail}`) : faint("")], {
				wrapMode: "none",
				height: 1,
				width: "100%",

			}),
		);
	});

	popup.add(pane.frame);
	layer.add(popup);
	if (model.items.length > ROWS) {
		setTimeout(() => {
			list.scrollTo({ x: 0, y: Math.max(0, index - 3) });
			list.afterLayout(pane.sync);
		}, 0);
	}
	return layer;
}
