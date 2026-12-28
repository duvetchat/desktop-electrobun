import { describe, expect, test } from "bun:test";
import { TooLong } from "$lib/code-highlight";
import { renderDocument } from "$lib/markdown-document";

// A Markdown file as its preview draws it (#695). What it may write as HTML, whatever the file, is in markdown.test.ts.

const LINK = (href: string, text: string) =>
	`<a href="${href}" title="${href}" target="_blank" rel="noopener noreferrer" class="msg-link">${text}</a>`;

// The document without the numbers and the parts of its code, whose lines code-highlight.test.ts reads.
const plain = (text: string) =>
	renderDocument(text)
		.replace(/<span class="msg-ln"[^>]*>\d+<\/span>/g, "")
		.replace(/<\/?span[^>]*>/g, "")
		.replace(/<code( data-lang="[a-z]+")? class="min-w[^>]*>/g, "<code$1>");

describe("a Markdown document's blocks", () => {
	test("six levels of headings, by their marks or underlined", () => {
		for (let level = 1; level <= 6; level++)
			expect(renderDocument(`${"#".repeat(level)} Title ##`)).toBe(`<h${level}>Title</h${level}>`);
		expect(renderDocument("####### seven")).toBe("<p>####### seven</p>");
		expect(renderDocument("#695 isn't one")).toBe("<p>#695 isn't one</p>");
		expect(renderDocument("One\n===\nTwo\n---")).toBe("<h1>One</h1><h2>Two</h2>");
		expect(renderDocument("# C#")).toBe("<h1>C#</h1>");
	});

	test("paragraphs, whose lines go on, and the breaks a line's end asks for", () => {
		expect(renderDocument("one\ntwo\n\nthree")).toBe("<p>one\ntwo</p><p>three</p>");
		expect(renderDocument("one  \ntwo\\\nthree")).toBe("<p>one  <br>two<br>three</p>");
		expect(renderDocument("one\r\n\r\ntwo\rthree")).toBe("<p>one</p><p>two\nthree</p>");
	});

	test("rules, which aren't a list nor a heading's underline", () => {
		for (const rule of ["---", "***", "___", "- - -", " *  *  *"]) expect(renderDocument(rule)).toBe("<hr>");
		expect(renderDocument("a\n\n---\n\nb")).toBe("<p>a</p><hr><p>b</p>");
	});

	test("lists, in each other, numbered from where they start, and with tasks", () => {
		expect(renderDocument("- a\n  - b\n- c")).toBe(
			'<ul class="msg-ul"><li>a\n<ul class="msg-ul"><li>b</li></ul></li><li>c</li></ul>',
		);
		expect(renderDocument("3. a\n4. b")).toBe('<ol class="msg-ol" start="3"><li>a</li><li>b</li></ol>');
		expect(renderDocument("1) a\n1. b")).toBe('<ol class="msg-ol"><li>a</li></ol><ol class="msg-ol"><li>b</li></ol>');
		// Apart, they're paragraphs.
		expect(renderDocument("- a\n\n- b")).toBe('<ul class="msg-ul"><li><p>a</p></li><li><p>b</p></li></ul>');
		expect(renderDocument("- [ ] to do\n- [x] done")).toBe(
			'<ul class="msg-ul"><li class="list-none">☐\uFE0E to do</li><li class="list-none">☑\uFE0E done</li></ul>',
		);
		// A year at a line's start is its sentence's.
		expect(renderDocument("It was in\n1999. Then")).toBe("<p>It was in\n1999. Then</p>");
	});

	test("quotes, with blocks in them", () => {
		expect(renderDocument("> # a\n> b\n>> c")).toBe(
			'<blockquote class="msg-blockquote"><h1>a</h1><p>b</p><blockquote class="msg-blockquote"><p>c</p></blockquote></blockquote>',
		);
	});

	test("tables, with their columns' sides", () => {
		expect(renderDocument("| a | b |\n|:--|--:|\n| 1 | `x\\|y` |\n\nafter")).toBe(
			'<div class="overflow-x-auto"><table class="msg-table"><thead><tr><th style="text-align:left">a</th>' +
				'<th style="text-align:right">b</th></tr></thead><tbody><tr><td style="text-align:left">1</td>' +
				'<td style="text-align:right"><code class="msg-inline-code">x|y</code></td></tr></tbody></table></div><p>after</p>',
		);
		// Its marks must be as many as its columns.
		expect(renderDocument("a | b\n---")).toBe("<h2>a | b</h2>");
	});

	test("code, fenced or indented, in its language when it's one Duvet highlights", () => {
		expect(plain("```ts\nconst a = 1 < 2;\n```")).toBe(
			'<pre class="msg-code-block"><code data-lang="typescript">const a = 1 &lt; 2;\n</code></pre>',
		);
		for (const info of ["", "brainfuck", "constructor", '"><img src=x>'])
			expect(plain(`~~~${info}\n**a**\n~~~\nb`)).toBe('<pre class="msg-code-block"><code>**a**\n</code></pre><p>b</p>');
		expect(plain("    a\n\n      b\n\nc")).toBe('<pre class="msg-code-block"><code>a\n\n  b\n</code></pre><p>c</p>');
		// One that's never closed goes on to the end.
		expect(plain("```\na\n\n# b")).toBe('<pre class="msg-code-block"><code>a\n\n# b\n</code></pre>');
	});

	test("what a site's generator reads at its start is code", () => {
		expect(plain("---\ntitle: a\n---\n# b")).toBe(
			'<pre class="msg-code-block"><code data-lang="yaml">title: a\n</code></pre><h1>b</h1>',
		);
	});

	test("quotes and lists in each other stop somewhere", () => {
		const html = renderDocument(`${">".repeat(5000)} a`);
		expect(html.match(/<blockquote/g)!.length).toBeLessThan(20);
		expect(html).toContain("&gt;&gt;");
	});
});

describe("a Markdown document's text", () => {
	test("emphasis, as CommonMark pairs it", () => {
		expect(renderDocument("*a* **b** ***c*** ~~d~~ `e`")).toBe(
			'<p><em>a</em> <strong>b</strong> <em><strong>c</strong></em> <del>d</del> <code class="msg-inline-code">e</code></p>',
		);
		expect(renderDocument("snake_case_name 2 * 3 * 4 \\*a\\*")).toBe("<p>snake_case_name 2 * 3 * 4 *a*</p>");
		expect(renderDocument("*a**b* c***d***e **f *g* h**")).toBe(
			"<p><em>a**b</em> c<em><strong>d</strong></em>e <strong>f <em>g</em> h</strong></p>",
		);
	});

	test("code in a line keeps its spaces, but for the one at each end that sets a ` apart", () => {
		const code = (text: string) => /<code[^>]*>([^]*)<\/code>/.exec(renderDocument(text))?.[1];
		expect(code("`` `a` ``")).toBe("`a`");
		expect(code("`  a  `")).toBe(" a ");
		expect(code("` a`")).toBe(" a");
		expect(code("`   `")).toBe("   ");
		expect(code("` `")).toBe(" ");
	});

	test("links: with a text, by a name, in angles or bare", () => {
		expect(renderDocument('[a *b*](https://a.example/x_(y) "title")')).toBe(
			`<p>${LINK("https://a.example/x_(y)", "a <em>b</em>")}</p>`,
		);
		expect(renderDocument("[a][Ref] [ref]\n\n[ref]: https://a.example/ 'title'")).toBe(
			`<p>${LINK("https://a.example/", "a")} ${LINK("https://a.example/", "ref")}</p>`,
		);
		expect(renderDocument("<https://a.example/?q=1&r=2> (https://b.example/).")).toBe(
			`<p>${LINK("https://a.example/?q=1&amp;r=2", "https://a.example/?q=1&amp;r=2")} (${LINK("https://b.example/", "https://b.example/")}).</p>`,
		);
		// An address writes its & as an entity too.
		expect(renderDocument("[a](https://a.example/?q=1&amp;r=2)")).toBe(
			`<p>${LINK("https://a.example/?q=1&amp;r=2", "a")}</p>`,
		);
		expect(renderDocument("[write](mailto:a@b.example)")).toBe(`<p>${LINK("mailto:a@b.example", "write")}</p>`);
		// A name's title comes after a space, whatever is in it.
		expect(renderDocument(`[a]\n\n[a]: https://a.example/(b) "c${String.fromCharCode(0x2028)}d"`)).toBe(
			`<p>${LINK("https://a.example/(b)", "a")}</p>`,
		);
	});

	test("a link's tooltip is the address it opens, as a browser reads it", () => {
		for (const [address, opened] of [
			// A browser leaves a tab out: this one read as duvet.chat's.
			["https://duvet.chat\t.evil.example/", "https://duvet.chat.evil.example/"],
			["https://a.example\\\\@b.example/", "https://a.example/@b.example/"],
			['https://a.example/"b', "https://a.example/%22b"],
			['mailto:a@b.example?subject="c"|d', "mailto:a@b.example?subject=%22c%22%7Cd"],
		] as const)
			expect(renderDocument(`[x](<${address}>)`), address).toBe(`<p>${LINK(opened, "x")}</p>`);
		// Not one a browser opens.
		expect(renderDocument("[x](https://)")).toBe('<p><span title="https://">x</span></p>');
	});

	test("a link to anything but http(s) or mailto is its text, which says where it went", () => {
		for (const address of [
			"javascript:alert(1)",
			"JaVaScRiPt:alert(1)",
			"data:text/html,x",
			"file:///etc/passwd",
			"duvet://open",
			"views://mainview/app.html",
			"//a.example/",
			"docs/README.md",
			"#section",
		])
			for (const text of [`[a](${address})`, `[a](<${address}>)`, `[a][r]\n\n[r]: ${address}`]) {
				const html = renderDocument(text);
				expect(html, text).toBe(`<p><span title="${address}">a</span></p>`);
			}
		expect(renderDocument("[a](java&#115;cript:alert(1))")).not.toContain("<a");
		expect(renderDocument("<javascript:alert(1)>")).toBe("<p>&lt;javascript:alert(1)&gt;</p>");
	});

	test("a picture is a link to it: nothing is asked for", () => {
		expect(renderDocument("![a cat](https://a.example/cat.png)")).toBe(
			`<p>${LINK("https://a.example/cat.png", "a cat")}</p>`,
		);
		expect(renderDocument("![](https://a.example/cat.png)")).toBe(
			`<p>${LINK("https://a.example/cat.png", "https://a.example/cat.png")}</p>`,
		);
		// A badge, a picture in a link: the link's text.
		expect(renderDocument("[![build](https://a.example/b.svg)](https://b.example/)")).toBe(
			`<p>${LINK("https://b.example/", "build")}</p>`,
		);
	});

	test("raw HTML is text", () => {
		for (const html of [
			'<img src="https://a.example/p.png" onerror="alert(1)">',
			"<script>alert(1)</script>",
			'<iframe src="https://a.example/"></iframe>',
			"<!-- a comment -->",
			"</div>",
		]) {
			const drawn = renderDocument(html);
			// But for the address in it, which is a link as any in the text.
			expect(drawn.replace(/<\/?a\b[^>]*>/g, ""), html).toBe(
				`<p>${html.replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")}</p>`,
			);
		}
		// An entity is its character, never a tag's.
		expect(renderDocument("&copy; &lt;b&gt; &#60;b&#62; &nope")).toBe("<p>&copy; &lt;b&gt; &#60;b&#62; &amp;nope</p>");
	});

	// A file isn't in a chat: it names no one there, and its reader's names, emojis and rooms aren't the file's.
	test("a mention, a custom emoji, a room, a spoiler and an emoji are the text they're written as", () => {
		const id = "0190a3b2-0000-7000-8000-000000000001";
		expect(renderDocument(`<@${id}> <:${id}:> <#${id}> ||x|| 😀 :smile: @ana`)).toBe(
			`<p>&lt;@${id}&gt; &lt;:${id}:&gt; &lt;#${id}&gt; ||x|| 😀 :smile: @ana</p>`,
		);
	});
});

// A file written to be slow: a rule that reads a text again from each of its places, or that writes an address again at
// each of its uses, takes 64 times as long when the file is eight times as long. Each is a start, something that
// repeats and an end, as a rule that ends well only fails for what comes after what repeats.
describe("takes as long as any file of its size, whatever the file", () => {
	const LINE_SEPARATOR = String.fromCharCode(0x2028);
	const starts = [
		"",
		"`",
		"` ",
		"```",
		"[a]: ",
		"[a](",
		"[a](<",
		"[a]: b\n[a]",
		"<https://",
		"https://a.example/",
		"- ",
	];
	const more = ["> ", "|", "a|b\n-|-\n", "# ", "    ", "**", "\\"];
	const runs = [
		...["[", "![", "[a](", "[a](<", "[a][", "[a]: b\n[a]", "*a_", "**a ", "*a **b ", "`a``", "~~a", "<https://"],
		...["xhttps://", "https://)", "https://a.example/(", "> ", "- ", "-\n", "|", "|-", "a|b\n-|-\n", "\\", "&amp;"],
		...["#", "# #", "\t", " ", "```\n", "---\n", "a\n", "a", "(", ")", "`", "~", "_", "=", "-", "]", ".", '"', "'"],
	];
	const ends = ["", "a", "`", " `", ")", "|", "\n", '"', LINE_SEPARATOR];

	const time = (text: string, enough: number) => {
		let ms = Infinity;
		// The fastest of a few tries: whatever else runs only adds time.
		for (let i = 0; i < 4 && ms > enough; i++) {
			const from = performance.now();
			renderDocument(text, Infinity);
			ms = Math.min(ms, performance.now() - from);
		}
		return ms;
	};
	const slow = (start: string, run: string, end: string) => {
		const text = (length: number) => start + run.repeat(Math.ceil(length / run.length)) + end;
		const short = time(text(6_000), 10);
		const long = short > 10 ? time(text(48_000), 100) : 0;
		return long > 100 && long > 24 * short ? `${long} ms: ${JSON.stringify([start, run, end])}` : null;
	};

	for (const run of runs) {
		test(
			JSON.stringify(run),
			() => {
				const found: string[] = [];
				const around = [
					...starts.flatMap((start) => ends.map((end) => ({ start, end }))),
					...more.map((start) => ({ start, end: "a" })),
				];
				for (const { start, end } of around) {
					const it = found.length < 2 ? slow(start, run, end) : null;
					if (it) found.push(it);
				}
				expect(found).toEqual([]);
			},
			60_000,
		);
	}

	test("one address used many times is written as many as the file's length allows, then its uses are text", () => {
		const address = `https://a.example/${"a".repeat(27_000)}`;
		const html = renderDocument(`[a]: ${address}\n\n${"[a]\n\n".repeat(9_000)}`);
		expect(html.match(/<a /g)!.length).toBe(3);
		expect(html.match(/\[a\]/g)!.length).toBe(8_997);
		expect(html.length).toBeLessThan(300_000);
		// One of any other length is a link at each use.
		const uses = renderDocument(`[a]: https://a.example/\n\n${"[a] ".repeat(2_000)}`);
		expect(uses.match(/<a /g)!.length).toBe(2_000);
	});
});

// Laying out one box of text as long as a file can take seconds in some scripts, wherever the text is.
test("a block of text longer than the page can lay out isn't drawn", () => {
	const long = "ก".repeat(10_001);
	for (const text of [long, `# ${long}`, `- ${long}`, `> ${long}`, `|a|\n|-|\n|${long}|`, `\`\`\`\n${long}\n\`\`\``])
		expect(() => renderDocument(text), text.slice(0, 12)).toThrow(TooLong);
	// Lines with nothing between them are one paragraph, however short each is.
	expect(() => renderDocument("ก ก\n".repeat(3_000))).toThrow(TooLong);
	expect(renderDocument("ก ก\n\n".repeat(4_000)).match(/<p>/g)!.length).toBe(4_000);
	expect(renderDocument(long.slice(1))).toBe(`<p>${long.slice(1)}</p>`);
});
