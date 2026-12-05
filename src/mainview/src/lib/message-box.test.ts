import { describe, expect, test } from "bun:test";
import {
	breakLine,
	caretAt,
	enterKey,
	formatInput,
	formatKey,
	historyInput,
	historyKey,
	lineBreaksHtml,
	mentionAfter,
	pressedPoint,
	quoteAfter,
	rawOf,
	rawOffsetOf,
	toggleFormat,
	type CaretPlace,
} from "./message-box";

// The box's nodes as a web view holds them, with only what lib/message-box.ts reads of a node.
type Fake = {
	nodeType: number;
	textContent: string | null;
	childNodes: Fake[];
	tagName?: string;
	alt?: string;
	getAttribute?: (name: string) => string | null;
};
const text = (data: string): Fake => ({ nodeType: 3, textContent: data, childNodes: [] });
const element = (tagName: string, childNodes: Fake[] = [], attributes: Record<string, string> = {}): Fake => ({
	nodeType: 1,
	textContent: null,
	childNodes,
	tagName,
	getAttribute: (name) => attributes[name] ?? null,
});
const br = () => element("BR");
const box = (...children: Fake[]) => element("DIV", children);
const KOFI = "01a1f07c-1d6a-727a-8161-196de208c63c";
const chip = () => element("SPAN", [text("@Kofi Mensah")], { "data-mention": KOFI });

/** The nodes the box holds for a text without chips: what a web view makes of the HTML ChatInput writes for it. */
function shown(raw: string): Fake {
	const lines = lineBreaksHtml(raw).split("<br>");
	return box(...lines.flatMap((line, i) => [...(line ? [text(line)] : []), ...(i < lines.length - 1 ? [br()] : [])]));
}

/** A place among the box's own nodes as a selection gives it: a container and an offset in it. */
function selection(nodes: Fake, place: CaretPlace<Fake>): [Fake, number] {
	if (typeof place.at === "number") return [place.node, place.at];
	return [nodes, nodes.childNodes.indexOf(place.node) + (place.at === "after" ? 1 : 0)];
}

/** How many lines the box shows: one, and one more for each line break that something follows. A last break shows
 * none. */
function linesShown(nodes: Fake): number {
	const breaks = nodes.childNodes.filter((n) => n.tagName === "BR").length;
	return 1 + breaks - (nodes.childNodes.at(-1)?.tagName === "BR" ? 1 : 0);
}

/** The line the caret is on, from 0: the line breaks before it. */
function caretLine(nodes: Fake, place: CaretPlace<Fake>): number {
	const [container, offset] = selection(nodes, place);
	const upTo = container === nodes ? offset : nodes.childNodes.indexOf(container);
	return nodes.childNodes.slice(0, upTo).filter((n) => n.tagName === "BR").length;
}

// #415: Shift+Enter showed a line break and left the caret where it was (WebKit, on macOS), and typing went on on the
// old line. The box makes the break itself now: one "\n" in the text, a line for it in the box, and the caret on it.
describe("Shift+Enter starts a new line", () => {
	function typed(raw: string, start: number, end = start) {
		const next = breakLine(raw, start, end);
		const nodes = shown(next.raw);
		const place = caretAt(nodes, next.caret);
		if (!place) throw new Error(`no place for the caret at ${next.caret}`);
		return { next, nodes, place };
	}

	test("at the end of the text", () => {
		const { next, nodes, place } = typed("abc", 3);
		expect(next).toEqual({ raw: "abc\n", caret: 4 });
		// One line break in what the box holds, and in what is read back from it.
		expect(nodes.childNodes.map((n) => n.tagName ?? n.textContent)).toEqual(["abc", "BR", "BR"]);
		expect(rawOf(nodes)).toBe("abc\n");
		// The caret is on the second of two lines, and reads back as where it was put.
		expect(linesShown(nodes)).toBe(2);
		expect(caretLine(nodes, place)).toBe(1);
		expect(rawOffsetOf(nodes, ...selection(nodes, place))).toBe(4);
	});

	test("in the middle of the text", () => {
		const { next, nodes, place } = typed("abcd", 2);
		expect(next).toEqual({ raw: "ab\ncd", caret: 3 });
		expect(nodes.childNodes.map((n) => n.tagName ?? n.textContent)).toEqual(["ab", "BR", "cd"]);
		expect(rawOf(nodes)).toBe("ab\ncd");
		expect(linesShown(nodes)).toBe(2);
		expect(caretLine(nodes, place)).toBe(1);
		expect(rawOffsetOf(nodes, ...selection(nodes, place))).toBe(3);
	});

	test("in an empty box", () => {
		const { next, nodes, place } = typed("", 0);
		expect(next).toEqual({ raw: "\n", caret: 1 });
		expect(nodes.childNodes.map((n) => n.tagName)).toEqual(["BR", "BR"]);
		expect(rawOf(nodes)).toBe("\n");
		expect(linesShown(nodes)).toBe(2);
		expect(caretLine(nodes, place)).toBe(1);
		expect(rawOffsetOf(nodes, ...selection(nodes, place))).toBe(1);
	});

	test("again on the new line: a line each time", () => {
		const { next, nodes, place } = typed("abc\n", 4);
		expect(next).toEqual({ raw: "abc\n\n", caret: 5 });
		expect(rawOf(nodes)).toBe("abc\n\n");
		expect(linesShown(nodes)).toBe(3);
		expect(caretLine(nodes, place)).toBe(2);
	});

	test("over a selection, whichever way it was made: the break takes its place", () => {
		expect(breakLine("abcd", 1, 3)).toEqual({ raw: "a\nd", caret: 2 });
		expect(breakLine("abcd", 3, 1)).toEqual({ raw: "a\nd", caret: 2 });
	});

	test("right after a mention's chip, and right before one", () => {
		const after = box(chip(), br(), br());
		expect(rawOf(after)).toBe(`<@${KOFI}>\n`);
		expect(caretAt(after, rawOf(after).length)).toEqual({ node: after.childNodes[1]!, at: "after" });

		// Before the chip: the chip goes down a line, and the caret with it.
		const before = box(br(), chip(), text(" "));
		expect(rawOf(before)).toBe(`\n<@${KOFI}> `);
		expect(caretAt(before, 1)).toEqual({ node: before.childNodes[0]!, at: "after" });
		expect(rawOffsetOf(before, before, 1)).toBe(1);
	});
});

describe("Enter", () => {
	const key = (over: Partial<Parameters<typeof enterKey>[0]> = {}) => ({
		key: "Enter",
		shiftKey: false,
		isComposing: false,
		...over,
	});

	test("still sends, and with Shift starts a new line", () => {
		expect(enterKey(key())).toBe("send");
		expect(enterKey(key({ shiftKey: true }))).toBe("break");
	});

	test("is the IME's own while it composes: neither sent nor a line break", () => {
		expect(enterKey(key({ isComposing: true }))).toBeNull();
		expect(enterKey(key({ shiftKey: true, isComposing: true }))).toBeNull();
	});

	test("is the only key that does either", () => {
		for (const other of ["a", "Tab", "Escape", " "]) expect(enterKey(key({ key: other, shiftKey: true }))).toBeNull();
	});
});

describe("the text the box holds", () => {
	test("comes back as it was written, line breaks and all", () => {
		for (const raw of ["", "abc", "\n", "abc\n", "abc\n\n", "\nabc", "ab\n\ncd\n"]) expect(rawOf(shown(raw))).toBe(raw);
	});

	test("a last line break shows no line, and isn't text: an emptied box is empty", () => {
		// What a web view leaves in a box whose text was deleted, and after Backspace on a last, empty line.
		expect(rawOf(box(br()))).toBe("");
		expect(rawOf(box(text("abc"), br()))).toBe("abc");
		// A caret left after that break is at the text's end, not past it.
		const left = box(br());
		expect(rawOffsetOf(left, left, 1)).toBe(0);
		const emptied = box(text("abc"), br());
		expect(rawOffsetOf(emptied, emptied, 2)).toBe(3);
	});

	test("chips and custom emoji read as their raw form", () => {
		const emoji = element("IMG", [], { "data-cemoji": "0c0ffee0" });
		const room = element("SPAN", [text("#general")], { "data-room": "0badcafe" });
		expect(rawOf(box(text("hi "), chip(), text(" in "), room, text(" "), emoji))).toBe(
			`hi <@${KOFI}> in <#0badcafe> <:0c0ffee0:>`,
		);
	});

	// What WebKit makes of a line break it is left to make: a paragraph around a break. The text counted its line and
	// the caret's offset didn't, which is how the caret stayed on the old line (#415).
	test("a paragraph a web view made is one line break, in the text and in the caret's offset", () => {
		const paragraph = element("DIV", [br()]);
		const nodes = box(text("abc"), paragraph);
		expect(rawOf(nodes)).toBe("abc\n");
		expect(rawOffsetOf(nodes, paragraph, 0)).toBe(4);
		// With text in it, and the caret in that text.
		const word = text("de");
		const written = box(text("abc"), element("DIV", [word]));
		expect(rawOf(written)).toBe("abc\nde");
		expect(rawOffsetOf(written, word, 1)).toBe(5);
		expect(caretAt(written, 5)).toEqual({ node: word, at: 1 });
	});
});

describe("the caret", () => {
	test("goes where every offset of the text says, and reads back as that offset", () => {
		const raw = "ab\n\ncd\n";
		const nodes = shown(raw);
		for (let offset = 0; offset <= raw.length; offset++) {
			const place = caretAt(nodes, offset);
			if (!place) throw new Error(`no place for the caret at ${offset}`);
			expect(rawOffsetOf(nodes, ...selection(nodes, place))).toBe(offset);
			expect(caretLine(nodes, place)).toBe(raw.slice(0, offset).split("\n").length - 1);
		}
	});

	test("past the text is at its end: before a last break, never after it", () => {
		const word = shown("abc");
		expect(caretAt(word, 99)).toEqual({ node: word.childNodes[0]!, at: 3 });
		const broken = shown("abc\n");
		expect(caretAt(broken, 99)).toEqual({ node: broken.childNodes[1]!, at: "after" });
		// The break a web view leaves in a box it emptied: the caret is before it.
		const emptied = box(br());
		expect(caretAt(emptied, 99)).toEqual({ node: emptied.childNodes[0]!, at: "before" });
		// A box that holds nothing has no place to give: the component puts the caret in the box itself.
		expect(caretAt(box(), 0)).toBeNull();
	});

	test("at the text's start is before its first node, on the first line", () => {
		const broken = shown("\nabc");
		const start = caretAt(broken, 0);
		expect(start).toEqual({ node: broken.childNodes[0]!, at: "before" });
		expect(start && caretLine(broken, start)).toBe(0);
		const mentioned = box(chip(), text(" hi"));
		expect(caretAt(mentioned, 0)).toEqual({ node: mentioned.childNodes[0]!, at: "before" });
	});

	test("goes after a chip it can't enter, and before one that follows text", () => {
		const said = text("hi ");
		const nodes = box(said, chip(), text(" "));
		const mention = `<@${KOFI}>`.length;
		expect(caretAt(nodes, 3)).toEqual({ node: said, at: 3 });
		expect(caretAt(nodes, 3 + mention)).toEqual({ node: nodes.childNodes[1]!, at: "after" });
		expect(rawOffsetOf(nodes, nodes, 2)).toBe(3 + mention);
	});
});

// #803: the field has no edge, so a press on the room round the box's text is one on the text. The box of one line, as
// the field draws it: 48 px tall, 12.4 px over and under its line and 6 px beside it, between the + button and the
// pickers' button.
describe("a press beside the box's text", () => {
	const shownBox = { left: 100, top: 500, right: 700, bottom: 548 };
	const padding = { left: 6, top: 12.4, right: 6, bottom: 12.4 };
	const press = (x: number, y: number) => pressedPoint(x, y, shownBox, padding);

	test("goes to the point of the text nearest it, where a web view finds the place on the line", () => {
		// Over the box (the bar's padding over the field): the first line, where it was pressed along it.
		expect(press(300, 495)).toEqual({ x: 300, y: 513.4 });
		// Left of it (the bar's padding, the + button's room): the line's start.
		expect(press(20, 520)).toEqual({ x: 107, y: 520 });
		// Right of it (the room by the pickers' and the send buttons, the bar's padding): the line's end.
		expect(press(760, 530)).toEqual({ x: 693, y: 530 });
		// Over and beside it at once: the corner of the text's room.
		expect(press(20, 490)).toEqual({ x: 107, y: 513.4 });
		// On the box's own padding: inside the text's room, 1 px in from its edge.
		expect(press(103, 503)).toEqual({ x: 107, y: 513.4 });
	});

	test("under the box is past the text: its end", () => {
		// The strip under the field, a thread's box's padding under it.
		expect(press(300, 548)).toBeNull();
		expect(press(20, 560)).toBeNull();
	});

	test("never leaves the text's room, however far from it", () => {
		expect(press(-5000, -5000)).toEqual({ x: 107, y: 513.4 });
		expect(press(5000, 547)).toEqual({ x: 693, y: 534.6 });
	});
});

describe("what a menu adds at the end of the box", () => {
	test("a mention, after a space where the text doesn't end in one, and a space after it", () => {
		expect(mentionAfter("", "u1")).toBe("<@u1> ");
		expect(mentionAfter("hi", "u1")).toBe(" <@u1> ");
		expect(mentionAfter("hi ", "u1")).toBe("<@u1> ");
		expect(mentionAfter("hi\n", "u1")).toBe("<@u1> ");
	});

	test("a quote, each of its lines under >, on a line of its own, with the caret on the line after it", () => {
		expect(quoteAfter("", "hello")).toBe("> hello\n");
		expect(quoteAfter("so", "one\ntwo")).toBe("\n> one\n> two\n");
		expect(quoteAfter("so\n", " \n one \r\n\n two \n")).toBe("> one\n> \n> two\n");
	});
});

// #731: Ctrl+B drew a web view's own bold in the edit box, which no saved message had, and the message box had no
// such key. A formatting key writes the Markdown the message keeps, as text.
describe("a formatting key", () => {
	const key = (
		pressed: string,
		held: Partial<Record<"metaKey" | "ctrlKey" | "altKey" | "shiftKey", boolean>> = {},
	) => ({
		key: pressed,
		metaKey: false,
		ctrlKey: false,
		altKey: false,
		shiftKey: false,
		...held,
	});

	test("is B, I or U with Ctrl, or with ⌘ on macOS, and X with Shift as well", () => {
		expect(formatKey(key("b", { ctrlKey: true }), false)).toBe("bold");
		expect(formatKey(key("I", { ctrlKey: true }), false)).toBe("italic");
		expect(formatKey(key("u", { metaKey: true }), true)).toBe("underline");
		expect(formatKey(key("X", { ctrlKey: true, shiftKey: true }), false)).toBe("strike");
	});

	test("is none without the system's own key, with Alt, or for another letter", () => {
		expect(formatKey(key("b"), false)).toBeNull();
		expect(formatKey(key("b", { metaKey: true }), false)).toBeNull();
		expect(formatKey(key("b", { ctrlKey: true }), true)).toBeNull();
		expect(formatKey(key("b", { ctrlKey: true, altKey: true }), false)).toBeNull();
		expect(formatKey(key("B", { ctrlKey: true, shiftKey: true }), false)).toBeNull();
		expect(formatKey(key("x", { ctrlKey: true }), false)).toBeNull();
		expect(formatKey(key("k", { ctrlKey: true }), false)).toBeNull();
	});

	test("on a layout with no Latin letters, is the key where a Latin one has the letter", () => {
		expect(formatKey({ ...key("и", { ctrlKey: true }), code: "KeyB" }, false)).toBe("bold");
		expect(formatKey({ ...key("Ч", { ctrlKey: true, shiftKey: true }), code: "KeyX" }, false)).toBe("strike");
		// A Latin layout's own letter wins over where its key is (AZERTY's, Dvorak's).
		expect(formatKey({ ...key("x", { ctrlKey: true }), code: "KeyB" }, false)).toBeNull();
		expect(formatKey({ ...key("1", { ctrlKey: true }), code: "Digit1" }, false)).toBeNull();
	});

	test("is also a web view's own formatting command", () => {
		expect(formatInput("formatBold")).toBe("bold");
		expect(formatInput("formatItalic")).toBe("italic");
		expect(formatInput("formatUnderline")).toBe("underline");
		expect(formatInput("formatStrikeThrough")).toBe("strike");
		expect(formatInput("insertText")).toBeNull();
	});
});

// #731: the edit box keeps its own undo history, so it reads Undo and Redo itself, from its keys and from a web view's
// own command (its Edit menu, its context menu), and none of them reaches the web view's history, the page's.
describe("an undo or a redo", () => {
	const key = (
		pressed: string,
		held: Partial<Record<"metaKey" | "ctrlKey" | "altKey" | "shiftKey", boolean>> = {},
	) => ({ key: pressed, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...held });

	test("is Z with Ctrl, or with ⌘ on macOS, and with Shift as well a redo, as is Ctrl Y off macOS", () => {
		expect(historyKey(key("z", { ctrlKey: true }), false)).toBe("undo");
		expect(historyKey(key("Z", { ctrlKey: true, shiftKey: true }), false)).toBe("redo");
		expect(historyKey(key("y", { ctrlKey: true }), false)).toBe("redo");
		expect(historyKey(key("z", { metaKey: true }), true)).toBe("undo");
		expect(historyKey(key("Z", { metaKey: true, shiftKey: true }), true)).toBe("redo");
	});

	test("is none without the system's own key, with Alt, for ⌘ Y on macOS, or for another letter", () => {
		expect(historyKey(key("z"), false)).toBeNull();
		expect(historyKey(key("z", { metaKey: true }), false)).toBeNull();
		expect(historyKey(key("z", { ctrlKey: true }), true)).toBeNull();
		expect(historyKey(key("z", { ctrlKey: true, altKey: true }), false)).toBeNull();
		expect(historyKey(key("y", { metaKey: true }), true)).toBeNull();
		expect(historyKey(key("Y", { ctrlKey: true, shiftKey: true }), false)).toBeNull();
		expect(historyKey(key("b", { ctrlKey: true }), false)).toBeNull();
	});

	test("on a layout with no Latin letters, is the key where a Latin one has Z", () => {
		expect(historyKey({ ...key("я", { ctrlKey: true }), code: "KeyZ" }, false)).toBe("undo");
	});

	test("is also a web view's own Undo and Redo", () => {
		expect(historyInput("historyUndo")).toBe("undo");
		expect(historyInput("historyRedo")).toBe("redo");
		expect(historyInput("insertText")).toBeNull();
	});
});

describe("a formatting over the selection", () => {
	test("writes its Markdown marks around it, and keeps it selected", () => {
		expect(toggleFormat("hello world", 6, 11, "bold")).toEqual({ raw: "hello **world**", start: 8, end: 13 });
		expect(toggleFormat("hello world", 0, 5, "italic")).toEqual({ raw: "*hello* world", start: 1, end: 6 });
		expect(toggleFormat("a b", 2, 3, "underline")).toEqual({ raw: "a __b__", start: 4, end: 5 });
		expect(toggleFormat("a b", 0, 1, "strike")).toEqual({ raw: "~~a~~ b", start: 2, end: 3 });
	});

	test("takes a selection made backwards", () => {
		expect(toggleFormat("hello world", 11, 6, "bold")).toEqual({ raw: "hello **world**", start: 8, end: 13 });
	});

	test("leaves the spaces at the selection's ends outside the marks, where Markdown reads them", () => {
		expect(toggleFormat("say hi there", 3, 7, "italic")).toEqual({ raw: "say *hi* there", start: 5, end: 7 });
		// Nothing but spaces: the marks go around them as they are.
		expect(toggleFormat("a  b", 1, 3, "bold")).toEqual({ raw: "a**  **b", start: 3, end: 5 });
	});

	test("with nothing selected, puts the caret between the marks, and the same key takes them out", () => {
		const on = toggleFormat("hi ", 3, 3, "bold");
		expect(on).toEqual({ raw: "hi ****", start: 5, end: 5 });
		expect(toggleFormat(on.raw, on.start, on.end, "bold")).toEqual({ raw: "hi ", start: 3, end: 3 });
	});

	test("takes its marks off when they're right outside the selection", () => {
		expect(toggleFormat("hello **world**", 8, 13, "bold")).toEqual({ raw: "hello world", start: 6, end: 11 });
		expect(toggleFormat("~~a~~ b", 2, 3, "strike")).toEqual({ raw: "a b", start: 0, end: 1 });
	});

	test("takes its marks off when the selection holds them at its ends", () => {
		expect(toggleFormat("hello **world**", 6, 15, "bold")).toEqual({ raw: "hello world", start: 6, end: 11 });
		expect(toggleFormat("*hi* there", 0, 4, "italic")).toEqual({ raw: "hi there", start: 0, end: 2 });
	});

	test("bold and italic share a character, and each key takes only its own marks", () => {
		// Italic over bold text adds to it; over text that's both, it leaves the bold.
		expect(toggleFormat("**hi**", 2, 4, "italic")).toEqual({ raw: "***hi***", start: 3, end: 5 });
		expect(toggleFormat("***hi***", 3, 5, "italic")).toEqual({ raw: "**hi**", start: 2, end: 4 });
		expect(toggleFormat("***hi***", 3, 5, "bold")).toEqual({ raw: "*hi*", start: 1, end: 3 });
		// Bold over italic text adds to it.
		expect(toggleFormat("*hi*", 1, 3, "bold")).toEqual({ raw: "***hi***", start: 3, end: 5 });
	});

	// Markdown reads its marks a line at a time (lib/markdown.ts): a pair around two lines would show as asterisks.
	test("goes around each line of a selection of several, and comes off them all", () => {
		const on = toggleFormat("one\ntwo", 0, 7, "bold");
		expect(on).toEqual({ raw: "**one**\n**two**", start: 2, end: 13 });
		expect(toggleFormat(on.raw, on.start, on.end, "bold")).toEqual({ raw: "one\ntwo", start: 0, end: 7 });
		// A blank line between them takes none.
		expect(toggleFormat("a\n\nb", 0, 4, "italic").raw).toBe("*a*\n\n*b*");
	});

	test("over several lines, some with it already, gives it to those without", () => {
		expect(toggleFormat("**one**\ntwo", 0, 11, "bold").raw).toBe("**one**\n**two**");
	});

	test("goes after what starts a quote, a heading or a list's item, which it would make text", () => {
		expect(toggleFormat("> quoted", 0, 8, "bold")).toEqual({ raw: "> **quoted**", start: 4, end: 10 });
		expect(toggleFormat("# Title", 0, 7, "italic").raw).toBe("# *Title*");
		expect(toggleFormat("- one\n- two", 0, 11, "strike").raw).toBe("- ~~one~~\n- ~~two~~");
		expect(toggleFormat("1. first", 0, 8, "underline").raw).toBe("1. __first__");
	});

	test("comes off every stretch a selection holds, not only its ends", () => {
		expect(toggleFormat("**a** and **b**", 0, 15, "bold")).toEqual({ raw: "a and b", start: 0, end: 7 });
		expect(toggleFormat("*a* *b*", 0, 7, "italic").raw).toBe("a b");
		expect(toggleFormat("~~a~~ x ~~b~~", 0, 13, "strike").raw).toBe("a x b");
		expect(toggleFormat("**a** and **b**", 2, 13, "bold")).toEqual({ raw: "a and b", start: 0, end: 7 });
	});

	test("over the start or the end of a formatted stretch, takes it from what's selected alone", () => {
		expect(toggleFormat("**hello world**", 2, 7, "bold")).toEqual({ raw: "hello **world**", start: 0, end: 5 });
		expect(toggleFormat("**hello world**", 8, 13, "bold")).toEqual({ raw: "**hello** world", start: 10, end: 15 });
		expect(toggleFormat("~~abc~~", 2, 3, "strike")).toEqual({ raw: "a~~bc~~", start: 0, end: 1 });
	});

	test("from inside a formatted stretch to past its end, grows it over all that's selected", () => {
		expect(toggleFormat("**bold** plain", 2, 14, "bold")).toEqual({ raw: "**bold plain**", start: 2, end: 12 });
		expect(toggleFormat("plain **bold**", 0, 12, "bold")).toEqual({ raw: "**plain bold**", start: 2, end: 12 });
		expect(toggleFormat("**bold** plain", 0, 14, "bold")).toEqual({ raw: "**bold plain**", start: 2, end: 12 });
	});

	test("leaves an asterisk that is a character of the text, not a mark", () => {
		expect(toggleFormat("5 * x * 3", 3, 6, "italic")).toEqual({ raw: "5 * *x* * 3", start: 5, end: 6 });
		expect(toggleFormat("2 * 3 = 6", 0, 9, "italic").raw).toBe("*2 * 3 = 6*");
		expect(toggleFormat("snake_case_name", 0, 15, "underline").raw).toBe("__snake_case_name__");
	});

	test("goes around a mention's raw form as around any text", () => {
		const raw = "hey <@01a15f8c-0000-7000-8000-0000000000a1>";
		expect(toggleFormat(raw, 4, raw.length, "bold").raw).toBe("hey **<@01a15f8c-0000-7000-8000-0000000000a1>**");
	});
});
