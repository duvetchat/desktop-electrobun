import { afterAll, afterEach, beforeEach, describe, expect, jest, mock, spyOn, test } from "bun:test";
// @ts-expect-error: Svelte ships no types for its internals, and these draw as a component's template does.
import { effect_root, render_effect } from "svelte/internal/client";
import type { Grammars } from "$lib/code-tokens";
import type { CodeLang } from "$lib/markdown";
import { FakeWorker, settled } from "$lib/test-code-worker";

// Outside a webview, svelte/reactivity is the server's, which subscribes to nothing.
// @ts-expect-error: the client's, by its file.
mock.module("svelte/reactivity", () => import("../../node_modules/svelte/src/reactivity/index-client.js"));
const { CodeBlocks } = await import("$lib/code-blocks");

// The chat's code blocks are highlighted off the page's thread, with a time limit. Here the worker is a made-up one,
// which answers, or not, when the test says so.
const { made } = FakeWorker;
const DRAWN = 50;
const LIMIT = 3_000;
const LAST_CALL = 100;

const grammarOf = new Map<CodeLang, Grammars["langs"][number]>();
const dark: Grammars["dark"] = { name: "dark" };
const light: Grammars["light"] = { name: "light" };
const grammarsOf = async ([lang]: CodeLang[]): Promise<Grammars> => {
	const grammar = grammarOf.get(lang!) ?? { name: lang!, scopeName: lang!, patterns: [], repository: {} };
	grammarOf.set(lang!, grammar);
	return { langs: [grammar], dark, light };
};
const blocksOf = (load = grammarsOf) => new CodeBlocks(load, (text, style) => (style ? `<${style}>${text}` : text));

type Drawn = (string[] | null)[];
const ends: (() => void)[] = [];
/** Draws a block as a component would, again each time it changes: what it drew each time, and what takes it away. */
function drawn(blocks: InstanceType<typeof CodeBlocks>, lang: CodeLang, ...lines: string[]) {
	const all: Drawn = [];
	const end: () => void = effect_root(() => render_effect(() => void all.push(blocks.html(lang, lines))));
	ends.push(end);
	return { all, end };
}

/** What the last worker was asked for last: the lines of its block. */
const askedOf = (worker = made.at(-1)) => worker?.asked.at(-1)?.blocks.map(({ parts }) => parts.flat().join("|"));
/** The last worker highlights what it was asked for: every line in one colour. */
function highlight(colour = "red", worker = made.at(-1)!) {
	const { blocks } = worker.asked.at(-1)!;
	worker.answer("ready");
	for (const [block, { parts }] of blocks.entries())
		for (const [part, lines] of parts.entries())
			worker.answer({ block, part, lines: lines.map((line) => [[line, colour]]) });
	worker.answer("done");
}
async function later(ms: number) {
	await settled();
	jest.advanceTimersByTime(ms);
	await settled();
}

const { Worker } = globalThis;
beforeEach(() => {
	made.length = 0;
	Object.assign(globalThis, { Worker: FakeWorker });
	jest.useFakeTimers();
});
afterEach(() => {
	for (const end of ends.splice(0)) end();
	jest.clearAllTimers();
	jest.useRealTimers();
	Object.assign(globalThis, { Worker });
});
afterAll(() => mock.restore());

describe("a chat's code block", () => {
	test("is plain at once, and drawn again with its colours, which are asked for once", async () => {
		const blocks = blocksOf();
		const { all } = drawn(blocks, "go", "a", "b");
		expect(all).toEqual([null]);
		await settled();
		expect(askedOf()).toEqual(["a|b"]);
		highlight();
		await later(DRAWN);
		expect(all).toEqual([null, ["<red>a", "<red>b"]]);

		// Drawn elsewhere, or again after its row went, it has them at once.
		ends.splice(0)[0]!();
		expect(drawn(blocks, "go", "a", "b").all).toEqual([["<red>a", "<red>b"]]);
		await later(LIMIT * 2);
		expect(made).toHaveLength(1);
		expect(made[0]!.asked).toHaveLength(1);
	});

	test("out of time, stays plain, and isn't tried again; the ones after it are highlighted", async () => {
		const blocks = blocksOf();
		const other = drawn(blocks, "go", "quick");
		const slow = drawn(blocks, "go", "slow");
		await settled();
		expect(askedOf()).toEqual(["slow"]);
		made[0]!.answer("ready");
		await later(LIMIT + LAST_CALL - 1);
		expect(made[0]!.ended).toBe(false);
		await later(1);
		// Ended in the middle of it, and the next one goes to another.
		expect(made[0]!.ended).toBe(true);
		expect(made).toHaveLength(2);
		expect(askedOf()).toEqual(["quick"]);
		// Which is handed the language and the themes again.
		expect(made[1]!.asked[0]!.langs).toHaveLength(1);
		expect(made[1]!.asked[0]!.themes).toHaveLength(2);
		highlight();
		await later(DRAWN);
		expect(other.all).toEqual([null, ["<red>quick"]]);

		expect(drawn(blocks, "go", "slow").all).toEqual([null]);
		await later(LIMIT);
		expect(slow.all).toEqual([null]);
		expect(made).toHaveLength(2);
		expect(made[1]!.asked).toHaveLength(1);
	});

	test("in a language given up three times is plain from then on, and other languages aren't", async () => {
		const blocks = blocksOf();
		for (const line of ["1", "2", "3"]) {
			drawn(blocks, "go", line);
			await settled();
			expect(askedOf()).toEqual([line]);
			made.at(-1)!.answer("ready");
			await later(LIMIT + LAST_CALL);
		}
		expect(made).toHaveLength(3);
		expect(drawn(blocks, "go", "4").all).toEqual([null]);
		const { all } = drawn(blocks, "python", "5");
		await settled();
		expect(made).toHaveLength(4);
		expect(askedOf()).toEqual(["5"]);
		highlight();
		await later(DRAWN);
		expect(all).toEqual([null, ["<red>5"]]);
		expect(made[3]!.asked).toHaveLength(1);
	});

	test("whose grammar doesn't load stays plain", async () => {
		const logged = spyOn(console, "error").mockImplementation(() => {});
		const blocks = blocksOf(async (langs) => {
			if (langs[0] === "go") throw new Error("offline");
			return grammarsOf(langs);
		});
		const go = drawn(blocks, "go", "a");
		const python = drawn(blocks, "python", "b");
		await settled();
		highlight();
		await later(DRAWN);
		expect(go.all).toEqual([null]);
		expect(python.all).toEqual([null, ["<red>b"]]);
		expect(logged).toHaveBeenCalledTimes(1);
		logged.mockRestore();
	});

	// Never on the page's thread instead.
	test("where no worker can start stays plain, and no other is started", async () => {
		const failures: [string, () => void][] = [
			["it can't be made", () => {}],
			["it doesn't load", () => made[0]!.onerror?.()],
		];
		for (const [why, fail] of failures) {
			made.length = 0;
			let tries = 0;
			class Refused extends FakeWorker {
				constructor() {
					super();
					tries++;
					if (why === "it can't be made") throw new Error("refused");
				}
			}
			Object.assign(globalThis, { Worker: Refused });
			const blocks = blocksOf();
			const first = drawn(blocks, "go", "a");
			const second = drawn(blocks, "python", "b");
			await settled();
			fail();
			await later(LIMIT);
			expect(drawn(blocks, "css", "c").all, why).toEqual([null]);
			await later(LIMIT);
			expect(tries, why).toBe(1);
			expect([first.all, second.all], why).toEqual([[null], [null]]);
		}
	});

	test("nobody draws any more isn't highlighted, and the last one drawn goes first", async () => {
		const blocks = blocksOf();
		drawn(blocks, "go", "first");
		const gone = drawn(blocks, "go", "gone");
		drawn(blocks, "go", "last");
		await settled();
		expect(askedOf()).toEqual(["last"]);
		gone.end();
		await settled();
		highlight();
		await settled();
		expect(askedOf()).toEqual(["first"]);
		highlight();
		await settled();
		expect(made[0]!.asked).toHaveLength(2);
		// Drawn again, it is.
		drawn(blocks, "go", "gone");
		await settled();
		expect(askedOf()).toEqual(["gone"]);
	});

	test("draws its text once with the others of it highlighted meanwhile", async () => {
		const blocks = blocksOf();
		let draws = 0;
		const code = Array.from({ length: 200 }, (_, i) => `${i}`);
		const end: () => void = effect_root(() =>
			render_effect(() => {
				draws++;
				for (const line of code) blocks.html("go", [line]);
			}),
		);
		ends.push(end);
		for (let i = 0; i < code.length; i++) {
			await settled();
			highlight();
		}
		await later(DRAWN);
		expect(made[0]!.asked).toHaveLength(200);
		expect(draws).toBe(2);
	});

	test("has the same text in each line as the plain one, whatever comes back", async () => {
		const blocks = blocksOf();
		const { all } = drawn(blocks, "go", "a b", "c", "d");
		await settled();
		made[0]!.answer(
			"ready",
			{
				block: 0,
				part: 0,
				lines: [
					[
						["a", "red"],
						[" b", ""],
					],
					[["other", "red"]],
				],
			},
			"done",
		);
		await later(DRAWN);
		expect(all.at(-1)).toEqual(["<red>a b", "c", "d"]);
	});

	test("is kept highlighted up to a bound, past which the ones drawn longest ago are asked for again", async () => {
		const blocks = blocksOf();
		const read = async (line: string) => {
			const { all, end } = drawn(blocks, "go", line);
			await settled();
			if (all[0] === null) {
				highlight();
				await later(DRAWN);
			}
			end();
			await settled();
			return all[0] !== null;
		};
		const big = (c: string) => c.repeat(1_500_000);
		// Each is kept twice, its code and its HTML: two fit, three don't.
		expect([await read(big("a")), await read(big("b"))]).toEqual([false, false]);
		expect(await read(big("a"))).toBe(true);
		expect(await read(big("c"))).toBe(false);
		expect(await read(big("a"))).toBe(true);
		expect(await read(big("b"))).toBe(false);
	});

	test("is highlighted again in another theme, also one on its way as the theme changed", async () => {
		const blocks = blocksOf();
		drawn(blocks, "go", "a");
		await settled();
		highlight();
		await later(DRAWN);
		const onItsWay = drawn(blocks, "go", "b");
		await settled();
		blocks.themeChanged();
		highlight("old");
		await settled();
		highlight("new");
		await later(DRAWN);
		expect(onItsWay.all).toEqual([null, ["<new>b"]]);
		const { all } = drawn(blocks, "go", "a");
		await settled();
		highlight("new");
		await later(DRAWN);
		expect(all).toEqual([null, ["<new>a"]]);
	});
});

describe("the worker that highlights code", () => {
	test("is handed each language and theme once", async () => {
		const blocks = blocksOf();
		for (const [lang, handed] of [
			["go", ["go"]],
			["go", []],
			["python", ["python"]],
		] as [CodeLang, string[]][]) {
			drawn(blocks, lang, `${lang} ${handed.length}`);
			await settled();
			const request = made[0]!.asked.at(-1)!;
			expect(request.langs.map(({ name }) => name)).toEqual(handed);
			expect([request.dark, request.light]).toEqual(["dark", "light"]);
			highlight();
			await settled();
		}
		expect(made[0]!.asked.map(({ themes }) => themes.length)).toEqual([2, 0, 0]);
	});

	test("goes after a minute without code, with its memory, and the next block starts another", async () => {
		const blocks = blocksOf();
		drawn(blocks, "go", "a");
		await settled();
		highlight();
		await later(59_000);
		drawn(blocks, "go", "b");
		await settled();
		highlight();
		await later(59_999);
		expect(made[0]!.ended).toBe(false);
		await later(1);
		expect(made[0]!.ended).toBe(true);
		drawn(blocks, "go", "c");
		await settled();
		expect(made).toHaveLength(2);
		expect(made[1]!.asked[0]!.langs).toHaveLength(1);
	});

	// The page's timers go first once it's free again, or awake.
	test("has an answer that came while the page was busy taken before it's ended", async () => {
		const blocks = blocksOf();
		const { all } = drawn(blocks, "go", "a");
		await settled();
		made[0]!.answer("ready");
		await later(LIMIT);
		highlight();
		await later(DRAWN);
		expect(made[0]!.ended).toBe(false);
		expect(all).toEqual([null, ["<red>a"]]);
	});
});
