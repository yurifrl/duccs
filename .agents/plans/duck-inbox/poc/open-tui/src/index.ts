import { createCliRenderer } from "@opentui/core";
import { createTestRenderer } from "@opentui/core/testing";
import { App } from "./app";
import { C } from "./theme";

const DUMP = process.argv.includes("--dump");
const arg = (name: string): string | undefined => {
	const i = process.argv.indexOf(`--${name}`);
	return i >= 0 ? process.argv[i + 1] : undefined;
};

async function dump() {
	const setup = await createTestRenderer({ width: 120, height: 46, backgroundColor: C.paper });
	const app = new App(setup.renderer, () => {});
	app.mount();
	const chat = arg("chat") ?? "one-pass";
	const tab = arg("tab") as "chat" | "canvas" | "files" | "explain" | "page" | undefined;
	app.open(chat, tab ?? "chat", Number(arg("scroll") ?? 0));
	await setup.renderOnce();
	process.stdout.write(setup.captureCharFrame() + "\n");
	app.dispose();
	await setup.dispose();
}

async function live() {
	const renderer = await createCliRenderer({
		backgroundColor: C.paper,
		exitOnCtrlC: false,
	});
	let stopped = false;
	const quit = () => {
		if (stopped) return;
		stopped = true;
		app.dispose();
		renderer.destroy();
		void renderer.closed.then(() => process.exit(0));
	};
	const app = new App(renderer, quit);
	app.mount();
}

if (DUMP) {
	await dump();
} else {
	await live();
}
