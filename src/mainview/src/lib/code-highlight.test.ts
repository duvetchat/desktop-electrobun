import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PART, TooLong, codeHtml, drawable, highlightCodes, linesOf, partsOf, plainParts } from "$lib/code-highlight";
import { grammarsOf } from "$lib/markdown";
import { FakeWorker } from "$lib/test-code-worker";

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
		// An element alone is one too: 250,000 of these were drawn as none.
		expect(drawable("", "document", () => "<br>".repeat(20_001))).toBeNull();
		expect(drawable("", "document", () => "<hr>".repeat(20_000))).not.toBeNull();
		// 100 KB of empty lines.
		expect(drawable("\n".repeat(100_000), "code", (text) => codeHtml(text, null))).toBeNull();
	});

	test("nor is one with a line of code past 20,000 characters", () => {
		expect(() => codeHtml(`a\n${"b".repeat(20_001)}`, null)).toThrow(TooLong);
		expect(drawable(`a\n${"b".repeat(20_001)}`, "code", (text) => codeHtml(text, null))).toBeNull();
		expect(drawable(`a\n${"b".repeat(20_000)}`, "code", (text) => codeHtml(text, null))).not.toBeNull();
	});

	test("one that fails to be drawn shows as plain text, and says so in the console", () => {
		const said = spyOn(console, "error").mockImplementation(() => {});
		try {
			const failing = () => {
				throw new RangeError("Invalid string length");
			};
			expect(drawable("a", "document", failing)).toBeNull();
			expect(said).toHaveBeenCalledTimes(1);
		} finally {
			said.mockRestore();
		}
	});
});

// Laying out one line as long as a file takes seconds in Thai or Arabic: each piece is a box of its own.
describe("a plain text (#695)", () => {
	const textsOf = (text: string) => plainParts(text).map((part) => part.text);

	test("is its lines, in parts, each as high as its rows are", () => {
		expect(plainParts("a\nb\n")).toEqual([{ text: "a\nb\n", class: PART, lines: 2 }]);
		expect(plainParts(`${"a".repeat(250)}\n\nb`)[0]!.lines).toBe(5);
		expect(plainParts("")).toEqual([{ text: "\n", class: PART, lines: 1 }]);
	});

	test("has its long lines in pieces, which are the whole line, with no line break of their own", () => {
		const long = "สวัสดีชาวโลก".repeat(1000);
		const parts = plainParts(`a\n${long}\nb`);
		expect(parts.map((part) => part.text).join("")).toBe(`a\n${long}\nb\n`);
		for (const part of parts) expect(part.text.length).toBeLessThanOrEqual(2001);
		// Pieces are inline: a selection copies a line break between two blocks.
		const pieces = parts.slice(1, -1);
		expect(pieces.length).toBeGreaterThan(5);
		for (const piece of pieces) expect(piece.class).toStartWith("inline-block w-full ");
		expect([parts[0]!.class, parts.at(-1)!.class]).toEqual([PART, PART]);
		expect(pieces.map((piece) => piece.text.endsWith("\n"))).toEqual([...pieces.slice(1).map(() => false), true]);
	});

	test("cuts a line after a space where one is near, and never within a character", () => {
		const words = "palabra ".repeat(1000);
		for (const piece of textsOf(words)) expect(piece).toMatch(/ \n?$/);
		for (const character of ["é", "👩‍👩‍👧", "😀", "नि"]) {
			const line = `x${character.repeat(5000)}`;
			const pieces = textsOf(line);
			expect(pieces.join("")).toBe(`${line}\n`);
			for (const piece of pieces.slice(1)) expect(piece.startsWith(character), character).toBe(true);
		}
		// One character as long as a piece is cut all the same.
		const marks = `a${"\u0301".repeat(9000)}`;
		expect(textsOf(marks).join("")).toBe(`${marks}\n`);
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

	test("nothing it draws is read as HTML", () => {
		const source = readFileSync(join(import.meta.dir, "code-highlight.ts"), "utf8");
		expect(source).not.toMatch(/innerHTML|insertAdjacentHTML|codeToHtml/);
	});
});
