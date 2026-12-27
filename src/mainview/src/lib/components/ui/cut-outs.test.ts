import { describe, expect, test } from "bun:test";
import { cutOut, faceCut, presenceCut, screenCut, statusCut, type Hole } from "./cut-outs";
import { PRESENCE_SIZES, PRESENCE_SIZES_ALONE } from "./recipes";

// What a clip-path cutOut wrote leaves out, read back from it: its outline, then each hole, a rounded rectangle that
// starts where its top left corner ends.
function holes(path: string): Hole[] {
	expect(path).toMatch(/^path\(evenodd, "M-?\d+ -?\d+h[\d.]+v[\d.]+h-[\d.]+z.*"\)$/);
	return [...path.matchAll(/M(-?[\d.]+) (-?[\d.]+)h([\d.]+)a([\d.]+) [\d. -]+v([\d.]+)a/g)].map((m) => {
		const [x = NaN, y = NaN, across = NaN, radius = NaN, down = NaN] = m.slice(1).map(Number);
		return { x: x - radius, y, width: across + 2 * radius, height: down + 2 * radius, radius };
	});
}
const tenth = (length: number) => Math.round(length * 10) / 10;
// A hole to a tenth of a px: a path's numbers are rounded.
const near = ({ x, y, width, height, radius }: Hole): Hole => ({
	x: tenth(x),
	y: tenth(y),
	width: tenth(width),
	height: tenth(height),
	radius: tenth(radius),
});

const DOTS = [...Object.values(PRESENCE_SIZES), ...Object.values(PRESENCE_SIZES_ALONE)];

describe("cutOut", () => {
	// A pixel round the box stays, or a circle's edge between two pixels loses the outer one: it looks flattened there.
	test("keeps the box, its edge whole, and leaves each hole out", () => {
		expect(cutOut({ width: 20, height: 10 }, [{ x: 4, y: 2, width: 6, height: 6, radius: 3 }])).toBe(
			'path(evenodd, "M-1 -1h22v12h-22zM7 2h0a3 3 0 0 1 3 3v0a3 3 0 0 1 -3 3h0a3 3 0 0 1 -3 -3v0a3 3 0 0 1 3 -3z")',
		);
	});

	test("keeps what's drawn round the box too, when told to", () => {
		expect(cutOut({ width: 20, height: 10 }, [], 2)).toBe('path(evenodd, "M-2 -2h24v14h-24z")');
	});
});

// #843: the gap round a dot is the avatar's own hole, exactly under it, so what's behind the avatar shows in it.
describe("an avatar's presence", () => {
	test("has the dot's whole width cut out of the avatar, its gap included, where the dot is", () => {
		// The members list's dot, 14 px across, 2 px past its 35 px avatar's corner.
		expect(holes(presenceCut(35, { right: 2, bottom: 2 }))).toEqual([
			{ x: 23, y: 23, width: 14, height: 14, radius: 7 },
		]);
		// A profile's, 4 px in from its 100 px avatar's right edge and 7 past its bottom.
		expect(holes(presenceCut(100, { right: -4, bottom: 7 }))).toEqual([
			{ x: 62, y: 73, width: 34, height: 34, radius: 17 },
		]);
	});

	test("on the phone, has the phone's place cut out: as wide as the dot, half as tall again, its corners rounded", () => {
		expect(holes(presenceCut(35, { right: 2, bottom: 2 }, true)).map(near)).toEqual([
			{ x: 23, y: 16, width: 14, height: 21, radius: 4.2 },
		]);
	});
});

test("a stack's face has the next one's place cut out of it, and a gap round that", () => {
	// 18 px faces, each 6 px over the one before, 2 px apart.
	expect(holes(faceCut(18, 6, 2))).toEqual([{ x: 10, y: -2, width: 22, height: 22, radius: 11 }]);
	// The green ring of a person speaking is in the 2 px round their face.
	expect(faceCut(18, 6, 2)).toContain("M-2 -2h22v22h-22z");
});

// Shape tells the statuses apart, not colour alone (#773, #775).
describe("a status's own mark", () => {
	test("do not disturb's bar is across the dot's middle, 2 px thick, and inside its colour", () => {
		for (const { width, ring } of DOTS) {
			const [bar, ...rest] = holes(statusCut("dnd", { width, ring })!);
			expect(rest).toEqual([]);
			expect(bar!.height).toBe(2);
			expect(Math.abs(bar!.y + 1 - width / 2)).toBeLessThanOrEqual(0.5);
			// On whole pixels, so it's sharp, and centred across.
			expect(Number.isInteger(bar!.x) && Number.isInteger(bar!.y) && Number.isInteger(bar!.width)).toBe(true);
			expect(bar!.x).toBeGreaterThan(ring);
			expect(Math.abs(bar!.x + bar!.width / 2 - width / 2)).toBeLessThanOrEqual(0.5);
			const colour = width - 2 * ring;
			expect(bar!.width / colour).toBeGreaterThan(0.4);
			expect(bar!.width / colour).toBeLessThan(0.7);
		}
	});

	test("away's moon is what a circle as wide as the colour leaves, from 44% of its width", () => {
		for (const { width, ring } of DOTS) {
			const colour = width - 2 * ring;
			expect(holes(statusCut("idle", { width, ring })!).map(near)).toEqual([
				near({ x: ring + colour * 0.44, y: ring, width: colour, height: colour, radius: colour / 2 }),
			]);
		}
	});

	test("online and offline have none", () => {
		expect(statusCut("online", PRESENCE_SIZES[35])).toBeUndefined();
		expect(statusCut("offline", PRESENCE_SIZES[35])).toBeUndefined();
	});

	test("the phone's screen has a deeper edge below it than above, and keeps do not disturb's bar across it", () => {
		for (const { width, ring } of DOTS) {
			const [body, tall] = [width - 2 * ring, width * 1.5 - 2 * ring];
			const [screen, ...rest] = holes(screenCut("online", { width, ring }));
			expect(rest).toEqual([]);
			expect(screen!.x).toBeGreaterThan(0);
			expect(screen!.x + screen!.width).toBeLessThan(body);
			expect(screen!.y).toBeGreaterThan(0);
			expect(tall - (screen!.y + screen!.height)).toBeGreaterThan(screen!.y);

			const [same, bar] = holes(screenCut("dnd", { width, ring }));
			expect(same).toEqual(screen!);
			// Two holes, one over the other, leave what is in both (evenodd): the bar is the body's own colour.
			expect(bar!.height).toBe(2);
			expect(bar!.y).toBeGreaterThan(screen!.y);
			expect(bar!.y + bar!.height).toBeLessThan(screen!.y + screen!.height);
			expect(bar!.x).toBeGreaterThanOrEqual(screen!.x);
			expect(bar!.x + bar!.width).toBeLessThanOrEqual(screen!.x + screen!.width);
		}
	});
});
