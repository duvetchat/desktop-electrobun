import { describe, expect, spyOn, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	CREDITS_SIZE,
	CREDITS_URL,
	chromiumCredits,
	type CreditsWindow,
	type CreditsWindowOptions,
} from "./chromium-credits";

// Chromium's credits in the Linux app (#630). A test's windows stand in for Electrobun's BrowserWindow, which only a
// desktop session draws: each records what it's asked, and what the person or the page would do to it.

/** The windows the credits made, each with what it was asked since. */
function windows() {
	const made: {
		options: CreditsWindowOptions;
		rules: string[][];
		focused: number;
		/** Its page is in (Electrobun's dom-ready). */
		loaded(): void;
		/** The person closes it (its title bar's ×). */
		closedByPerson(): void;
	}[] = [];
	const make = (options: CreditsWindowOptions): CreditsWindow => {
		const on: { ready?: () => void; close?: () => void } = {};
		const record = {
			options,
			rules: [] as string[][],
			focused: 0,
			loaded: () => on.ready?.(),
			closedByPerson: () => on.close?.(),
		};
		made.push(record);
		return {
			focus: () => void record.focused++,
			on: (event, run) => void (event === "close" && (on.close = run)),
			webview: {
				on: (event, run) => void (event === "dom-ready" && (on.ready = run)),
				setNavigationRules: (rules) => void record.rules.push(rules),
			},
		};
	};
	return { made, make };
}

const MAIN = { x: 100, y: 50, width: 1200, height: 800 };

describe("Chromium's credits", () => {
	test("open at about:credits in a sandboxed window of their own, over the middle of the main window", () => {
		const { made, make } = windows();
		chromiumCredits(make, () => MAIN)();
		expect(made).toHaveLength(1);
		expect(made[0]?.options).toEqual({
			title: "Chromium",
			url: CREDITS_URL,
			sandbox: true,
			frame: { x: 250, y: 100, ...CREDITS_SIZE },
		});
		expect(CREDITS_URL).toBe("about:credits");
	});

	test("go nowhere else once their page is in", () => {
		const { made, make } = windows();
		chromiumCredits(make, () => MAIN)();
		expect(made[0]?.rules).toEqual([]);
		made[0]?.loaded();
		expect(made[0]?.rules).toEqual([["^*"]]);
	});

	test("asked for again while open, bring that window to the front, and once it's closed, open a new one", () => {
		const { made, make } = windows();
		const open = chromiumCredits(make, () => MAIN);
		open();
		open();
		expect(made).toHaveLength(1);
		expect(made[0]?.focused).toBe(1);
		made[0]?.closedByPerson();
		open();
		expect(made).toHaveLength(2);
		expect(made[1]?.focused).toBe(0);
	});

	test("open where the system puts them when the main window's place can't be read", () => {
		const quiet = spyOn(console, "error").mockImplementation(() => {});
		try {
			const { made, make } = windows();
			chromiumCredits(make, () => {
				throw new Error("no frame");
			})();
			expect(made[0]?.options.frame).toEqual({ x: 0, y: 0, ...CREDITS_SIZE });
		} finally {
			quiet.mockRestore();
		}
	});

	test("are opened by the main window's page, on Linux alone, whose build carries CEF", () => {
		const index = readFileSync(join(import.meta.dir, "index.ts"), "utf8").replaceAll("\r\n", "\n");
		expect(index).toMatch(
			/openChromiumCredits: \(\) => \{\n\t+if \(process\.platform === "linux"\) openCredits\(\);\n\t+\},/,
		);
	});
});
