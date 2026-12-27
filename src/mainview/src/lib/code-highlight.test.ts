import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PART, codeHtml, drawable, highlightCodes, linesOf, partsOf } from "$lib/code-highlight";
import { codeReader, makeHighlighter, type CodeLine } from "$lib/code-tokens";
import { grammarsOf, type CodeLang } from "$lib/markdown";
import { FakeWorker } from "$lib/test-code-worker";

const sourceOf = (file: string) => readFileSync(join(import.meta.dir, file), "utf8").replace(/\r\n/g, "\n");

// A code's HTML as text, but for the numbers of its lines, as a selection copies it.
const textOf = (html: string) =>
	html
		.replace(/<span class="msg-ln"[^>]*>\d+<\/span>/g, "")
		.replace(/<[^>]*>/g, "")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&amp;/g, "&");

describe("a file's code before it's highlighted (#695)", () => {
	test("has every line numbered, and is the file's text", () => {
		const html = codeHtml("a\n\n\tb < c\n", "typescript");
		expect([...(html.match(/<span class="msg-ln" aria-hidden="true">\d+<\/span>/g) ?? [])]).toEqual(
			[1, 2, 3].map((n) => `<span class="msg-ln" aria-hidden="true">${n}</span>`),
		);
		expect(textOf(html)).toBe("a\n\n\tb < c\n");
		expect(html).toStartWith('<code data-lang="typescript" ');
		// As wide as its longest line, which is out of sight's too: a tab is four columns.
		expect(html).toContain('style="--digits:1;--columns:9"');
	});

	test("without a language, isn't to be highlighted", () => {
		expect(codeHtml("a", null)).not.toContain("data-lang");
	});

	test("what the file holds is text", () => {
		const text = `</span></code></pre><img src=x onerror="alert(1)">&lt;b&gt;<script>`;
		const html = codeHtml(text, "html");
		expect([...(html.match(/<\/?[a-z]+/g) ?? [])]).toEqual(
			"<code <span <span </span <span </span </span </code".split(" "),
		);
		expect(textOf(html)).toBe(`${text}\n`);
	});

	test("comes in parts of whole lines, which are its lines", () => {
		const text = Array.from({ length: 5000 }, (_, i) => (i % 7 === 0 ? "" : `line ${i}`)).join("\n");
		const lines = linesOf(text);
		const parts = partsOf(lines);
		expect(parts.length).toBeGreaterThan(10);
		expect(parts.flat()).toEqual(lines);
		for (const part of parts) expect(part.join("\n").length).toBeLessThanOrEqual(2000);
		// A longer line is a part of its own.
		expect(partsOf(["a", "b".repeat(9000), "c"]).map((part) => part.length)).toEqual([1, 1, 1]);
		expect(textOf(codeHtml(text, null))).toBe(`${text}\n`);
		// Each says how high it is out of sight.
		expect(codeHtml(text, null)).toContain(`<span class="${PART}" style="--lines:${parts[0]!.length}">`);
	});

	test("reads any line break, and has no line after the last one", () => {
		expect(linesOf("a\r\nb\rc\n")).toEqual(["a", "b", "c"]);
		expect(linesOf("a\n\n")).toEqual(["a", ""]);
		expect(linesOf("")).toEqual([""]);
	});
});

describe("what's too much to draw (#695)", () => {
	test("a file past 500,000 characters isn't, and nothing is made of it", () => {
		let drawn = 0;
		const draw = (text: string) => {
			drawn++;
			return text;
		};
		expect(drawable("a".repeat(500_000), "code", draw)).toHaveLength(500_000);
		expect(drawable("a".repeat(500_001), "code", draw)).toBeNull();
		expect(drawn).toBe(1);
	});

	test("nor is one whose few characters make too many elements", () => {
		expect(drawable("", "code", () => "<b></b>".repeat(40_000))).not.toBeNull();
		expect(drawable("", "code", () => "<b></b>".repeat(40_001))).toBeNull();
		expect(drawable("", "document", () => "<b></b>".repeat(20_001))).toBeNull();
		// 100 KB of empty lines.
		expect(drawable("\n".repeat(100_000), "code", (text) => codeHtml(text, null))).toBeNull();
	});
});

describe("a file's code highlighted (#695)", () => {
	const read = async (lang: CodeLang, parts: string[][]) => {
		const { langs, dark, light } = await grammarsOf([lang]);
		const h = await makeHighlighter();
		await h.loadTheme(dark, light);
		await h.loadLanguage(...langs);
		const reader = codeReader(h, { dark: dark.name!, light: light.name! }, lang);
		const lines = parts.flatMap((part) => reader(part));
		h.dispose();
		return lines;
	};
	const words = (line: CodeLine | undefined) => (line ?? []).map(([text]) => text).join("");
	const styleOf = (line: CodeLine | undefined, word: string) => line?.find(([text]) => text.trim() === word)?.[1];

	test("each stretch has its colours in both themes, and all of them are the file's text", async () => {
		const code = ["/** a */", "const a: string = `<b>${1 < 2}</b>`;", "", "\treturn a; // &amp;"];
		const lines = await read("typescript", [code]);
		expect(lines.map(words)).toEqual(code);
		const style = styleOf(lines[1], "const");
		expect(style).toMatch(/^--shiki-dark:#[0-9A-Fa-f]{6};--shiki-light:#[0-9A-Fa-f]{6}$/);
		expect(styleOf(lines[3], "return")).toBe(style);
	});

	// A file is highlighted a part after another, and a part may start in the middle of a comment or a string.
	test("its parts read as the whole file does", async () => {
		const code = sourceOf("code-highlight.ts").split("\n").slice(0, 60);
		const whole = await read("typescript", [code]);
		expect(
			await read(
				"typescript",
				code.map((line) => [line]),
			),
		).toEqual(whole);
		const comment = ["/*", "return 1", "*/", "return 1"];
		const lines = await read(
			"typescript",
			comment.map((line) => [line]),
		);
		expect(lines[1]).toHaveLength(1);
		expect(lines[1]![0]![1]).not.toBe(styleOf(lines[3], "return"));
	});

	test("a line past the limit is plain, whole", async () => {
		const long = `const a = [${"1, ".repeat(3000)}];`;
		const [first, second] = await read("typescript", [[long, "const b = 1;"]]);
		expect(first!.length).toBe(1);
		expect(words(first)).toBe(long);
		expect(second!.length).toBeGreaterThan(1);
	});
});

// The page as far as it goes here: rows that keep what's put in them, and a worker that answers when it's told to.
describe("where a file's code is highlighted (#695)", () => {
	const { made } = FakeWorker;

	class Row {
		drawn: unknown[] | null = null;
		constructor(readonly textContent: string) {}
		replaceChildren(...drawn: unknown[]) {
			this.drawn = drawn;
		}
	}
	const page = (lang: string, parts: string[][]) => {
		const rows = parts.map((part) => part.map((line) => new Row(line)));
		const code = { dataset: { lang }, children: rows.map((part) => ({ querySelectorAll: () => part })) };
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the little of an element that's asked for
		return { rows, root: { querySelectorAll: () => [code] } as unknown as Element };
	};

	const waitFor = async (what: () => boolean) => {
		for (let i = 0; i < 400 && !what(); i++) await Bun.sleep(5);
		expect(what()).toBe(true);
	};

	const before = { Worker: globalThis.Worker, document: globalThis.document };
	beforeEach(() => {
		made.length = 0;
		const createElement = (tag: string) => ({
			tag,
			style: "",
			textContent: "",
			setAttribute(name: string, value: string) {
				if (name === "style") this.style = value;
			},
		});
		Object.assign(globalThis, { Worker: FakeWorker, document: { createElement } });
	});
	afterEach(() => void Object.assign(globalThis, before));

	test("a worker is handed the lines, and each part it answers is drawn as text", async () => {
		const { rows, root } = page("typescript", [["const a = 1;", ""], ["<b>"]]);
		const stop = highlightCodes(root);
		await waitFor(() => made[0]?.asked.length === 1);
		expect(made[0]!.asked[0]!.blocks).toEqual([{ lang: "typescript", parts: [["const a = 1;", ""], ["<b>"]] }]);
		made[0]!.answer("ready");
		made[0]!.answer({ block: 0, part: 1, lines: [[["<b>", "--shiki-dark:#fff"]]] });
		expect(rows[1]![0]!.drawn).toMatchObject([{ tag: "span", textContent: "<b>", style: "--shiki-dark:#fff" }]);
		expect(rows[0]![0]!.drawn).toBeNull();
		stop();
		expect(made[0]!.ended).toBe(true);
	});

	test("closed before it's asked, no worker starts", async () => {
		highlightCodes(page("typescript", [["a"]]).root)();
		// Its grammars come all the same.
		await grammarsOf(["typescript"]);
		await Bun.sleep(20);
		expect(made).toHaveLength(0);
	});

	test("a worker that stops answering is ended, and what it didn't answer stays plain", async () => {
		const { rows, root } = page("go", [["a"], ["b"]]);
		const stop = highlightCodes(root);
		await waitFor(() => made[0]?.asked.length === 1);
		const timers = spyOn(globalThis, "setTimeout");
		try {
			made[0]!.answer({ block: 0, part: 0, lines: [[["a", ""]]] });
			// Its time, then a moment for an answer that came while the page was busy.
			for (const wait of [3000, 100]) {
				const [over, ms] = timers.mock.calls.at(-1)!;
				expect(ms).toBe(wait);
				expect(made[0]!.ended).toBe(false);
				// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the callback the timer was given
				(over as () => void)();
			}
		} finally {
			timers.mockRestore();
			stop();
		}
		expect(made[0]!.ended).toBe(true);
		expect(rows[0]![0]!.drawn).toEqual(["a"]);
		expect(rows[1]![0]!.drawn).toBeNull();
	});

	test("a file of more colours than the page can hold keeps those it has", async () => {
		const { rows, root } = page("json", [["a"], ["b"]]);
		highlightCodes(root);
		await waitFor(() => made[0]?.asked.length === 1);
		made[0]!.answer({ block: 0, part: 0, lines: [[["a", ""]]] });
		made[0]!.answer({ block: 0, part: 1, lines: [Array.from({ length: 150_000 }, () => ["b", ""])] });
		expect(rows[0]![0]!.drawn).toEqual(["a"]);
		expect(rows[1]![0]!.drawn).toBeNull();
		expect(made[0]!.ended).toBe(true);
	});

	// #695: never on the page's thread.
	test("where a worker can't load, or can't start, the code stays plain", async () => {
		for (const fail of [(worker: FakeWorker) => worker.onerror?.(), (worker: FakeWorker) => worker.answer("failed")]) {
			made.length = 0;
			const { rows, root } = page("typescript", [["const a = 1;"]]);
			highlightCodes(root);
			await waitFor(() => made[0]?.asked.length === 1);
			fail(made[0]!);
			await Bun.sleep(20);
			expect(made[0]!.ended).toBe(true);
			expect(rows[0]![0]!.drawn).toBeNull();
			expect(made).toHaveLength(1);
		}
	});

	// The chat's code blocks and a file's alike (code-blocks.ts).
	test("only the worker reads code: the page takes its reader's types alone, and makes no highlighter", () => {
		const page = readdirSync(import.meta.dir, { recursive: true, encoding: "utf8" })
			.filter((file) => /\.(ts|svelte)$/.test(file) && !/\.test\.ts$/.test(file))
			.filter((file) => !["code-highlight-worker.ts", "code-tokens.ts"].includes(file));
		expect(page).toContain("markdown.ts");
		for (const file of page) {
			const source = sourceOf(file);
			for (const [line] of source.matchAll(/^.*from "[^"]*\/code-(?:tokens|highlight-worker)";$/gm))
				expect(line, file).toStartWith("import type ");
			expect(source, file).not.toMatch(/createHighlighter|codeToHtml|codeToTokens|shiki\/(?:core|engine|wasm)/);
		}
	});

	test("nothing it draws is read as HTML", () => {
		for (const file of ["code-highlight.ts", "code-worker.ts", "code-tokens.ts", "code-highlight-worker.ts"])
			expect(sourceOf(file), file).not.toMatch(/innerHTML|insertAdjacentHTML|codeToHtml/);
	});
});
