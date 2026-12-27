// A Markdown file as its preview draws it (#695): a document, not a message. Six levels of headings, nested lists, rules,
// tables and reference links, as CommonMark and GitHub read them, and nothing of the chat's own: a mention, a custom emoji
// or a room is the text it's written as. The file is anyone's, so what it holds is text wherever it isn't Markdown: raw HTML
// shows as written, a picture is a link to it, never an <img>, as nothing may be asked for because a preview opened, and
// a link goes only to http(s) or mailto. Everything is read once, whatever it holds: no rule here goes back over a text it
// has read, so a file written to be slow takes as long as any of its size.
import { TooLong, codeHtml } from "$lib/code-highlight";
import { codeLang, escapeHtml } from "$lib/markdown";
import { webUrl } from "$lib/urls";

/** How deep quotes and lists go in each other; past it, their text shows as written. */
const MAX_DEPTH = 12;
/** The longest name a link's reference has, as CommonMark's. */
const MAX_LABEL = 999;
/**
 * The longest text a document's block may have, in characters, half of what a line of a code file may: a list or a table
 * is laid out whole once any of it shows, so a file of long ones takes them all at once.
 */
const LONGEST = 10_000;
/** How much the addresses of its references may add to a document, in characters: its own length, or this, as cmark's. */
const LEAST_EXPANSION = 100_000;

/** The document's look over the message's (message-styles.ts), whose code, quotes, tables and links it shares. */
export const DOCUMENT_TEXT = [
	"font-content text-duvet-ink text-[14.5px] leading-[1.6] wrap-anywhere select-text",
	"[&>:first-child]:mt-0 [&>:last-child]:mb-0",
	"[&_:is(h1,h2,h3,h4,h5,h6)]:mt-5 [&_:is(h1,h2,h3,h4,h5,h6)]:mb-2 [&_:is(h1,h2,h3,h4,h5,h6)]:leading-tight [&_:is(h1,h2,h3,h4,h5,h6)]:font-bold",
	"[&_h1]:text-[1.6em] [&_h2]:text-[1.35em] [&_h3]:text-[1.15em] [&_h5]:text-[0.92em] [&_h6]:text-duvet-ink2 [&_h6]:text-[0.86em]",
	"[&_p]:my-2 [&_:is(ul,ol)]:my-2 [&_li>:is(ul,ol)]:my-0.5 [&_li>p:first-child]:mt-0 [&_li>p:last-child]:mb-0",
	"[&_hr]:border-duvet-line [&_hr]:my-4",
	"[&_blockquote]:my-2 [&_blockquote>:first-child]:mt-0 [&_blockquote>:last-child]:mb-0",
	"[&_.msg-code-block]:my-2",
	// What's out of sight isn't laid out, about this high meanwhile, so a long one opens as fast as its first screen. It
	// clips what it draws, past a link's focus ring at its edge.
	"[&>*]:[content-visibility:auto] [&>*]:[contain-intrinsic-height:auto_4lh] [&>*]:[overflow-clip-margin:6px]",
].join(" ");

/** What the blocks of a document share. */
interface Shared {
	/** What `[text][name]` and `[name]` lead to, by the name's normal form. */
	references: Map<string, string>;
	/** How much more those may add to it: past it, one is text, so a long address isn't written again at each use. */
	expansion: number;
	/** The longest text a block may have: past it, laying one out would hold up the page. */
	longest: number;
}

// A line can hold any character but \r and \n, those that a . doesn't match (U+2028) among them: [^] matches them all.
const FENCE = /^ {0,3}(`{3,}|~{3,})([^]*)$/;
const HEADING = /^ {0,3}(#{1,6})(?=[ \t]|$)/;
const QUOTE = /^ {0,3}> ?/;
const ITEM = /^ {0,3}([-+*]|\d{1,9}[.)])(?=[ \t]|$)/;
const UNDERLINE = /^ {0,3}(=+|-+)[ \t]*$/;
const REFERENCE = /^ {0,3}\[([^[\]]{1,999})\]:[ \t]*<?([^\s<>]+)>?(?:[ \t]+["'(][^]*)?[ \t]*$/;
const TASK = /^\[([ xX])\][ \t]+/;

const isBlank = (line: string) => line.trim() === "";
const indentOf = (line: string) => line.length - line.trimStart().length;

/** Three or more of one of - * _, and nothing else but spaces: a rule across the page. */
function isRule(line: string): boolean {
	if (indentOf(line) > 3) return false;
	const marks = line.replace(/[ \t]+/g, "");
	return marks.length >= 3 && /^(?:-+|\*+|_+)$/.test(marks);
}

/** Whether a line ends the paragraph before it. */
function startsBlock(line: string): boolean {
	const item = ITEM.exec(line);
	// A number that isn't 1 is more often a sentence's than a list's, and a marker alone is no item, as CommonMark has it.
	if (item) return !isBlank(line.slice(item[0].length)) && (!/\d/.test(item[1]!) || /^1[.)]$/.test(item[1]!));
	return QUOTE.test(line) || HEADING.test(line) || isRule(line) || fenceOf(line) !== null;
}

/** The marks that open a fenced code, and the language they name; a ` after ``` makes it a line of text. */
function fenceOf(line: string): { marks: string; info: string } | null {
	const m = FENCE.exec(line);
	if (!m || (m[1]!.startsWith("`") && m[2]!.includes("`"))) return null;
	return { marks: m[1]!, info: m[2]!.trim() };
}

/** Whether a table starts at a line: a row, over a line of its columns' marks, as many as the row has cells. */
function startsTable(lines: string[], at: number): boolean {
	if (!lines[at]!.includes("|") || !/^[-:| \t]+$/.test(lines[at + 1] ?? "")) return false;
	const columns = cellsOf(lines[at + 1]!);
	return columns.every((mark) => /^:?-+:?$/.test(mark)) && cellsOf(lines[at]!).length === columns.length;
}

/** A row's cells: what's between its |, but for an escaped one, which is text. */
function cellsOf(row: string): string[] {
	const line = row.trim().replace(/^\|/, "");
	const cells = line.split(/(?<!\\)\|/);
	if (cells.length > 1 && isBlank(cells.at(-1)!)) cells.pop();
	return cells.map((cell) => cell.trim().replace(/\\\|/g, "|"));
}

const nameOf = (label: string) => label.trim().replace(/\s+/g, " ").toLowerCase();

/** A Markdown file's text as HTML. Throws TooLong for one with a block of text longer than `longest`. */
export function renderDocument(text: string, longest = LONGEST): string {
	const lines = text.split(/\r\n?|\n/).map((line) =>
		// The tabs that indent a line, as the four columns each goes on to.
		line.replace(/^[ \t]*\t[ \t]*/, (indent) => {
			let columns = 0;
			for (const c of indent) columns += c === "\t" ? 4 - (columns % 4) : 1;
			return " ".repeat(columns);
		}),
	);
	const references = new Map<string, string>();
	const shared: Shared = { references, expansion: Math.max(text.length, LEAST_EXPANSION), longest };
	for (const line of lines) {
		const m = REFERENCE.exec(line);
		if (m && !references.has(nameOf(m[1]!))) references.set(nameOf(m[1]!), m[2]!);
	}
	// What a site's generator reads at a file's start (its title, its date): code, not a rule and a heading.
	const end = lines[0] === "---" && /^[\w-]+:/.test(lines[1] ?? "") ? lines.indexOf("---", 1) : -1;
	const front = end > 0 ? codeBlock(lines.slice(1, end), "yaml", longest) : "";
	return front + blocks(front ? lines.slice(end + 1) : lines, shared, 0);
}

function codeBlock(lines: string[], info: string, longest: number): string {
	const lang = codeLang((/^[\w+#-]*/.exec(info)?.[0] ?? "").toLowerCase());
	return `<pre class="msg-code-block">${codeHtml(lines.join("\n"), lang, longest)}</pre>`;
}

/** The blocks of some lines. In a tight list, a paragraph is its text alone. */
function blocks(lines: string[], shared: Shared, depth: number, tight = false): string {
	const out: string[] = [];
	const paragraph = (of: string[]) => {
		const html = inline(
			of
				.map((line) => line.trimStart())
				.join("\n")
				.trimEnd(),
			shared,
		);
		out.push(tight ? html : `<p>${html}</p>`);
	};
	if (depth > MAX_DEPTH) {
		paragraph(lines);
		return out.join("");
	}
	let at = 0;
	while (at < lines.length) {
		const line = lines[at]!;
		if (isBlank(line)) {
			at++;
			continue;
		}
		const fence = fenceOf(line);
		if (fence) {
			const indent = indentOf(line);
			const code: string[] = [];
			for (at++; at < lines.length; at++) {
				const close = fenceOf(lines[at]!);
				if (close && !close.info && close.marks.startsWith(fence.marks)) break;
				code.push(lines[at]!.slice(Math.min(indent, indentOf(lines[at]!))));
			}
			at++;
			out.push(codeBlock(code, fence.info, shared.longest));
			continue;
		}
		if (indentOf(line) >= 4) {
			const code: string[] = [];
			for (; at < lines.length && (isBlank(lines[at]!) || indentOf(lines[at]!) >= 4); at++)
				code.push(lines[at]!.slice(4));
			while (isBlank(code.at(-1)!)) code.pop();
			out.push(codeBlock(code, "", shared.longest));
			continue;
		}
		const heading = HEADING.exec(line);
		if (heading) {
			const level = heading[1]!.length;
			out.push(`<h${level}>${inline(headingText(line.slice(heading[0].length)), shared)}</h${level}>`);
			at++;
			continue;
		}
		if (isRule(line)) {
			out.push("<hr>");
			at++;
			continue;
		}
		if (QUOTE.test(line)) {
			const quoted: string[] = [];
			for (; at < lines.length && QUOTE.test(lines[at]!); at++) quoted.push(lines[at]!.replace(QUOTE, ""));
			out.push(`<blockquote class="msg-blockquote">${blocks(quoted, shared, depth + 1)}</blockquote>`);
			continue;
		}
		if (ITEM.test(line)) {
			const { html, next } = list(lines, at, shared, depth);
			out.push(html);
			at = next;
			continue;
		}
		if (startsTable(lines, at)) {
			const { html, next } = table(lines, at, shared);
			out.push(html);
			at = next;
			continue;
		}
		if (REFERENCE.test(line)) {
			at++;
			continue;
		}
		const from = at;
		let underline: RegExpExecArray | null = null;
		for (at++; at < lines.length; at++) {
			const next = lines[at]!;
			if ((underline = UNDERLINE.exec(next)) || isBlank(next) || startsBlock(next) || startsTable(lines, at)) break;
		}
		if (underline) {
			const level = underline[1]!.startsWith("=") ? 1 : 2;
			out.push(`<h${level}>${inline(lines.slice(from, at).join("\n").trim(), shared)}</h${level}>`);
			at++;
		} else paragraph(lines.slice(from, at));
	}
	return out.join(tight ? "\n" : "");
}

/** A heading's text, without the #s that close it. */
function headingText(rest: string): string {
	const text = rest.trim();
	let end = text.length;
	while (text[end - 1] === "#") end--;
	return end === 0 || (end < text.length && /[ \t]/.test(text[end - 1]!)) ? text.slice(0, end).trimEnd() : text;
}

/** The list whose first item is at a line: its items, each with the lines that are its own, until a line that's none's. */
function list(lines: string[], from: number, shared: Shared, depth: number): { html: string; next: number } {
	const first = ITEM.exec(lines[from]!)![1]!;
	const kind = first.at(-1)!;
	const items: string[][] = [];
	// A blank line between two items, or two blocks of one, sets them all apart.
	let loose = false;
	let at = from;
	while (at < lines.length) {
		const marker = ITEM.exec(lines[at]!);
		if (!marker || marker[1]!.at(-1) !== kind || isRule(lines[at]!)) break;
		if (items.length > 0 && isBlank(lines[at - 1]!)) loose = true;
		const rest = lines[at]!.slice(marker[0].length);
		const pad = isBlank(rest) ? 0 : indentOf(rest);
		// Five spaces or more after the marker are code of the item's, one of them the marker's.
		const indent = marker[0].length + (pad >= 1 && pad <= 4 ? pad : 1);
		const item = [lines[at]!.slice(indent)];
		for (at++; at < lines.length; at++) {
			const line = lines[at]!;
			const afterBlank = isBlank(lines[at - 1]!);
			if (isBlank(line)) item.push("");
			else if (indentOf(line) >= indent) {
				if (afterBlank && indentOf(line) === indent) loose = true;
				item.push(line.slice(indent));
			}
			// A paragraph's line goes on it however little it's indented.
			else if (!afterBlank && !startsBlock(line) && !ITEM.test(line)) item.push(line.trimStart());
			else break;
		}
		items.push(item);
	}
	const html = items.map((item) => {
		const task = TASK.exec(item[0]!);
		const own = task ? [item[0]!.slice(task[0].length), ...item.slice(1)] : item;
		// Each a character of the text, not the emoji some systems draw ☑ as.
		const box = task ? (task[1] === " " ? "☐\uFE0E " : "☑\uFE0E ") : "";
		return `<li${task ? ' class="list-none"' : ""}>${box}${blocks(own, shared, depth + 1, !loose)}</li>`;
	});
	const ordered = /\d/.test(first);
	const start = ordered && parseInt(first) !== 1 ? ` start="${parseInt(first)}"` : "";
	const tag = ordered ? "ol" : "ul";
	return { html: `<${tag} class="msg-${tag}"${start}>${html.join("")}</${tag}>`, next: at };
}

/** The table at a line, until a line that's blank, another block or without a |. A row has the cells it's written with. */
function table(lines: string[], from: number, shared: Shared): { html: string; next: number } {
	const aligns = cellsOf(lines[from + 1]!).map((mark) => {
		const [left, right] = [mark.startsWith(":"), mark.endsWith(":")];
		return left && right ? "center" : right ? "right" : left ? "left" : "";
	});
	const row = (line: string, tag: "th" | "td") => {
		const cells = cellsOf(line)
			.slice(0, aligns.length)
			.map((cell, i) => {
				const align = aligns[i] ? ` style="text-align:${aligns[i]}"` : "";
				return `<${tag}${align}>${inline(cell, shared)}</${tag}>`;
			});
		return `<tr>${cells.join("")}</tr>`;
	};
	const rows: string[] = [];
	let at = from + 2;
	for (; at < lines.length; at++) {
		const line = lines[at]!;
		if (isBlank(line) || !line.includes("|") || startsBlock(line)) break;
		rows.push(row(line, "td"));
	}
	const body = rows.length > 0 ? `<tbody>${rows.join("")}</tbody>` : "";
	const html = `<div class="overflow-x-auto"><table class="msg-table"><thead>${row(lines[from]!, "th")}</thead>${body}</table></div>`;
	return { html, next: at };
}

// ── A block's text ──────────────────────────────────────────────────────────

/** A piece of the text's HTML, and the tags of the emphasis that closes right before it and opens right after it. */
interface Piece {
	close: string;
	html: string;
	open: string;
}

/** A run of * _ or ~~ that may open or close emphasis, among those still unmatched, as CommonMark's delimiter stack. */
interface Delimiter {
	at: number;
	mark: string;
	count: number;
	total: number;
	opens: boolean;
	closes: boolean;
	piece: Piece;
	prev: Delimiter | null;
	next: Delimiter | null;
}

/** What the text's rules start with: anything between two of them is text. */
const SPECIAL = /[\\`*_~[\]!<\n]|https?:\/\//gi;
const ESCAPABLE = /[!-/:-@[-`{-~]/;
const ANGLE_LINK = /<((?:https?:\/\/|mailto:)[^\s<>]*)>/iy;
const BARE_LINK = /https?:\/\/[^\s<>[\]`]*/iy;
// The end of a link's parentheses: where it goes, with a title that isn't shown, and with a (…) in it whole.
// The spaces it takes are few, as a longer run could be shared out among its three places in as many ways as it's long.
const DESTINATION =
	/\([ \t\n]{0,9}(?:<([^<>\n]*)>|((?:[^\s()<>]|\([^\s()<>]*\))*))(?:[ \t\n]{1,9}(?:"[^"]*"|'[^']*'))?[ \t\n]{0,9}\)/y;
const SECOND_LABEL = /\[([^[\]]{0,999})\]/y;

const matchAt = (rule: RegExp, text: string, index: number) => {
	rule.lastIndex = index;
	return rule.exec(text);
};

/** Text as HTML; an entity (&copy;, &#169;) is its character, which is text too. */
const textHtml = (text: string) =>
	escapeHtml(text).replace(/&amp;(#\d{1,7}|#x[\da-f]{1,6}|[a-z][a-z\d]{1,31});/gi, "&$1;");

/** An http(s) or mailto address as a browser reads it, so what's shown of a link is where it goes: a browser leaves out a
 * tab in one, say. A mailto's is percent-encoded whole, as the system's opener gets it. Null for any other address. */
function hrefOf(url: string): string | null {
	if (!webUrl(url) && !/^mailto:[^\s]+$/i.test(url)) return null;
	try {
		const { protocol, href } = new URL(url);
		if (protocol !== "mailto:") return href;
		return href.replace(/["<>\\^`{|}]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
	} catch {
		return null;
	}
}

/** The tags around a link's text: to an http(s) or mailto address. Any other (a file beside this one, a heading of it)
 * leads nowhere from here: its text, with where it leads as its tooltip. */
function linkTags(address: string): [string, string] {
	const url = address.replace(/\\([!-/:-@[-`{-~])/g, "$1").replace(/&amp;/g, "&");
	const to = hrefOf(url);
	if (!to) return [`<span title="${escapeHtml(url)}">`, "</span>"];
	const href = escapeHtml(to);
	return [`<a href="${href}" title="${href}" target="_blank" rel="noopener noreferrer" class="msg-link">`, "</a>"];
}

/** A bare link without the punctuation of the sentence around it: at its end, or a ) that closes one opened before it. */
function bareLink(found: string): string {
	let end = found.length;
	let unopened = found.split(")").length - found.split("(").length;
	for (; end > 0; end--) {
		const last = found[end - 1]!;
		if (last === ")" && unopened > 0) unopened--;
		else if (!/[?!.,:;*_~'"|]/.test(last)) break;
	}
	return found.slice(0, end);
}

function inline(text: string, shared: Shared): string {
	if (text.length > shared.longest) throw new TooLong();
	const pieces: Piece[] = [];
	const add = (html: string): Piece => {
		const piece = { close: "", html, open: "" };
		pieces.push(piece);
		return piece;
	};
	let last: Delimiter | null = null;
	// The [ and ![ that no ] has closed; those under the floor hold a link already, and a link holds no other.
	const brackets: { piece: Piece; image: boolean; from: number; under: Delimiter | null }[] = [];
	let floor = 0;
	// Where the runs of ` are, by their length: a run closes the code that one of the same length opens.
	let ticks: Map<number, number[]> | null = null;
	let shown = 0;
	let i = 0;
	const upTo = (from: number, next: number) => {
		if (from > shown) add(textHtml(text.slice(shown, from)));
		shown = i = next;
	};

	for (let m = matchAt(SPECIAL, text, 0); m; m = matchAt(SPECIAL, text, i)) {
		i = m.index;
		const c = m[0][0]!;
		if (c === "\\") {
			const next = text[i + 1];
			if (next === "\n") {
				upTo(i, i + 2);
				add("<br>");
			} else if (next && ESCAPABLE.test(next)) {
				upTo(i, i + 2);
				add(escapeHtml(next));
			} else i++;
		} else if (c === "\n") {
			// Two spaces at a line's end break it; a line break alone is a space.
			if (text.slice(Math.max(0, i - 2), i) === "  ") {
				upTo(i, i + 1);
				add("<br>");
			} else i++;
		} else if (c === "`") {
			ticks ??= ticksOf(text);
			let end = i;
			while (text[end] === "`") end++;
			const size = end - i;
			const runs = ticks.get(size) ?? [];
			while (runs.length > 0 && runs.at(-1)! < end) runs.pop();
			const close = runs.at(-1);
			if (close === undefined) i = end;
			else {
				upTo(i, close + size);
				const code = text.slice(end, close).replace(/\n/g, " ");
				// A space at each end is what keeps a ` in it apart from its marks.
				const spaced = code.startsWith(" ") && code.endsWith(" ") && /[^ ]/.test(code);
				const own = spaced ? code.slice(1, -1) : code;
				add(`<code class="msg-inline-code">${escapeHtml(own)}</code>`);
			}
		} else if (c === "*" || c === "_" || c === "~") {
			let end = i;
			while (text[end] === c) end++;
			const total = end - i;
			if (c === "~" && total !== 2) {
				i = end;
				continue;
			}
			const before = text[i - 1] ?? " ";
			const after = text[end] ?? " ";
			const [spaceBefore, spaceAfter] = [/\s/.test(before), /\s/.test(after)];
			const [markBefore, markAfter] = [/[\p{P}\p{S}]/u.test(before), /[\p{P}\p{S}]/u.test(after)];
			const left = !spaceAfter && (!markAfter || spaceBefore || markBefore);
			const right = !spaceBefore && (!markBefore || spaceAfter || markAfter);
			const opens = left && (c !== "_" || !right || markBefore);
			const closes = right && (c !== "_" || !left || markAfter);
			if (!opens && !closes) {
				i = end;
				continue;
			}
			upTo(i, end);
			const delimiter: Delimiter = {
				...{ at: i, mark: c, count: total, total, opens, closes },
				piece: add(text.slice(end - total, end)),
				prev: last,
				next: null,
			};
			if (last) last.next = delimiter;
			last = delimiter;
		} else if (c === "[" || (c === "!" && text[i + 1] === "[")) {
			const image = c === "!";
			const end = i + (image ? 2 : 1);
			upTo(i, end);
			brackets.push({ piece: add(image ? "![" : "["), image, from: end, under: last });
		} else if (c === "]") {
			const open = brackets.pop();
			const active = open && (open.image || brackets.length >= floor);
			const found = active ? destination(text, open.from, i, shared) : null;
			floor = Math.min(floor, brackets.length);
			if (!open || !found) {
				i++;
				continue;
			}
			const named = open.from < i;
			upTo(i, found.next);
			emphasize(last, open.under);
			last = open.under;
			if (last) last.next = null;
			// A picture in a link's text is the link's text.
			const within = open.image && brackets.length > floor;
			const [before, after] = within ? ["", ""] : linkTags(found.address);
			open.piece.html = before + (named ? "" : escapeHtml(found.address));
			add(after);
			if (!open.image) floor = brackets.length;
		} else {
			const angled = c === "<";
			// Not in the middle of a word, nor in what may be a link's text: looked at first, as a link is read to its end.
			const apart = angled || !/[\p{L}\p{N}_]/u.test(text[i - 1] ?? " ");
			const link = apart && brackets.length <= floor ? matchAt(angled ? ANGLE_LINK : BARE_LINK, text, i) : null;
			const url = angled ? link?.[1] : link && bareLink(link[0]);
			if (!link || !url || !(angled || webUrl(url))) {
				// What isn't a link after all is text to its end, so it's read once.
				i += (link ?? m)[0].length;
				continue;
			}
			upTo(i, i + (angled ? link[0].length : url.length));
			const [before, after] = linkTags(url);
			add(before + escapeHtml(url) + after);
		}
	}
	if (shown < text.length) add(textHtml(text.slice(shown)));
	emphasize(last, null);
	return pieces.map((piece) => piece.close + piece.html + piece.open).join("");
}

/** Where the runs of ` start, by their length, the last first. */
function ticksOf(text: string): Map<number, number[]> {
	const runs = new Map<number, number[]>();
	for (const { index, 0: run } of text.matchAll(/`+/g)) {
		const same = runs.get(run.length);
		if (same) same.push(index);
		else runs.set(run.length, [index]);
	}
	for (const same of runs.values()) same.reverse();
	return runs;
}

/** Where a link whose text ends at a ] goes, and where it ends: (an address), [a reference's name], or its own text's. */
function destination(
	text: string,
	from: number,
	end: number,
	shared: Shared,
): { address: string; next: number } | null {
	const next = text[end + 1];
	const whole = next === "(" ? matchAt(DESTINATION, text, end + 1) : null;
	if (whole) return { address: whole[1] ?? whole[2] ?? "", next: end + 1 + whole[0].length };
	if (shared.references.size === 0) return null;
	const second = next === "[" ? matchAt(SECOND_LABEL, text, end + 1) : null;
	const own = end - from <= MAX_LABEL ? text.slice(from, end) : "";
	const address = shared.references.get(nameOf(second?.[1] || own));
	if (address === undefined || address.length > shared.expansion) return null;
	shared.expansion -= address.length;
	return { address, next: end + 1 + (second?.[0].length ?? 0) };
}

/** Pairs the delimiters over `under`, the first that closes first, with the nearest that opens it (CommonMark's). */
function emphasize(last: Delimiter | null, under: Delimiter | null) {
	let closer = last === under ? null : last;
	while (closer && closer.prev !== under) closer = closer.prev;
	// By a closer's kind, the place under which none opens it, as an earlier one like it found: each is looked for once.
	const floors = new Map<string, number>();
	const drop = (delimiter: Delimiter) => {
		if (delimiter.prev && delimiter.prev !== under) delimiter.prev.next = delimiter.next;
		if (delimiter.next) delimiter.next.prev = delimiter.prev;
	};
	while (closer) {
		if (!closer.closes) {
			closer = closer.next;
			continue;
		}
		const kind = `${closer.mark}${closer.opens}${closer.total % 3}`;
		const floor = floors.get(kind) ?? -1;
		let opener = closer.prev;
		while (opener && opener !== under && opener.at >= floor && !pairs(opener, closer)) opener = opener.prev;
		if (!opener || opener === under || opener.at < floor) {
			floors.set(kind, closer.at);
			const next: Delimiter | null = closer.next;
			if (!closer.opens) drop(closer);
			closer = next;
			continue;
		}
		const size = opener.count >= 2 && closer.count >= 2 ? 2 : 1;
		const tag = closer.mark === "~" ? "del" : size === 2 ? "strong" : "em";
		opener.piece.open = `<${tag}>${opener.piece.open}`;
		closer.piece.close += `</${tag}>`;
		for (const used of [opener, closer]) {
			used.count -= size;
			used.piece.html = used.mark.repeat(used.count);
		}
		// Those between the two are text now.
		opener.next = closer;
		closer.prev = opener;
		if (opener.count === 0) drop(opener);
		if (closer.count === 0) {
			const next: Delimiter | null = closer.next;
			drop(closer);
			closer = next;
		}
	}
}

/** Whether a delimiter opens what another closes: the same mark, but for a run that does both in some sizes. */
const pairs = (opener: Delimiter, closer: Delimiter) =>
	opener.opens &&
	opener.mark === closer.mark &&
	!((closer.opens || opener.closes) && closer.total % 3 !== 0 && (opener.total + closer.total) % 3 === 0);
