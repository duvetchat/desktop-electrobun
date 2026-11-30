import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { streamFullScreen } from "./stream-full-screen";

/** A window that goes full screen when it's asked to, and says what it was asked. */
function fakeWindow(fullScreen = false) {
	const asked: boolean[] = [];
	return {
		asked,
		isFullScreen: () => fullScreen,
		setFullScreen(on: boolean) {
			asked.push(on);
			fullScreen = on;
		},
		/** The user's own way in or out: the system's button or shortcut. */
		byUser(on: boolean) {
			fullScreen = on;
		},
	};
}

describe("the window, full screen for a stream", () => {
	test("goes full screen as a stream fills the page, and back once it doesn't", () => {
		const win = fakeWindow();
		const screen = streamFullScreen(win, "linux");
		screen.set(true);
		expect(win.asked).toEqual([true]);
		expect(screen.ours).toBe(true);
		screen.set(false);
		expect(win.asked).toEqual([true, false]);
		expect(screen.ours).toBe(false);
	});

	test("a window the user made full screen stays so after the stream", () => {
		const win = fakeWindow(true);
		const screen = streamFullScreen(win, "darwin");
		screen.set(true);
		expect(screen.ours).toBe(false);
		screen.set(false);
		expect(win.asked).toEqual([]);
		expect(win.isFullScreen()).toBe(true);
	});

	test("asked twice, it's asked of the window once", () => {
		const win = fakeWindow();
		const screen = streamFullScreen(win, "linux");
		screen.set(true);
		screen.set(true);
		screen.set(false);
		screen.set(false);
		expect(win.asked).toEqual([true, false]);
	});

	test("a window the user took out of full screen meanwhile is left as it is", () => {
		const win = fakeWindow();
		const screen = streamFullScreen(win, "linux");
		screen.set(true);
		win.byUser(false);
		screen.set(false);
		expect(win.asked).toEqual([true]);
		expect(screen.ours).toBe(false);
	});

	test("on Windows the window is left alone: the stream fills it as it is", () => {
		const win = fakeWindow();
		const screen = streamFullScreen(win, "win32");
		screen.set(true);
		screen.set(false);
		expect(win.asked).toEqual([]);
		expect(screen.ours).toBe(false);
	});
});

const index = readFileSync(join(import.meta.dir, "index.ts"), "utf8");

test("the main window's page asks for it, and a failure stays in the log", () => {
	expect(index).toMatch(
		/streamFullScreen: \(\{ on \}\) => \{\s*try \{\s*streamScreen\.set\(on\);\s*\} catch \(err\) \{\s*console\.error\(/,
	);
});

// A reload or a sign-out while a stream filled the screen never told Bun it went: the window stayed full screen.
test("a page that loads leaves the stream's full screen", () => {
	expect(index).toMatch(/win\.webview\.on\("dom-ready", \(\) => \{\s*try \{\s*streamScreen\.set\(false\);\s*\} catch/);
});

// Kept, the window would open full screen the next time, with no stream to leave it by, or at the display's size: the
// window keeper keeps neither (main-window.test.ts), as it's told the window is full screen for a stream.
test("full screen for a stream isn't kept as the window's own", () => {
	expect(index).toMatch(
		/fullScreen: currentOS !== "win32" && win\.isFullScreen\(\),\s*\/\/[^\n]*\n\s*fullScreenForStream: streamScreen\.ours,/,
	);
});
