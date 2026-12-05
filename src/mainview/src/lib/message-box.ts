// The message box's text (ChatInput.svelte). The box is a contenteditable that the component writes from the raw text
// and reads back after every edit: text in text nodes, a line break as a <br>, and a mention, a room or a custom emoji
// as one node the caret can't enter, which stands for its raw form (<@id>, <#id>, <:id:>).
//
// These read only what BoxNode names of a node, so they run on the web view's nodes and on a test's stand-ins.

/** What is read of a node in the box. */
export interface BoxNode {
	readonly nodeType: number;
	readonly textContent: string | null;
	readonly childNodes: ArrayLike<BoxNode>;
	readonly tagName?: string;
	readonly alt?: string;
	getAttribute?(name: string): string | null;
}

/** A node whose children are nodes of its own kind: a place among them is one of them. */
export interface BoxTree<N extends BoxNode> extends BoxNode {
	readonly childNodes: ArrayLike<N>;
}

const TEXT_NODE = 3;

/** The raw text of a node the caret can't enter (a line break, a mention's or a room's chip, an emoji's image); null
 * for a node that holds others. */
function atom(node: BoxNode): string | null {
	if (node.tagName === "BR") return "\n";
	const mention = node.getAttribute?.("data-mention");
	if (mention) return `<@${mention}>`;
	const room = node.getAttribute?.("data-room");
	if (room) return `<#${room}>`;
	const emoji = node.getAttribute?.("data-cemoji");
	if (emoji) return `<:${emoji}:>`;
	if (node.tagName === "IMG") return node.alt ?? "";
	return null;
}

/** A paragraph, which starts on a line of its own. The component writes none: WebKit makes one for a line break it is
 * left to make. */
const startsLine = (node: BoxNode) => node.tagName === "DIV" || node.tagName === "P";

function read(node: BoxNode): string {
	if (node.nodeType === TEXT_NODE) return node.textContent ?? "";
	const raw = atom(node);
	if (raw !== null) return raw;
	return (startsLine(node) ? "\n" : "") + readChildren(node);
}

function readChildren(parent: BoxNode): string {
	let raw = "";
	for (const child of Array.from(parent.childNodes)) raw += read(child);
	return raw;
}

/**
 * The raw text the box holds. A line break that nothing follows shows no line (a web view draws a last, empty line
 * only for a second break, which lineBreaksHtml adds), so the box's last break isn't text: neither the one after a
 * text that ends in a line break, nor the one a web view leaves in a box it emptied.
 */
export function rawOf(box: BoxNode): string {
	const raw = readChildren(box);
	return raw.endsWith("\n") ? raw.slice(0, -1) : raw;
}

/**
 * How far into the raw text a caret is, given as a selection gives it: in a text node, or before the `offset`th child
 * of an element. A caret after the box's last break, which isn't text, is at the text's end.
 */
export function rawOffsetOf(box: BoxNode, container: BoxNode, offset: number): number {
	let count = 0;
	const lengthOf = (node: BoxNode) =>
		node.nodeType === TEXT_NODE ? (node.textContent ?? "").length : (atom(node)?.length ?? -1);

	function whole(node: BoxNode) {
		const length = lengthOf(node);
		if (length >= 0) {
			count += length;
			return;
		}
		if (startsLine(node)) count += 1;
		for (const child of Array.from(node.childNodes)) whole(child);
	}

	function upTo(node: BoxNode): boolean {
		if (node === container) {
			if (node.nodeType === TEXT_NODE) count += offset;
			else {
				// A paragraph's own line break comes before what it holds.
				if (node !== box && startsLine(node)) count += 1;
				const children = Array.from(node.childNodes);
				for (let i = 0; i < offset && i < children.length; i++) whole(children[i]!);
			}
			return true;
		}
		const length = lengthOf(node);
		if (length >= 0) {
			count += length;
			return false;
		}
		if (node !== box && startsLine(node)) count += 1;
		for (const child of Array.from(node.childNodes)) if (upTo(child)) return true;
		return false;
	}

	upTo(box);
	return Math.min(count, rawOf(box).length);
}

/** Where a caret goes among the box's nodes: at an offset in a text node, or right before or after a node. */
export interface CaretPlace<N> {
	readonly node: N;
	readonly at: number | "before" | "after";
}

/**
 * Where the caret goes for an offset into the raw text; null in a box that holds nothing. It goes after a node it
 * can't enter, and so before what follows a line break, on the new line; at the text's very start it goes before the
 * first node, on the first line. An offset past the text is its end, which is before the box's last break when
 * nothing follows it: text typed after that break would turn it into a line.
 */
export function caretAt<N extends BoxTree<N>>(box: N, target: number): CaretPlace<N> | null {
	let left = Math.min(target, rawOf(box).length);

	function within(node: N): CaretPlace<N> | null {
		if (node.nodeType === TEXT_NODE) {
			const length = (node.textContent ?? "").length;
			if (left <= length) return { node, at: left };
			left -= length;
			return null;
		}
		const raw = atom(node);
		if (raw !== null || startsLine(node)) {
			if (left === 0) return { node, at: "before" };
			if (raw !== null) {
				if (left <= raw.length) return { node, at: "after" };
				left -= raw.length;
				return null;
			}
			left -= 1;
		}
		for (const child of Array.from(node.childNodes)) {
			const place = within(child);
			if (place) return place;
		}
		return null;
	}

	for (const child of Array.from(box.childNodes)) {
		const place = within(child);
		if (place) return place;
	}
	return null;
}

/** An element's rectangle on screen, as a web view gives it (getBoundingClientRect), or the widths of its padding. */
export interface Sides {
	readonly left: number;
	readonly top: number;
	readonly right: number;
	readonly bottom: number;
}

/**
 * Where a press on the room round the box's text goes in it (#803): the field has no edge, so that room shows as the
 * field's own, and a press there is one on the text. It goes to the point of the text's room (the box inside its
 * padding) nearest the press, where a web view finds the place in the text nearest it, as for a press on the box: a
 * line's start for a press left of the text, its end for one right of it, the first line shown for one over the box.
 * A press under the box is past the text: null, for the text's end.
 */
export function pressedPoint(x: number, y: number, box: Sides, padding: Sides): { x: number; y: number } | null {
	if (y >= box.bottom) return null;
	// 1 px inside the text's room: on its very edge, a web view may find the padding round it instead of a line.
	const inside = (at: number, from: number, to: number) => Math.max(from + 1, Math.min(at, to - 1));
	return {
		x: inside(x, box.left + padding.left, box.right - padding.right),
		y: inside(y, box.top + padding.top, box.bottom - padding.bottom),
	};
}

/**
 * The line breaks of the box's HTML, as the box shows them: a <br> each, and one more after a text that ends in a
 * line break, without which its last, empty line doesn't show and the caret has nowhere to be on it. rawOf doesn't
 * read that last one.
 */
export function lineBreaksHtml(html: string): string {
	return html.replace(/\n/g, "<br>") + (html.endsWith("\n") ? "<br>" : "");
}

/** The text and the caret after a line break typed at the caret, or over the selection (from `start` to `end`). */
export function breakLine(raw: string, start: number, end = start): { raw: string; caret: number } {
	const from = Math.max(0, Math.min(start, end, raw.length));
	const to = Math.min(raw.length, Math.max(start, end));
	return { raw: `${raw.slice(0, from)}\n${raw.slice(to)}`, caret: from + 1 };
}

/**
 * What Enter does in the box: sends the message, or with Shift starts a new line. Neither while an IME composes, when
 * the key is the IME's own (it picks the composed text).
 */
export function enterKey(e: { key: string; shiftKey: boolean; isComposing: boolean }): "send" | "break" | null {
	if (e.key !== "Enter" || e.isComposing) return null;
	return e.shiftKey ? "break" : "send";
}

/** What a mention of `userId` adds at the end of the box's raw text: after a space, unless the text is empty or ends
 * in one, and a space after it, as a pick from the @ suggestions leaves. */
export function mentionAfter(raw: string, userId: string): string {
	return `${raw === "" || /\s$/.test(raw) ? "" : " "}<@${userId}> `;
}

/**
 * What a quote of `text` adds at the end of the box's raw text: on a line of its own, each of its lines under "> "
 * (markdown's quote, which takes one line at a time), trimmed, its blank lines at either end left out, then a line
 * break, where the reply goes on.
 */
export function quoteAfter(raw: string, text: string): string {
	const lines = text
		.replace(/\r\n?/g, "\n")
		.split("\n")
		.map((line) => line.trim());
	while (lines.length > 0 && !lines[0]) lines.shift();
	while (lines.length > 0 && !lines.at(-1)) lines.pop();
	const quote = lines.map((line) => `> ${line}`).join("\n");
	return `${raw === "" || raw.endsWith("\n") ? "" : "\n"}${quote}\n`;
}

// ── Formatting (#731) ────────────────────────────────────────────────────────
// The box holds raw text, and what a message keeps is its Markdown (lib/markdown.ts): a formatting key writes the
// Markdown's marks around the selection, as text the person sees and can edit. A web view's own bold (a <b> in the
// box) is nothing rawOf reads, so it showed in the box and was gone from the message.

/** The Markdown marks each formatting is written with, as lib/markdown.ts reads them. */
export const FORMAT_MARKS = { bold: "**", italic: "*", underline: "__", strike: "~~" } as const;

export type Format = keyof typeof FORMAT_MARKS;

/** A key's letter, lowercase: its own, or on a layout whose keys give no Latin letter (Russian, Greek), the one where a
 * Latin layout has it (`code`). Empty for any other key. */
function letterOf(e: { key: string; code?: string }): string {
	return (/^[a-z]$/i.test(e.key) ? e.key : (/^Key([A-Z])$/.exec(e.code ?? "")?.[1] ?? "")).toLowerCase();
}

/**
 * The formatting a key asks for: B, I and U with ⌘ on macOS and Ctrl elsewhere, and X with Shift as well for a
 * strikethrough. None with Alt, which makes other characters of them on some layouts. On a layout whose keys give no
 * Latin letter (Russian, Greek), the key is the one where a Latin layout has that letter (`code`).
 */
export function formatKey(
	e: { key: string; code?: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean },
	mac: boolean,
): Format | null {
	const primary = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
	if (!primary || e.altKey) return null;
	const key = letterOf(e);
	if (e.shiftKey) return key === "x" ? "strike" : null;
	if (key === "b") return "bold";
	if (key === "i") return "italic";
	if (key === "u") return "underline";
	return null;
}

/** The formatting a web view's own command asks for (a beforeinput's inputType: its menus, a system's shortcut). */
export function formatInput(inputType: string): Format | null {
	if (inputType === "formatBold") return "bold";
	if (inputType === "formatItalic") return "italic";
	if (inputType === "formatUnderline") return "underline";
	if (inputType === "formatStrikeThrough") return "strike";
	return null;
}

/**
 * Undo or redo, for a box that keeps its own history (a message's edit box): Z with ⌘ on macOS and Ctrl elsewhere
 * undoes, and with Shift as well redoes, as does Ctrl Y off macOS. The key is read as formatKey reads it: on a layout
 * whose keys give no Latin letter, the one where a Latin layout has that letter.
 */
export function historyKey(
	e: { key: string; code?: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean },
	mac: boolean,
): "undo" | "redo" | null {
	const primary = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
	if (!primary || e.altKey) return null;
	const key = letterOf(e);
	if (key === "z") return e.shiftKey ? "redo" : "undo";
	return key === "y" && !mac && !e.shiftKey ? "redo" : null;
}

/** Undo or redo, as a web view's own command asks for it (a beforeinput's inputType: its Edit menu, its context menu). */
export function historyInput(inputType: string): "undo" | "redo" | null {
	return inputType === "historyUndo" ? "undo" : inputType === "historyRedo" ? "redo" : null;
}

/** How many of `char` end at `at` (step -1) or start there (step 1). */
function run(raw: string, at: number, step: 1 | -1, char: string): number {
	let count = 0;
	for (let i = step === 1 ? at : at - 1; raw[i] === char; i += step) count++;
	return count;
}

/** Whether `count` of a mark's character on each side hold the mark: two or more for a mark of two, and for a mark of
 * one an odd number, as two of them are another mark (* in **, which *** holds with it). */
const holds = (count: number, width: number) => (width === 2 ? count >= 2 : count % 2 === 1);

const blank = (char: string | undefined) => char === undefined || /\s/.test(char);

/** What starts a line that Markdown reads as a block (a quote, a heading, a list's item): a line's marks go after it,
 * as around it they'd make it text (lib/markdown.ts). */
const BLOCK_START = /^(?:#{1,3} |-# |>>> |> |\s*[-*]\s+|\s*\d+[.)]\s+)/;

/**
 * The text from `from` to `to` without the mark it holds inside: each run of the mark's character that holds it loses
 * it. A run with a space (or nothing) on both sides is no mark but a character of the text ("2 * 3"), and stays.
 */
function unmarked(raw: string, from: number, to: number, char: string, width: number): string {
	let out = "";
	for (let i = from; i < to; ) {
		if (raw[i] !== char) {
			out += raw[i++];
			continue;
		}
		let end = i;
		while (end < to && raw[end] === char) end++;
		const count = end - i;
		const isMark = holds(count, width) && !(blank(raw[i - 1]) && blank(raw[end])) && count < to - from;
		out += char.repeat(isMark ? count - width : count);
		i = end;
	}
	return out;
}

type Toggled = { raw: string; start: number; end: number };

/** How a stretch of the selection stands to the mark: `on` when it holds it whole, right outside it or at its ends. */
function standing(raw: string, from: number, to: number, char: string, width: number) {
	const before = run(raw, from, -1, char);
	const after = run(raw, to, 1, char);
	const leading = run(raw, from, 1, char);
	const trailing = run(raw, to, -1, char);
	const outside = holds(Math.min(before, after), width);
	const ends = leading + trailing < to - from && holds(leading, width) && holds(trailing, width);
	return { outside, on: outside || ends, opened: holds(before, width), closed: holds(after, width) };
}

/** The formatting of one stretch, on one line, with text at both its ends: off when it's `on`, else on. */
function toggleStretch(raw: string, from: number, to: number, mark: string): Toggled {
	const width = mark.length;
	const char = mark[0]!;
	const at = standing(raw, from, to, char, width);
	const inner = unmarked(raw, from, to, char, width);
	const marked = inner.length !== to - from;

	// On, its marks right outside: off, with any it holds inside ("**a** and **b**" between its outer marks).
	if (at.outside) {
		return {
			raw: raw.slice(0, from - width) + inner + raw.slice(to + width),
			start: from - width,
			end: from - width + inner.length,
		};
	}
	// On, its marks at its ends: off, every one of them.
	if (at.on) return { raw: raw.slice(0, from) + inner + raw.slice(to), start: from, end: from + inner.length };

	const lineStart = raw.lastIndexOf("\n", from - 1) + 1;
	const lineEnd = raw.indexOf("\n", to) === -1 ? raw.length : raw.indexOf("\n", to);

	// It starts where a formatted stretch does, and ends short of its end or past it.
	if (at.opened && !at.closed) {
		// Past its end ("bold** plain" of "**bold** plain"): the stretch grows to hold all of it.
		if (marked)
			return { raw: raw.slice(0, from) + inner + mark + raw.slice(to), start: from, end: from + inner.length };
		// Short of it ("hello" of "**hello world**"): the formatting leaves what's selected, and starts after it.
		if (raw.slice(to, lineEnd).includes(mark)) {
			let next = to;
			while (next < lineEnd && blank(raw[next])) next++;
			const rest = raw.startsWith(mark, next) ? raw.slice(next + width) : mark + raw.slice(next);
			return {
				raw: raw.slice(0, from - width) + raw.slice(from, next) + rest,
				start: from - width,
				end: to - width,
			};
		}
		return { raw: raw.slice(0, to) + mark + raw.slice(to), start: from, end: to };
	}
	// The same from the other end: it ends where a formatted stretch does.
	if (at.closed && !at.opened) {
		if (marked) {
			return {
				raw: raw.slice(0, from) + mark + inner + raw.slice(to),
				start: from + width,
				end: from + width + inner.length,
			};
		}
		if (raw.slice(lineStart, from).includes(mark)) {
			let prev = from;
			while (prev > lineStart && blank(raw[prev - 1])) prev--;
			if (raw.endsWith(mark, prev)) {
				return {
					raw: raw.slice(0, prev - width) + raw.slice(prev, to) + raw.slice(to + width),
					start: from - width,
					end: to - width,
				};
			}
			return {
				raw: raw.slice(0, prev) + mark + raw.slice(prev, to) + raw.slice(to + width),
				start: from + width,
				end: to + width,
			};
		}
		return { raw: raw.slice(0, from) + mark + raw.slice(from), start: from + width, end: to + width };
	}

	// Off: on, around all of it, in place of any it held inside.
	return {
		raw: raw.slice(0, from) + mark + inner + mark + raw.slice(to),
		start: from + width,
		end: from + width + inner.length,
	};
}

/**
 * The stretches of a selection that take the marks: one for each of its lines with text, as Markdown reads its marks a
 * line at a time, each without the spaces at its ends, where Markdown wants none inside the marks, and without what
 * starts its line as a quote, a heading or a list's item.
 */
function stretches(raw: string, from: number, to: number): { from: number; to: number }[] {
	const found: { from: number; to: number }[] = [];
	let lineStart = raw.lastIndexOf("\n", from - 1) + 1;
	while (lineStart <= to) {
		const newline = raw.indexOf("\n", lineStart);
		const lineEnd = newline === -1 ? raw.length : newline;
		const block = BLOCK_START.exec(raw.slice(lineStart, lineEnd))?.[0].length ?? 0;
		let start = Math.max(from, lineStart + block);
		let end = Math.min(to, lineEnd);
		while (start < end && blank(raw[start])) start++;
		while (end > start && blank(raw[end - 1])) end--;
		if (start < end) found.push({ from: start, to: end });
		if (newline === -1) break;
		lineStart = newline + 1;
	}
	return found;
}

/**
 * The text and the selection after a formatting is asked for over the selection (from `start` to `end`): its marks
 * go around it, or come off when it holds them already, right outside it or at its ends. They hug its text, leaving
 * the spaces at its ends outside, and go around each of its lines, after what starts a quote or a list's item. Over
 * several lines they come off only when every line holds them; else each line that lacks them takes them. With nothing
 * selected the marks go in at the caret, which stays between them, and the same key takes them out again.
 */
export function toggleFormat(raw: string, start: number, end: number, format: Format): Toggled {
	const mark = FORMAT_MARKS[format];
	const width = mark.length;
	const char = mark[0]!;
	const from = Math.max(0, Math.min(start, end, raw.length));
	const to = Math.min(raw.length, Math.max(start, end));

	// A stretch that takes in the marks of one end alone, the others right outside it ("one**" of "**one**", as a
	// line of a selection of several comes), is the text between them.
	const parts = stretches(raw, from, to).map((part) => {
		const leading = run(raw, part.from, 1, char);
		const trailing = run(raw, part.to, -1, char);
		if (leading + trailing >= part.to - part.from) return part;
		if (!leading && holds(Math.min(run(raw, part.from, -1, char), trailing), width)) {
			return { from: part.from, to: part.to - trailing };
		}
		if (!trailing && holds(Math.min(leading, run(raw, part.to, 1, char)), width)) {
			return { from: part.from + leading, to: part.to };
		}
		return part;
	});
	// A caret, or nothing but spaces: the marks go around it as it is, or come off from right outside it.
	if (parts.length === 0) {
		if (holds(Math.min(run(raw, from, -1, char), run(raw, to, 1, char)), width)) {
			return {
				raw: raw.slice(0, from - width) + raw.slice(from, to) + raw.slice(to + width),
				start: from - width,
				end: to - width,
			};
		}
		return {
			raw: raw.slice(0, from) + mark + raw.slice(from, to) + mark + raw.slice(to),
			start: from + width,
			end: to + width,
		};
	}

	// Each line's stretch, the last first, so the places of those before it stay as they were found.
	const allOn = parts.every((part) => standing(raw, part.from, part.to, char, width).on);
	let text = raw;
	let first = from;
	let last = to;
	let grown = 0;
	for (let i = parts.length - 1; i >= 0; i--) {
		const part = parts[i]!;
		const keep = !allOn && standing(text, part.from, part.to, char, width).on;
		const next = keep ? { raw: text, start: part.from, end: part.to } : toggleStretch(text, part.from, part.to, mark);
		if (i === parts.length - 1) last = next.end;
		else grown += next.raw.length - text.length;
		if (i === 0) first = next.start;
		text = next.raw;
	}
	return { raw: text, start: first, end: last + grown };
}
