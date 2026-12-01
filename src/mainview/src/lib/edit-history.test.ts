import { describe, expect, test } from "bun:test";
import { EditHistory, TYPING_JOINS_MS, type EditStep } from "./edit-history";

const at = (raw: string, start = raw.length, end = start): EditStep => ({ raw, start, end });

// #731: in a message's edit box, Ctrl+Z after a formatting key left the marks, and went to the web view's history,
// which is the page's: it undid the newest edit it had, the message box's, and took the caret there. The box keeps a
// history of its own, as the message box does.
describe("an edit box's own undo history", () => {
	test("takes a formatting key back in place, with the selection it was made over, and puts it back", () => {
		const edits = new EditHistory(at("Ship it today"));
		// "today" selected, then Ctrl+B.
		edits.changed(at("Ship it today", 8, 13), at("Ship it **today**", 10, 15));
		expect(edits.undo()).toEqual(at("Ship it today", 8, 13));
		expect(edits.redo()).toEqual(at("Ship it **today**", 10, 15));
		expect(edits.redo()).toBeNull();
	});

	test("goes back through typing, which joins the typing just before it", () => {
		const edits = new EditHistory(at("hi"));
		edits.typed(at("hi t"), 1000);
		edits.typed(at("hi th"), 1000 + TYPING_JOINS_MS - 1);
		edits.typed(at("hi the"), 2000 + TYPING_JOINS_MS);
		expect(edits.undo()).toEqual(at("hi th"));
		expect(edits.undo()).toEqual(at("hi"));
		expect(edits.undo()).toBeNull();
	});

	test("keeps a formatting key a step of its own, apart from the typing before and after it", () => {
		const edits = new EditHistory(at(""));
		edits.typed(at("a b"), 1000);
		edits.changed(at("a b", 2, 3), at("a **b**", 4, 5));
		// Typing right after the key doesn't join it.
		edits.typed(at("a **b**!"), 1001);
		expect(edits.undo()).toEqual(at("a **b**", 4, 5));
		expect(edits.undo()).toEqual(at("a b", 2, 3));
		expect(edits.undo()).toEqual(at(""));
	});

	test("drops what was undone once something new is done", () => {
		const edits = new EditHistory(at("x"));
		edits.changed(at("x", 0, 1), at("**x**", 2, 3));
		expect(edits.undo()).toEqual(at("x", 0, 1));
		edits.typed(at("xy"), 5000);
		expect(edits.redo()).toBeNull();
		expect(edits.undo()).toEqual(at("x", 0, 1));
	});

	test("takes a key that changes no text as where the caret is, not as a step", () => {
		const edits = new EditHistory(at("abc"));
		edits.typed(at("abc", 1), 1000);
		edits.typed(at("abcd"), 5000);
		expect(edits.undo()).toEqual(at("abc", 1));
		expect(edits.undo()).toBeNull();
	});

	test("an undo or a redo makes the next typing a step of its own", () => {
		const edits = new EditHistory(at(""));
		edits.typed(at("a"), 1000);
		expect(edits.undo()).toEqual(at(""));
		expect(edits.redo()).toEqual(at("a"));
		edits.typed(at("ab"), 1001);
		expect(edits.undo()).toEqual(at("a"));
	});
});
