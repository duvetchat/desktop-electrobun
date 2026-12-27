import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { codeReader, makeHighlighter, type CodeLine } from "$lib/code-tokens";
import { grammarsOf, type CodeLang } from "$lib/markdown";

const sourceOf = (file: string) => readFileSync(join(import.meta.dir, file), "utf8").replace(/\r\n/g, "\n");

describe("how the worker reads code", () => {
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

	test("each stretch has its colours in both themes, and all of them are the code's text", async () => {
		const code = ["/** a */", "const a: string = `<b>${1 < 2}</b>`;", "", "\treturn a; // &amp;"];
		const lines = await read("typescript", [code]);
		expect(lines.map(words)).toEqual(code);
		const style = styleOf(lines[1], "const");
		expect(style).toMatch(/^--shiki-dark:#[0-9A-Fa-f]{6};--shiki-light:#[0-9A-Fa-f]{6}$/);
		expect(styleOf(lines[3], "return")).toBe(style);
	});

	// A long code is read a part after another, and a part may start in the middle of a comment or a string.
	test("its parts read as the whole code does", async () => {
		const code = sourceOf("code-worker.ts").split("\n").slice(0, 60);
		const whole = await read("typescript", [code]);
		const byLine = (lines: string[]) => lines.map((line) => [line]);
		expect(await read("typescript", byLine(code))).toEqual(whole);
		const lines = await read("typescript", byLine(["/*", "return 1", "*/", "return 1"]));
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

// Code is highlighted off the page's thread.
test("only the worker reads code: the page takes its reader's types alone, and makes no highlighter", () => {
	const page = [...new Bun.Glob("**/*.{ts,svelte}").scanSync(join(import.meta.dir, ".."))].filter(
		(file) => !/\.test\.ts$|[\\/]code-(highlight-worker|tokens)\.ts$/.test(file),
	);
	expect(page.length).toBeGreaterThan(200);
	for (const file of page) {
		const source = sourceOf(join("..", file));
		for (const [line] of source.matchAll(/^.*from "[^"]*\/code-(?:tokens|highlight-worker)";$/gm))
			expect(line, file).toStartWith("import type ");
		expect(source, file).not.toMatch(/createHighlighter|codeToHtml|codeToTokens|shiki\/(?:core|engine|wasm)/);
	}
});

test("nothing that's drawn is taken from the worker as HTML", () => {
	for (const file of ["code-blocks.ts", "code-worker.ts", "code-tokens.ts", "code-highlight-worker.ts"])
		expect(sourceOf(file), file).not.toMatch(/innerHTML|insertAdjacentHTML|codeToHtml/);
});
