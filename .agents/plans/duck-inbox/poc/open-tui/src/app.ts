import {
	CliRenderEvents,
	ScrollBoxRenderable,
	type BoxRenderable,
	type CliRenderer,
	type KeyEvent,
	type RenderContext,
} from "@opentui/core";
import type { Chat, TabId } from "./data";
import { CHATS, findChat } from "./data";
import { C } from "./theme";
import { clear, column, row, rule, scrollPane, vrule, type ScrollPane } from "./ui";
import { buildThread } from "./views/thread";
import { buildPanel } from "./views/panels";
import {
	buildComposer,
	buildContext,
	buildFooter,
	buildRail,
	buildRoomBar,
	buildStatus,
	buildTopBar,
	CONTEXT_MIN,
	CONTEXT_WIDTH,
	RAIL_MIN,
	RAIL_WIDTH,
	type Composer,
	type ContextPane,
} from "./views/shell";
import { buildOverlay, overlayModel, type OverlayId } from "./views/overlays";

const TABS: TabId[] = ["chat", "canvas", "files", "explain", "page"];

interface OverlayState {
	id: OverlayId;
	index: number;
}

export class App {
	private readonly renderer: CliRenderer;
	private readonly onQuit: () => void;

	private chatId = "one-pass";
	private tab: TabId = "chat";
	private readonly versions: Record<string, number> = {};
	private readonly expandedDiffs = new Set<string>();
	private readonly openHidden = new Set<string>();
	private overlay: OverlayState | null = null;

	private root: BoxRenderable | null = null;
	private roomHost!: BoxRenderable;
	private railHost: BoxRenderable | null = null;
	private contextHost: BoxRenderable | null = null;
	private panelBody!: BoxRenderable;
	private composerHost!: BoxRenderable;
	private statusHost!: BoxRenderable;
	private footerHost!: BoxRenderable;
	private layerHost!: BoxRenderable;

	panel!: ScrollBoxRenderable;
	private panelPane: ScrollPane | null = null;
	private contextPane: ContextPane | null = null;
	private composer!: Composer;

	constructor(renderer: CliRenderer, onQuit: () => void) {
		this.renderer = renderer;
		this.onQuit = onQuit;
	}

	mount() {
		this.build();
		this.renderer.keyInput.on("keypress", this.onKey);
		this.renderer.on("resize", this.onResize);
		this.renderer.on(CliRenderEvents.FRAME, this.syncChrome);
	}

	dispose() {
		this.renderer.keyInput.off("keypress", this.onKey);
		this.renderer.off("resize", this.onResize);
		this.renderer.off(CliRenderEvents.FRAME, this.syncChrome);
		if (this.root) {
			this.root.destroy();
			this.root = null;
		}
	}

	/** Used by the frame driver and by the palette. */
	open(chatId: string, tab: TabId, scrollTo?: number) {
		if (!CHATS.some((c) => c.id === chatId)) return;
		this.chatId = chatId;
		this.tab = tab;
		this.renderRoom();
		this.renderRail();
		this.renderContext();
		this.renderComposer();
		this.renderPanel(false);
		this.renderStatus();
		this.renderFooter();
		if (scrollTo !== undefined) this.panel.scrollTo({ x: 0, y: scrollTo });
		this.queueScrollSync();
	}

	/** Opens one of the design's pickers; used by keys, the composer and captures. */
	showOverlay(id: OverlayId, index = 0) {
		this.overlay = { id, index };
		this.renderOverlay();
	}

	private get currentChat(): Chat {
		return findChat(this.chatId);
	}

	private get version(): number {
		return this.versions[this.chatId] ?? this.currentChat.canvas.times.length;
	}

	private ctx(): RenderContext {
		return this.renderer;
	}

	/* ------------------------------------------------------------------ */
	/* chrome                                                              */
	/* ------------------------------------------------------------------ */

	private build() {
		const width = this.renderer.width;
		if (this.root) {
			this.root.destroy();
			this.root = null;
		}

		const root = column(this.ctx(), { width: "100%", height: "100%", backgroundColor: C.paper });
		root.add(buildTopBar(this.ctx()));

		if (this.roomHost) this.roomHost.destroy();
		this.roomHost = column(this.ctx(), { width: "100%", flexShrink: 0 });
		root.add(this.roomHost);
		root.add(rule(this.ctx()));

		const body = row(this.ctx(), { width: "100%", flexGrow: 1, minHeight: 0 });
		const showRail = width >= RAIL_MIN;
		const showContext = width >= CONTEXT_MIN;

		if (showRail) {
			this.railHost = column(this.ctx(), { width: RAIL_WIDTH, height: "100%", flexShrink: 0 });
			body.add(this.railHost);
			body.add(vrule(this.ctx()));
		} else {
			this.railHost = null;
		}

		const main = column(this.ctx(), { flexGrow: 1, minWidth: 0, minHeight: 0 });
		const pane = scrollPane(
			this.ctx(),
			{ backgroundColor: C.paper },
			{ flexGrow: 1, flexBasis: 0, minHeight: 0, backgroundColor: C.paper },
		);
		this.panelPane = pane;
		this.panel = pane.surface;
		this.panelBody = column(this.ctx(), { width: "100%", flexShrink: 0 });
		this.panel.add(this.panelBody);
		main.add(pane.frame);

		this.composerHost = column(this.ctx(), { width: "100%", flexShrink: 0, paddingTop: 0, paddingBottom: 1 });
		main.add(this.composerHost);
		body.add(main);

		if (showContext) {
			body.add(vrule(this.ctx()));
			this.contextHost = column(this.ctx(), { width: CONTEXT_WIDTH, height: "100%", flexShrink: 0 });
			body.add(this.contextHost);
		} else {
			this.contextHost = null;
		}

		root.add(body);

		this.statusHost = column(this.ctx(), { width: "100%", flexShrink: 0 });
		root.add(this.statusHost);
		this.footerHost = column(this.ctx(), { width: "100%", flexShrink: 0 });
		root.add(this.footerHost);

		this.layerHost = column(this.ctx(), {
			position: "absolute",
			top: 0,
			left: 0,
			width: "100%",
			height: "100%",
			zIndex: 100,
		});
		this.layerHost.visible = false;
		root.add(this.layerHost);

		this.root = root;
		this.renderer.root.add(root);

		this.renderRoom();
		this.renderRail();
		this.renderContext();
		this.renderComposer();
		this.renderPanel(false);
		this.renderStatus();
		this.renderFooter();
		if (this.overlay) this.renderOverlay();
	}

	private renderRoom() {
		clear(this.roomHost);
		this.roomHost.add(buildRoomBar(this.ctx(), this.currentChat, this.tab, this.renderer.width));
	}

	private renderRail() {
		if (!this.railHost) return;
		clear(this.railHost);
		this.railHost.add(buildRail(this.ctx(), CHATS, this.chatId));
	}

	private renderContext() {
		if (!this.contextHost) return;
		clear(this.contextHost);
		const pane = buildContext(this.ctx(), this.currentChat);
		this.contextPane = pane;
		this.contextHost.add(pane.box);
		this.queueScrollSync();
	}

	private queueScrollSync() {
		this.panelPane?.surface.afterLayout(this.syncChrome);
	}

	private syncChrome = () => {
		this.panelPane?.sync();
		this.contextPane?.sync();
	};

	private renderComposer() {
		clear(this.composerHost);
		const draft = this.composer?.input.value ?? "";
		this.composer = buildComposer(this.ctx(), this.currentChat, (value) => this.submit(value));
		this.composer.input.value = draft;
		this.composerHost.add(this.composer.box);
		if (!this.overlay) this.composer.input.focus();
	}

	private renderStatus() {
		clear(this.statusHost);
		this.statusHost.add(
			buildStatus(this.ctx(), this.currentChat, this.tab),
		);
	}

	private renderFooter() {
		clear(this.footerHost);
		this.footerHost.add(buildFooter(this.ctx(), this.tab, this.composer.input.focused && !this.overlay));
	}

	private renderPanel(resetScroll: boolean) {
		const top = resetScroll ? 0 : this.panel.scrollTop;
		clear(this.panelBody);
		const view = column(this.ctx(), {
			width: "100%",
			flexShrink: 0,
			paddingLeft: 2,
			paddingRight: 2,
			paddingTop: 1,
			paddingBottom: 1,
		});
		view.add(
			this.tab === "chat"
				? buildThread(this.ctx(), this.currentChat, {
						expandedDiffs: this.expandedDiffs,
						openHidden: this.openHidden,
					})
				: buildPanel(this.ctx(), this.currentChat, this.tab, {
						version: this.version,
						openHidden: this.openHidden,
					}),
		);
		this.panelBody.add(view);
		this.panel.scrollTo({ x: 0, y: top });
		this.queueScrollSync();
	}

	private renderOverlay() {
		clear(this.layerHost);
		if (!this.overlay) {
			this.layerHost.visible = false;
			this.composer.input.focus();
			this.renderStatus();
			return;
		}
		this.layerHost.visible = true;
		const model = overlayModel(this.overlay.id, this.currentChat);
		const index = Math.max(0, Math.min(this.overlay.index, model.items.length - 1));
		this.overlay.index = index;
		this.composer.input.blur();
		this.layerHost.add(buildOverlay(this.ctx(), model, index, this.renderer.width));
		this.renderStatus();
		this.renderFooter();
	}

	/* ------------------------------------------------------------------ */
	/* actions                                                             */
	/* ------------------------------------------------------------------ */

	private setTab(tab: TabId) {
		if (this.tab === tab) return;
		this.tab = tab;
		this.renderRoom();
		this.renderPanel(true);
		this.renderStatus();
		this.renderFooter();
	}

	private cycleTab(delta: number) {
		const i = TABS.indexOf(this.tab);
		const next = TABS[(i + delta + TABS.length) % TABS.length]!;
		this.setTab(next);
	}

	private cycleVersion(delta: number) {
		const max = this.currentChat.canvas.times.length;
		const current = this.version;
		const next = Math.max(1, Math.min(max, current + delta));
		if (next === current) return;
		this.versions[this.chatId] = next;
		if (this.tab === "canvas") this.renderPanel(true);
		this.renderStatus();
		this.renderFooter();
	}

	private toggleDiff() {
		const chat = this.currentChat;
		const keys = chat.msgs.flatMap((msg, i) => (msg.diff?.length ? [`${chat.id}#${i}`] : []));
		const anyOpen = keys.some((key) => this.expandedDiffs.has(key));
		for (const key of keys) {
			if (anyOpen) this.expandedDiffs.delete(key);
			else this.expandedDiffs.add(key);
		}
		if (this.tab === "chat") this.renderPanel(false);
	}

	private toggleHidden() {
		const chat = this.currentChat;
		const keys = chat.msgs.flatMap((msg, i) => (msg.hidden ? [`${chat.id}#${i}`] : []));
		const canvasKeys = chat.canvas.comps.flatMap((comp) => (comp.kind === "hidden" ? [`canvas:${comp.id}`] : []));
		const anyOpen = [...keys, ...canvasKeys].some((key) => this.openHidden.has(key));
		for (const key of [...keys, ...canvasKeys]) {
			if (anyOpen) this.openHidden.delete(key);
			else this.openHidden.add(key);
		}
		this.renderPanel(false);
	}

	private submit(raw: string) {
		const value = raw.trim();
		if (!value) return;
		if (value === "/files") {
			this.composer.input.value = "";
			this.showOverlay("files");
			return;
		}
		if (value === "@") {
			this.composer.input.value = "";
			this.showOverlay("mentions");
			return;
		}
		if (value === ":" || value === "/help" || value === "?") {
			this.composer.input.value = "";
			this.showOverlay(value === ":" ? "palette" : "help");
			return;
		}
		if (value.startsWith("/files ")) {
			this.composer.input.value = "";
			this.showOverlay("files");
			return;
		}
		const now = new Date();
		const when = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
		this.currentChat.msgs.push({ kind: "you", when, text: value, refs: [] });
		this.composer.input.value = "";
		this.tab = "chat";
		this.renderRoom();
		this.renderRail();
		this.renderContext();
		this.renderPanel(false);
		this.renderStatus();
		this.renderFooter();
		this.panel.scrollTo({ x: 0, y: Number.MAX_SAFE_INTEGER });
	}

	private activate(index: number) {
		if (!this.overlay) return;
		const model = overlayModel(this.overlay.id, this.currentChat);
		const item = model.items[index];
		if (!item) return this.closeOverlay();
		if (model.id === "help") return this.closeOverlay();
		if (model.id === "mentions") {
			this.closeOverlay();
			this.composer.input.value = `@${item.id} `;
			return;
		}
		if (model.id === "files") {
			const tab: TabId = "files";
			this.closeOverlay();
			this.setTab(tab);
			return;
		}
		if (item.id.startsWith("tab:")) {
			this.closeOverlay();
			this.setTab(item.id.slice(4) as TabId);
			return;
		}
		if (item.id === "diff") {
			this.closeOverlay();
			this.toggleDiff();
			return;
		}
		if (item.id === "hidden") {
			this.closeOverlay();
			this.toggleHidden();
			return;
		}
		if (item.id === "help") {
			this.overlay = { id: "help", index: 0 };
			this.renderOverlay();
			return;
		}
		this.closeOverlay();
	}

	private closeOverlay() {
		this.overlay = null;
		this.renderOverlay();
	}

	private moveOverlay(delta: number) {
		if (!this.overlay) return;
		const model = overlayModel(this.overlay.id, this.currentChat);
		const count = model.items.length;
		if (!count) return;
		this.overlay.index = (this.overlay.index + delta + count) % count;
		this.renderOverlay();
	}

	private onResize = () => {
		const draft = this.composer?.input.value ?? "";
		this.build();
		this.composer.input.value = draft;
	};

	/* ------------------------------------------------------------------ */
	/* keys                                                                */
	/* ------------------------------------------------------------------ */

	private onKey = (key: KeyEvent) => {
		if (key.ctrl && key.name === "c") {
			this.onQuit();
			return;
		}

		if (key.ctrl && (key.name === "n" || key.name === "p")) {
			const step = key.name === "n" ? 1 : -1;
			const at = CHATS.findIndex((chat) => chat.id === this.chatId);
			const next = CHATS[(at + step + CHATS.length) % CHATS.length]!;
			this.open(next.id, this.tab);
			return;
		}

		if (this.overlay) {
			if (key.name === "escape" || key.name === "q") this.closeOverlay();
			else if (key.name === "down" || key.name === "j") this.moveOverlay(1);
			else if (key.name === "up" || key.name === "k") this.moveOverlay(-1);
			else if (key.name === "pagedown") this.moveOverlay(5);
			else if (key.name === "pageup") this.moveOverlay(-5);
			else if (key.name === "return" || key.name === "enter") this.activate(this.overlay.index);
			key.preventDefault();
			return;
		}

		if (this.composer.input.focused && !key.ctrl) {
			if (key.name === "escape") {
				this.composer.input.blur();
				this.renderStatus();
				this.renderFooter();
				key.preventDefault();
			}
			return;
		}

		// Keys below are app shortcuts: they must not also type into the input.
		key.preventDefault();

		switch (key.name) {
			case "q":
				this.onQuit();
				return;
			case "escape":
				if (this.tab !== "chat") this.setTab("chat");
				return;
			case "i":
				this.composer.input.focus();
				this.renderStatus();
				this.renderFooter();
				return;
			case "?":
				this.showOverlay("help");
				return;
			case ":":
				this.showOverlay("palette");
				return;
			case "@":
				this.showOverlay("mentions");
				return;
			case "/":
				this.showOverlay("files");
				return;
			case "tab":
				this.cycleTab(key.shift ? -1 : 1);
				return;
			case "1":
			case "2":
			case "3":
			case "4":
			case "5":
				this.setTab(TABS[Number(key.name) - 1]!);
				return;
			case "j":
			case "down":
				this.panel.scrollBy({ x: 0, y: 1 });
				this.queueScrollSync();
				return;
			case "k":
			case "up":
				this.panel.scrollBy({ x: 0, y: -1 });
				this.queueScrollSync();
				return;
			case "pagedown":
				this.panel.scrollBy({ x: 0, y: 8 });
				this.queueScrollSync();
				return;
			case "pageup":
				this.panel.scrollBy({ x: 0, y: -8 });
				this.queueScrollSync();
				return;
			case "g":
				if (key.shift) this.panel.scrollTo({ x: 0, y: Number.MAX_SAFE_INTEGER });
				else this.panel.scrollTo({ x: 0, y: 0 });
				this.queueScrollSync();
				return;
			case "[":
				this.cycleVersion(-1);
				return;
			case "]":
				this.cycleVersion(1);
				return;
			case "v":
				this.toggleDiff();
				return;
			case "e":
				this.toggleHidden();
				return;
		}
	};
}
