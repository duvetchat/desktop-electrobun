import { afterEach, expect, spyOn, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { HighlightAnswer, HighlightRequest } from "$lib/code-highlight-worker";
import { setLocalePref, t } from "$lib/i18n";
import { PSEUDO } from "$lib/i18n/locale";

// Code is highlighted in a worker, never on the page's thread. Loading Shiki rode every start in the layout's chunk
// (#285, #292), then every session (#317): it, a worker and a language's grammar load as a block in one Duvet
// highlights first needs them. Here the worker is its own code, run in the test: what goes between them is cloned, as
// it is between threads.
type Hears = (e: { data: HighlightRequest }) => void;
let hears: Hears = () => {};
const asked: HighlightRequest[] = [];
let page: Worker | null = null;
Object.assign(globalThis, {
	self: {
		addEventListener: (_: "message", hear: Hears) => (hears = hear),
		postMessage: (answer: HighlightAnswer) =>
			page?.onmessage?.(new MessageEvent("message", { data: structuredClone(answer) })),
	},
	Worker: class {
		onmessage = null;
		constructor() {
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the little of a Worker the page uses
			page = this as unknown as Worker;
		}
		postMessage(request: HighlightRequest) {
			asked.push(structuredClone(request));
			hears({ data: asked.at(-1)! });
		}
		terminate() {}
	},
});
await import("$lib/code-highlight-worker");
const { loadCustomTheme, renderMarkdown, resetTheme } = await import("$lib/markdown");
afterEach(() => void asked.splice(0));

const block = (lang: string, code = "const a = 1") => "```" + lang + "\n" + code + "\n```";
/** The lines of a text's code, as they're drawn. */
const linesOf = (html: string) => html.split('<span class="msg-lc">').slice(1);
const textOf = (html: string) => html.replace(/<[^>]*>/g, "");
/** A text drawn once its code is highlighted, or null while nothing asks for it to be. */
async function highlighted(text: string): Promise<string | null> {
	const plain = renderMarkdown(text);
	for (let i = 0; i < 300; i++) {
		await Bun.sleep(10);
		const html = renderMarkdown(text);
		if (html !== plain) return html;
		if (i > 30 && asked.length === 0) return null;
	}
	return null;
}

test("a block without a language, or in one Duvet doesn't highlight, stays plain and starts no worker", async () => {
	expect(page).toBeNull();
	for (const lang of ["", "brainfuck"]) {
		expect(renderMarkdown(block(lang))).toContain("const a = 1");
		expect(await highlighted(block(lang))).toBeNull();
	}
	expect(page).toBeNull();
});

test("a block shows plain at once, then its colours, with the same text on the same lines", async () => {
	const text = block("js", 'const a = `<b>&amp;"`;\r\n\n\treturn 1; // \u{1F600}\n');
	const plain = renderMarkdown(text);
	expect(plain).not.toContain("--shiki");
	const html = (await highlighted(text))!;
	expect(linesOf(html).map(textOf)).toEqual(linesOf(plain).map(textOf));
	expect(linesOf(html)[0]).toMatch(
		/^<span style="--shiki-dark:#[0-9A-F]{6};--shiki-light:#[0-9A-F]{6}">const<\/span>/i,
	);
	// All that's drawn of a line besides its text: a colour's span.
	expect(html.replace(/<span style="[-\w:;#]+">([^<]*)<\/span>/g, "$1")).toBe(plain);
	expect(asked).toHaveLength(1);
	expect(asked[0]!.langs.map(({ name }) => name)).toContain("javascript");
});

test("a language loads as a block first needs it", async () => {
	expect(await highlighted(block("py", "def a(): pass"))).toContain("--shiki-dark");
	expect(asked.map(({ langs }) => langs.map(({ name }) => name))).toEqual([["python"]]);
	expect(await highlighted(block("python", "def b(): pass"))).toContain("--shiki-dark");
	expect(asked[1]!.langs).toEqual([]);
});

test("a custom theme draws code in the dark theme's place, whatever its name, until it's reset", async () => {
	const theme = {
		name: "github-light-default",
		type: "dark",
		colors: { "editor.background": "#000000", "editor.foreground": "#111111" },
		tokenColors: [{ scope: ["storage"], settings: { foreground: "#ABCDEF" } }],
	};
	const fetched = spyOn(globalThis, "fetch").mockImplementation(
		Object.assign(async () => new Response(`// a comment\n${JSON.stringify(theme)}`), { preconnect: fetch.preconnect }),
	);
	const colours = async () =>
		/--shiki-dark:(#\w+);--shiki-light:(#\w+)">const</.exec((await highlighted(block("js")))!)!;
	try {
		const before = await colours();
		await loadCustomTheme("https://themes.test/a.json");
		const [, dark, light] = await colours();
		expect(dark).toBe("#ABCDEF");
		expect(light).toBe(before[2]!);
		await resetTheme();
		expect((await colours()).slice(1)).toEqual(before.slice(1));
	} finally {
		fetched.mockRestore();
	}
});

// #464: a custom theme that fails to load says why as it did in English ("HTTP 404", the engine's JSON error), and the
// app's own sentence in another language, which getApiError shows as it is.
test("a custom theme that fails says what it said in English, and the app's words in another language", async () => {
	let answer = () => new Response("", { status: 404 });
	const urls: string[] = [];
	const fetched = spyOn(globalThis, "fetch").mockImplementation((async (input: string | URL | Request) => {
		urls.push(input instanceof Request ? input.url : input.toString());
		return answer();
	}) as typeof fetch);
	// The loader logs each failure.
	const logged = spyOn(console, "error").mockImplementation(() => {});
	const failed = () =>
		loadCustomTheme("https://themes.test/a.json").then(
			() => new Error("the theme loaded"),
			(e: unknown) => (e instanceof Error ? e : new Error(String(e))),
		);
	try {
		expect((await failed()).message).toBe("HTTP 404");
		expect(urls).toEqual(["https://themes.test/a.json"]);
		answer = () => new Response("<!doctype html>", { status: 200 });
		expect(await failed()).toBeInstanceOf(SyntaxError);
		await setLocalePref(PSEUDO);
		for (const status of [404, 200]) {
			answer = () => new Response(status === 200 ? "<!doctype html>" : "", { status });
			expect((await failed()).message).toBe(t("settings_code_theme_failed"));
		}
	} finally {
		fetched.mockRestore();
		logged.mockRestore();
		await setLocalePref("en");
	}
});

test("the app's start highlights nothing", () => {
	const start = readFileSync(join(import.meta.dir, "../routes/app/+page.svelte"), "utf8");
	expect(start).not.toMatch(/startCodeHighlighting|code-(?:blocks|worker)/);
});
