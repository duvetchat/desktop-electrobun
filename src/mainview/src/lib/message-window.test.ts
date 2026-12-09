import { describe, expect, test } from "bun:test";
import { keyHeading, WINDOW_MARGIN, windowEnds, windowRows } from "$lib/message-window";

// #865: a chat's list mounted every message it loaded, however far its reader went from them.
describe("the rows a list keeps as its reader rests", () => {
	test("those in view, 25 more above while the reader goes up, and the one below them", () => {
		expect(WINDOW_MARGIN).toBe(25);
		// 300 rows, 13 in view from row 100: rows 75 to 113 stay. Row 113 keeps the loading row out of view.
		expect(windowRows(300, 100, 112, "up", false)).toEqual({ from: 75, to: 113 });
		// Fewer than 25 above: from the first.
		expect(windowRows(300, 10, 22, "up", false)).toEqual({ from: 0, to: 23 });
	});

	test("those in view, 25 more below while the reader goes down, and the one above them", () => {
		expect(windowRows(300, 100, 112, "down", false)).toEqual({ from: 99, to: 137 });
		expect(windowRows(300, 280, 292, "down", false)).toEqual({ from: 279, to: 299 });
	});

	test("at its bottom, all of its bottom, and 25 above whatever way the reader came", () => {
		expect(windowRows(100, 80, 99, "down", true)).toEqual({ from: 55, to: 99 });
		// A row hidden under the message box still counts as the bottom's.
		expect(windowRows(100, 80, 97, "up", true)).toEqual({ from: 55, to: 99 });
	});

	test("nothing goes from a list that is all window", () => {
		expect(windowRows(40, 15, 39, "up", true)).toBeNull();
		expect(windowRows(30, 0, 12, "down", false)).toBeNull();
		// Nothing in view: no window.
		expect(windowRows(0, -1, -1, "up", false)).toBeNull();
		expect(windowRows(10, -1, -1, "up", false)).toBeNull();
	});

	test("as a page lands, all those ahead stay and the one behind them (#871)", () => {
		// Going up: everything above stays, the page just loaded among it.
		expect(windowRows(300, 100, 112, "up", false, undefined, Infinity)).toEqual({ from: 0, to: 113 });
		// Going down: everything below.
		expect(windowRows(300, 100, 112, "down", false, undefined, Infinity)).toEqual({ from: 99, to: 299 });
		// At its bottom nothing goes, as nothing is behind the reader.
		expect(windowRows(100, 80, 99, "down", true, undefined, Infinity)).toBeNull();
		// Nor from a list whose only rows behind are the one that stays.
		expect(windowRows(300, 100, 298, "up", false, undefined, Infinity)).toBeNull();
		// A row that must stay behind the reader still keeps itself and those between.
		expect(windowRows(300, 100, 112, "up", false, (row) => row === 200, Infinity)).toEqual({ from: 0, to: 200 });
	});

	test("a row that must stay keeps itself and the rows between it and the window", () => {
		// A video playing 40 rows above the view while the reader goes down: rows 60 to 137 stay.
		expect(windowRows(300, 100, 112, "down", false, (row) => row === 60)).toEqual({ from: 60, to: 137 });
		// The focus in row 200, below the view, while the reader goes up.
		expect(windowRows(300, 100, 112, "up", false, (row) => row === 200)).toEqual({ from: 75, to: 200 });
		// The farthest of them on each side.
		expect(windowRows(300, 100, 112, "down", false, (row) => row === 10 || row === 60)).toEqual({ from: 10, to: 137 });
	});
});

describe("the window's ends as messages of the chat's list", () => {
	const ids = Array.from({ length: 10 }, (_, i) => `m${i}`);
	const listed = (id: string) => id !== "m3" && id !== "m6";

	test("the oldest and newest kept, null on a side where nothing goes", () => {
		expect(windowEnds(ids, { from: 2, to: 7 }, () => true)).toEqual({ from: "m2", to: "m7" });
		expect(windowEnds(ids, { from: 0, to: 7 }, () => true)).toEqual({ from: null, to: "m7" });
		expect(windowEnds(ids, { from: 2, to: 9 }, () => true)).toEqual({ from: "m2", to: null });
	});

	test("never one being sent or a bot's ephemeral message, which no page brings back", () => {
		expect(windowEnds(ids, { from: 3, to: 6 }, listed)).toEqual({ from: "m4", to: "m5" });
	});

	test("null when the window holds no message of the list's own to end at", () => {
		expect(windowEnds(ids, { from: 3, to: 3 }, listed)).toBeNull();
	});
});

test("the keys that scroll the list say which way the reader goes", () => {
	for (const key of ["PageUp", "ArrowUp", "Home"]) expect(keyHeading(key, false)).toBe("up");
	for (const key of ["PageDown", "ArrowDown", "End"]) expect(keyHeading(key, false)).toBe("down");
	expect(keyHeading(" ", false)).toBe("down");
	expect(keyHeading(" ", true)).toBe("up");
	expect(keyHeading("a", false)).toBeNull();
	expect(keyHeading("Enter", false)).toBeNull();
});
