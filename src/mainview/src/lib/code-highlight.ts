// The code of a text file's preview (#695): numbered lines as the chat's code blocks draw them, plain at once and coloured
// as a worker highlights them, part after part (code-worker.ts). Where the worker is ended, as it took too long over a
// part, or none can start, the rest stays plain: nothing is highlighted on the page's thread.
import { codeLang, escapeHtml, grammarsOf, type CodeLang } from "$lib/markdown";
import type { CodeLine } from "$lib/code-tokens";
import { CodeWorker, type PartRead } from "$lib/code-worker";

/** How much of a text is drawn, read and coloured at once: whole lines, up to this many characters or a longer line alone. */
const PART_CHARS = 2_000;
/**
 * The longest line of code, in characters: laying out a longer one can take seconds in some scripts, Thai and Arabic
 * among them. A file with one shows as plain text, whose long lines are cut.
 */
const LONGEST = 20_000;
/** A file with a line of code, or a document with a block of text, too long to lay out. */
export class TooLong extends Error {}
/**
 * A part's block: the ones out of sight aren't laid out, each as high as its lines meanwhile (`--lines`), so a long file
 * opens as fast as its first screen.
 */
const UNSEEN = "[content-visibility:auto] [contain-intrinsic-height:auto_calc(var(--lines)*1lh)]";
export const PART = `block ${UNSEEN}`;
/** A piece of a plain text's long line: a box of its own, as a block is, but one a selection copies no line break for. */
const PIECE = `inline-block w-full align-top ${UNSEEN}`;
/** How many characters of plain text go in a row, more or less. */
const ROW_CHARS = 100;
/** How far back a long line's piece looks for a space to end after. */
const CUT_BACK = 200;
/** As wide as its longest line and its numbers from the start, which the parts out of sight wouldn't say. */
const CODE = "min-w-[calc((var(--columns)+var(--digits))*1ch+6rem)]";

/**
 * The most of a file that's drawn as code or as a document: its characters, and the elements they make, as a few of them
 * can make as many (a table in 8). Measured in Chrome on a desktop, and with its CPU slowed to a quarter: 500,000
 * characters of TypeScript hold the page for 80 ms at most (330) and as many of a README for 90 (400).
 */
const DRAWN_CHARS = 500_000;
const DRAWN_ELEMENTS = { code: 40_000, document: 20_000 };
/** How many stretches of colour a file gets, the rest plain: 500,000 characters of code have about 70,000. */
const COLOURED = 150_000;

/**
 * A file's HTML as code or as a document, or null when drawing it would hold up the page, or failed: it shows as plain
 * text then.
 */
export function drawable(text: string, as: keyof typeof DRAWN_ELEMENTS, draw: (text: string) => string): string | null {
	if (text.length > DRAWN_CHARS) return null;
	let html: string;
	try {
		html = draw(text);
	} catch (err) {
		if (!(err instanceof TooLong)) console.error("[TextFilePreview] The file wasn't drawn:", err);
		return null;
	}
	// Each < is a tag's, as the file's own are escaped: one that opens an element, or is one alone (<br>), or closes it.
	let elements = 0;
	for (let at = html.indexOf("<"); at >= 0; at = html.indexOf("<", at + 1)) if (html[at + 1] !== "/") elements++;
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

/** A plain text as it's drawn, in boxes one over another: its parts, and the pieces a line longer than one is cut in. */
export function plainParts(text: string): { text: string; class: string; lines: number }[] {
	return partsOf(linesOf(text)).flatMap((lines) => {
		const pieces = lines.length === 1 ? piecesOf(lines[0]!) : [];
		if (pieces.length > 1)
			return pieces.map((piece, i) => ({
				text: i === pieces.length - 1 ? `${piece}\n` : piece,
				class: PIECE,
				lines: Math.ceil(piece.length / ROW_CHARS),
			}));
		const rows = lines.reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / ROW_CHARS)), 0);
		return [{ text: `${lines.join("\n")}\n`, class: PART, lines: rows }];
	});
}

// A line in pieces of a part's size at most: each ends after a space where one is near, and never within a character (a
// letter and its accent, an emoji of several).
function piecesOf(line: string): string[] {
	const pieces: string[] = [];
	let from = 0;
	while (line.length - from > PART_CHARS) {
		const most = from + PART_CHARS;
		const back = most - CUT_BACK;
		const space = line.slice(back, most).search(/\s\S*$/);
		const characters = new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(line.slice(back, most + 1));
		const to = back + (space >= 0 ? space + 1 : [...characters].at(-1)!.index);
		pieces.push(line.slice(from, to));
		from = to;
	}
	pieces.push(line.slice(from));
	return pieces;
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
 * the page. Each part is a block, so colouring one lays that one out alone. Throws TooLong for a line past `longest`.
 */
export function codeHtml(text: string, lang: CodeLang | null, longest = LONGEST): string {
	const lines = linesOf(text);
	if (lines.some((line) => line.length > longest)) throw new TooLong();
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
	const worker = new CodeWorker();
	const stop = () => {
		stopped = true;
		worker.end();
	};
	if (blocks.length === 0) return stop;

	let coloured = 0;
	const drawPart = ({ block, part, lines }: PartRead) => {
		for (const line of lines) coloured += line.length;
		if (coloured > COLOURED) return stop();
		const rows = blocks[block]?.rows[part] ?? [];
		for (const [i, row] of rows.entries()) drawRow(row, lines[i] ?? []);
	};

	async function start() {
		const grammars = await grammarsOf([...new Set(blocks.map(({ lang }) => lang))]);
		if (stopped) return;
		const code = blocks.map(({ lang, rows }) => ({
			lang,
			parts: rows.map((part) => part.map((row) => row.textContent ?? "")),
		}));
		await worker.read({ grammars, blocks: code }, drawPart);
		worker.end();
	}
	start().catch(notHighlighted);
	return stop;
}

// The code stays plain, as a chat's block whose language didn't load.
const notHighlighted = (err: unknown) => console.error("[Shiki] Couldn't highlight a file:", err);
