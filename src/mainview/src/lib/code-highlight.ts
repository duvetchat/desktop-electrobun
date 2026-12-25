// The code of a text file's preview (#695): numbered lines as the chat's code blocks draw them, plain at once and coloured
// as a worker highlights them, part after part. A file is anyone's, and a line written for it can hold one of a grammar's
// regular expressions for minutes: so nothing is highlighted on the page's thread but where a worker can't start, and one
// that stops answering is ended, the rest left plain.
import { codeLang, escapeHtml, grammarsOf, type CodeLang } from "$lib/markdown";
import type { CodeLine } from "$lib/code-tokens";
import type { HighlightAnswer, HighlightRequest } from "$lib/code-highlight-worker";

/** How much of a text is drawn, read and coloured at once: whole lines, up to this many characters or a longer line alone. */
const PART_CHARS = 2_000;
/**
 * A part's block: the ones out of sight aren't laid out, each as high as its lines meanwhile (`--lines`), so a long file
 * opens as fast as its first screen.
 */
export const PART = "block [content-visibility:auto] [contain-intrinsic-height:auto_calc(var(--lines)*1lh)]";
/** As wide as its longest line and its numbers from the start, which the parts out of sight wouldn't say. */
const CODE = "min-w-[calc((var(--columns)+var(--digits))*1ch+6rem)]";
/** How long the worker may take over a part before it's ended. */
const STALL_MS = 3_000;
/** On the page's thread: the longest line that's read, a turn's time, and how much longer than PAGE_HELD_MS all the turns
 * may take together before the rest stays plain. */
const PAGE_LINE_LIMIT = 300;
const PAGE_TURN_MS = 12;
const PAGE_HELD_MS = 50;
const PAGE_HELD_MOST = 400;

/**
 * The most of a file that's drawn as code or as a document: its characters, and the elements they make, as a few of them
 * can make as many (a table in 8). Measured in Chrome on a desktop, and with its CPU slowed to a quarter: 500,000
 * characters of TypeScript hold the page for 80 ms at most (330) and as many of a README for 90 (400).
 */
const DRAWN_CHARS = 500_000;
const DRAWN_ELEMENTS = { code: 40_000, document: 20_000 };
/** How many stretches of colour a file gets, the rest plain: 500,000 characters of code have about 70,000. */
const COLOURED = 150_000;

/** A file's HTML as code or as a document, or null when drawing it would hold up the page: it shows as plain text then. */
export function drawable(text: string, as: keyof typeof DRAWN_ELEMENTS, draw: (text: string) => string): string | null {
	if (text.length > DRAWN_CHARS) return null;
	const html = draw(text);
	let elements = 0;
	for (let at = html.indexOf("</"); at >= 0; at = html.indexOf("</", at + 2)) elements++;
	return elements > DRAWN_ELEMENTS[as] ? null : html;
}

/** The lines of a text, however they end; one that ends in a line break has no empty line after it. */
export function linesOf(text: string): string[] {
	const lines = text.split(/\r\n?|\n/);
	if (lines.length > 1 && lines.at(-1) === "") lines.pop();
	return lines;
}

/** A text's lines in the parts it's drawn in. */
export function partsOf(lines: string[]): string[][] {
	const parts: string[][] = [];
	let size = Infinity;
	for (const line of lines) {
		if (size + line.length > PART_CHARS) {
			parts.push([]);
			size = 0;
		}
		parts.at(-1)!.push(line);
		size += line.length + 1;
	}
	return parts;
}

// How many columns the longest line takes: a tab four at most, and what comes from Hangul on, two.
function columnsOf(lines: string[]): number {
	let most = 0;
	for (const line of lines) {
		let columns = line.length;
		for (const [char] of line.matchAll(/[\t\u1100-\uffff]/g)) columns += char === "\t" ? 3 : 1;
		most = Math.max(most, columns);
	}
	return most;
}

/**
 * A code's `<code>`, its lines numbered and not highlighted yet: with a language, `highlightCodes` colours it once it's on
 * the page. Each part is a block, so colouring one lays that one out alone.
 */
export function codeHtml(text: string, lang: CodeLang | null): string {
	const lines = linesOf(text);
	let n = 0;
	const parts = partsOf(lines).map((part) => {
		const rows = part.map(
			(line) => `<span class="msg-ln" aria-hidden="true">${++n}</span><span class="msg-lc">${escapeHtml(line)}</span>`,
		);
		return `<span class="${PART}" style="--lines:${rows.length}">${rows.join("\n")}\n</span>`;
	});
	const size = `--digits:${String(lines.length).length};--columns:${columnsOf(lines)}`;
	return `<code${lang ? ` data-lang="${lang}"` : ""} class="${CODE}" style="${size}">${parts.join("")}</code>`;
}

// A line's stretches as elements, their text set as text.
function drawRow(row: Element, line: CodeLine) {
	row.replaceChildren(
		...line.map(([text, style]) => {
			if (!style) return text;
			const span = document.createElement("span");
			span.setAttribute("style", style);
			span.textContent = text;
			return span;
		}),
	);
}

/** Highlights every code of `codeHtml`'s under an element that names its language. Returns what stops it. */
export function highlightCodes(root: Element): () => void {
	const blocks = [...root.querySelectorAll<HTMLElement>("code[data-lang]")].flatMap((code) => {
		const lang = codeLang(code.dataset.lang ?? "");
		return lang ? [{ lang, rows: [...code.children].map((part) => [...part.querySelectorAll(".msg-lc")]) }] : [];
	});
	let stopped = false;
	let worker: Worker | null = null;
	let stall: ReturnType<typeof setTimeout> | undefined;
	const stop = () => {
		stopped = true;
		clearTimeout(stall);
		worker?.terminate();
	};
	if (blocks.length === 0) return stop;

	let coloured = 0;
	const drawPart = (block: number, part: number, lines: CodeLine[]) => {
		for (const line of lines) coloured += line.length;
		if (coloured > COLOURED) return stop();
		const rows = blocks[block]?.rows[part] ?? [];
		for (const [i, row] of rows.entries()) drawRow(row, lines[i] ?? []);
	};

	async function start() {
		const grammars = await grammarsOf([...new Set(blocks.map(({ lang }) => lang))]);
		if (stopped) return;
		const request: HighlightRequest = {
			grammars,
			blocks: blocks.map(({ lang, rows }) => ({
				lang,
				parts: rows.map((part) => part.map((row) => row.textContent ?? "")),
			})),
		};
		let ready = false;
		// Without its worker (one that can't load), in the page, once.
		const failed = () => {
			worker?.terminate();
			worker = null;
			if (!ready && !stopped) inPage(request, drawPart, () => stopped).catch(notHighlighted);
			ready = true;
		};
		try {
			worker = new Worker(new URL("./code-highlight-worker.ts", import.meta.url), { type: "module" });
		} catch {
			failed();
			return;
		}
		worker.onerror = failed;
		worker.onmessage = ({ data }: MessageEvent<HighlightAnswer>) => {
			if (data === "failed") return failed();
			ready = true;
			clearTimeout(stall);
			stall = setTimeout(() => worker?.terminate(), STALL_MS);
			if (data !== "ready") drawPart(data.block, data.part, data.lines);
		};
		worker.postMessage(request);
	}
	start().catch(notHighlighted);
	return stop;
}

// The code stays plain, as a chat's block whose language didn't load.
const notHighlighted = (err: unknown) => console.error("[Shiki] Couldn't highlight a file:", err);

// On the page's thread, giving the page its turn between parts: no long line, and nothing more once it held the page up.
async function inPage(
	{ grammars, blocks }: HighlightRequest,
	drawPart: (block: number, part: number, lines: CodeLine[]) => void,
	stopped: () => boolean,
) {
	const { codeReader, loadGrammars } = await import("$lib/code-tokens");
	const h = await loadGrammars(grammars);
	let turn = performance.now();
	let held = 0;
	for (const [block, { lang, parts }] of blocks.entries()) {
		const read = codeReader(h, grammars, lang, PAGE_LINE_LIMIT);
		for (const [part, lines] of parts.entries()) {
			drawPart(block, part, read(lines));
			const took = performance.now() - turn;
			if (took < PAGE_TURN_MS) continue;
			held += Math.max(0, took - PAGE_HELD_MS);
			if (held > PAGE_HELD_MOST) return;
			await new Promise((resolve) => setTimeout(resolve));
			if (stopped()) return;
			turn = performance.now();
		}
	}
}
