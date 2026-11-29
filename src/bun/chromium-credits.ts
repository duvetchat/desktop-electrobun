// Chromium's own credits, in the Linux app (#630). Electrobun's CEF (bundleCEF in electrobun.config.ts) carries the
// notices of Chromium and of what it's built from, which it serves at about:credits. The Licenses page asks for them
// (openChromiumCredits), and they open here, in a window of their own, as a new device's notice opens
// (e2e/notice-window.ts):
// - **Nothing in it reaches Bun:** the window is Electrobun's sandbox, whose page gets no RPC, no bun bridge, no
//   internal bridge and no socket key, and it's made with no RPC of its own.
// - **It goes nowhere else:** once its page is in (dom-ready), `^*` is its only navigation rule, so none of the
//   credits' links leads anywhere from it.
// - **One window:** asking again while it's open brings it to the front.
// The Windows and macOS builds carry no CEF: index.ts opens it on Linux alone.
import type { Rect } from "./window-frame";

/** Where CEF serves Chromium's credits. */
export const CREDITS_URL = "about:credits";

/** The window's size: room for the credits' list, which the person may resize. */
export const CREDITS_SIZE = { width: 900, height: 700 };

/** What the credits' window is made with: Electrobun's BrowserWindow takes these as they are. */
export interface CreditsWindowOptions {
	title: string;
	url: string;
	sandbox: true;
	frame: Rect;
}

/** What the credits need of the window made for them (Electrobun's BrowserWindow, or a test's). */
export interface CreditsWindow {
	focus(): void;
	on(event: "close", run: () => void): void;
	webview: {
		on(event: "dom-ready", run: () => void): void;
		setNavigationRules(rules: string[]): void;
	};
}

/**
 * What opens the credits: a window `make` makes (index.ts: Electrobun's BrowserWindow) over the middle of the main
 * window (`around`), or where the system puts it when that can't be read; while one is open, that one, in front.
 */
export function chromiumCredits(
	make: (options: CreditsWindowOptions) => CreditsWindow,
	around: () => Rect,
): () => void {
	let open: CreditsWindow | null = null;
	return () => {
		if (open) {
			open.focus();
			return;
		}
		let frame: Rect = { x: 0, y: 0, ...CREDITS_SIZE };
		try {
			const main = around();
			frame = {
				x: Math.round(main.x + (main.width - CREDITS_SIZE.width) / 2),
				y: Math.round(main.y + (main.height - CREDITS_SIZE.height) / 2),
				...CREDITS_SIZE,
			};
		} catch (error) {
			console.error("[licenses] the main window's place wasn't read for Chromium's credits:", error);
		}
		// A name, as the Licenses page's names are: nothing to translate.
		const window = make({ title: "Chromium", url: CREDITS_URL, sandbox: true, frame });
		open = window;
		window.webview.on("dom-ready", () => window.webview.setNavigationRules(["^*"]));
		window.on("close", () => {
			if (open === window) open = null;
		});
	};
}
