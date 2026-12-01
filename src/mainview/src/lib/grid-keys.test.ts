import { describe, expect, test } from "bun:test";
import { gridRowStep, gridStep } from "./grid-keys";

// 11 cells, 4 to a row:  0 1 2 3 / 4 5 6 7 / 8 9 10
describe("the arrows in a grid", () => {
	test("left and right move by one, across rows", () => {
		expect(gridStep(11, 1, 4, "ArrowRight")).toBe(2);
		expect(gridStep(11, 3, 4, "ArrowRight")).toBe(4);
		expect(gridStep(11, 4, 4, "ArrowLeft")).toBe(3);
	});

	test("up and down move by a row", () => {
		expect(gridStep(11, 1, 4, "ArrowDown")).toBe(5);
		expect(gridStep(11, 5, 4, "ArrowUp")).toBe(1);
	});

	test("down onto a short last row goes to its last cell", () => {
		expect(gridStep(11, 7, 4, "ArrowDown")).toBe(10);
	});

	test("an arrow that would leave the grid is left alone", () => {
		expect(gridStep(11, 0, 4, "ArrowLeft")).toBeNull();
		expect(gridStep(11, 10, 4, "ArrowRight")).toBeNull();
		expect(gridStep(11, 2, 4, "ArrowUp")).toBeNull();
		expect(gridStep(11, 9, 4, "ArrowDown")).toBeNull();
	});

	test("Home and End go to the first and the last cell", () => {
		expect(gridStep(11, 5, 4, "Home")).toBe(0);
		expect(gridStep(11, 5, 4, "End")).toBe(10);
		expect(gridStep(11, 0, 4, "Home")).toBeNull();
	});

	test("other keys, and a focus that isn't on a cell, are left alone", () => {
		expect(gridStep(11, 5, 4, "Enter")).toBeNull();
		expect(gridStep(11, -1, 4, "ArrowRight")).toBeNull();
		expect(gridStep(0, -1, 4, "ArrowRight")).toBeNull();
	});
});

// The emoji picker shows the current Space's emojis under Recently used: two grids of 8 to a row in one panel, the
// first one's last row short. Here 3 recents (cells 0 to 2), then a Space's 11 (cells 3 to 13), 36 px a cell, the
// second grid 60 px under the first.
describe("up and down through grids laid one under another", () => {
	const tops = [0, 0, 0, ...Array.from({ length: 11 }, (_, i) => 60 + Math.floor(i / 8) * 36)];
	const lefts = [0, 36, 72, ...Array.from({ length: 11 }, (_, i) => (i % 8) * 36)];
	const step = (at: number, key: string) => gridRowStep(tops, lefts, at, key);

	test("down goes to the cell right under, in the next grid as within one", () => {
		expect(step(1, "ArrowDown")).toBe(4);
		expect(step(3, "ArrowDown")).toBe(11);
		expect(step(4, "ArrowDown")).toBe(12);
	});

	test("up goes to the cell right over, and to a short row's last one when none is", () => {
		expect(step(11, "ArrowUp")).toBe(3);
		expect(step(4, "ArrowUp")).toBe(1);
		expect(step(9, "ArrowUp")).toBe(2);
	});

	test("down onto a short last row goes to its last cell", () => {
		expect(step(10, "ArrowDown")).toBe(13);
	});

	test("an arrow that would leave the cells, another key and a focus on no cell are left alone", () => {
		expect(step(0, "ArrowUp")).toBeNull();
		expect(step(12, "ArrowDown")).toBeNull();
		expect(step(4, "ArrowRight")).toBeNull();
		expect(step(-1, "ArrowDown")).toBeNull();
	});
});
