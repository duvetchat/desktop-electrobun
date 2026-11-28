import qrcodeGenerator from "qrcode-generator";

// A person's Duvet code: the QR a friend scans with Duvet on their phone to find them. It holds the person's user ID
// and nothing else. Mobile draws the same code the same way (lib/duvet_code.dart), and reads it back.
//
// The ID goes in upper case: QR's alphanumeric mode takes digits, A to Z and the hyphen, which makes the code version 4
// at error correction H (33 modules a side) where the ID's lower case would take version 5. H leaves room for the
// avatar drawn over the centre.
//
// How it's drawn: the dark modules of each row join into runs, and a run's corner is round where nothing is drawn
// above or below it, so the modules flow into one another; a light module held in a corner by three dark ones gets a
// fillet. The finder patterns are drawn as rounded eyes, and the centre is cleared in a circle for the avatar. Every
// length is in modules, with the standard's quiet zone of four modules around the code.

/** The code's version, and its side in modules. */
export const VERSION = 4;
export const MODULES = 17 + 4 * VERSION;

/** The quiet zone round the code, and the side of what's drawn, both in modules. */
export const QUIET = 4;
export const SIDE = MODULES + 2 * QUIET;

/** A module is left out when its centre is nearer than this to the code's centre: the avatar's clearing. */
export const CLEARING = 5;

/** The avatar's radius, which leaves a module of space round it in the clearing. */
export const AVATAR = 3.9;

/** The radius of the white tile's corners. */
export const TILE_RADIUS = 3.5;

/** The radius of a run's round corners, and of the fillets in its inner corners. */
const ROUND = 0.5;
const FILLET = 0.5;

/** The finder patterns' side, and the radii of their eyes: the ring's outside and inside, and the pupil. */
const FINDER = 7;
const RING_OUT = 2.4;
const RING_IN = 1.6;
const PUPIL = 1.1;

/** The text of the user [id]'s code: the ID in upper case. */
export function codeText(id: string): string {
	return id.toUpperCase();
}

/** A row's run of dark modules: its row, its first and last column, and which of its corners are round. */
export interface Run {
	row: number;
	from: number;
	to: number;
	round: { topLeft: boolean; topRight: boolean; bottomRight: boolean; bottomLeft: boolean };
}

/** A fillet: the light module it sits in, and the corner of it, where three dark modules meet. */
export interface Fillet {
	row: number;
	col: number;
	corner: "topLeft" | "topRight" | "bottomRight" | "bottomLeft";
}

/** What a code is drawn from: its modules, the runs and fillets of its data, and whether a module is drawn as data. */
export interface Layout {
	isDark: (row: number, col: number) => boolean;
	drawn: (row: number, col: number) => boolean;
	runs: Run[];
	fillets: Fillet[];
}

/** Whether a module is in one of the three finder patterns, which are drawn as eyes. */
export function inFinder(row: number, col: number): boolean {
	const far = MODULES - FINDER;
	return (row < FINDER && col < FINDER) || (row < FINDER && col >= far) || (row >= far && col < FINDER);
}

/** Whether a module is in the avatar's clearing. */
export function inClearing(row: number, col: number): boolean {
	const centre = MODULES / 2;
	return Math.hypot(col + 0.5 - centre, row + 0.5 - centre) < CLEARING;
}

/** The layout of the user [id]'s code. */
export function layout(id: string): Layout {
	const code = qrcodeGenerator(VERSION, "H");
	code.addData(codeText(id), "Alphanumeric");
	code.make();
	const inside = (row: number, col: number) => row >= 0 && col >= 0 && row < MODULES && col < MODULES;
	const isDark = (row: number, col: number) => inside(row, col) && code.isDark(row, col);
	const drawn = (row: number, col: number) => isDark(row, col) && !inFinder(row, col) && !inClearing(row, col);

	const runs: Run[] = [];
	for (let row = 0; row < MODULES; row++) {
		for (let col = 0; col < MODULES; col++) {
			if (!drawn(row, col)) continue;
			const from = col;
			while (drawn(row, col + 1)) col++;
			runs.push({
				row,
				from,
				to: col,
				round: {
					topLeft: !drawn(row - 1, from),
					topRight: !drawn(row - 1, col),
					bottomRight: !drawn(row + 1, col),
					bottomLeft: !drawn(row + 1, from),
				},
			});
		}
	}

	// A fillet goes in a light module of the data, never in the clearing or an eye's, where nothing else is drawn.
	const fillets: Fillet[] = [];
	for (let row = 0; row < MODULES; row++) {
		for (let col = 0; col < MODULES; col++) {
			if (isDark(row, col) || inFinder(row, col) || inClearing(row, col)) continue;
			const corners = [
				["topLeft", -1, -1],
				["topRight", -1, 1],
				["bottomRight", 1, 1],
				["bottomLeft", 1, -1],
			] as const;
			for (const [corner, dRow, dCol] of corners) {
				if (drawn(row + dRow, col) && drawn(row, col + dCol) && drawn(row + dRow, col + dCol)) {
					fillets.push({ row, col, corner });
				}
			}
		}
	}
	return { isDark, drawn, runs, fillets };
}

/** What's drawn of a code: its modules and eyes as one path, and the circle the avatar fills, all in modules. */
export interface Shape {
	path: string;
	avatar: { cx: number; cy: number; r: number };
}

const n = (value: number) => String(Math.round(value * 1000) / 1000);

/** A rectangle with its corners rounded by the radii given, clockwise; anticlockwise to cut a hole. */
function rect(
	x: number,
	y: number,
	w: number,
	h: number,
	[tl, tr, br, bl]: [number, number, number, number],
	clockwise = true,
): string {
	const arc = (r: number, toX: number, toY: number) =>
		r ? `A${n(r)} ${n(r)} 0 0 ${clockwise ? 1 : 0} ${n(toX)} ${n(toY)}` : "";
	if (!clockwise) {
		return (
			`M${n(x + tl)} ${n(y)}${arc(tl, x, y + tl)}V${n(y + h - bl)}${arc(bl, x + bl, y + h)}` +
			`H${n(x + w - br)}${arc(br, x + w, y + h - br)}V${n(y + tr)}${arc(tr, x + w - tr, y)}Z`
		);
	}
	return (
		`M${n(x + tl)} ${n(y)}H${n(x + w - tr)}${arc(tr, x + w, y + tr)}V${n(y + h - br)}${arc(br, x + w - br, y + h)}` +
		`H${n(x + bl)}${arc(bl, x, y + h - bl)}V${n(y + tl)}${arc(tl, x + tl, y)}Z`
	);
}

/** The fillet in a corner of the module at ([x], [y]): the corner's square, less a quarter circle. */
function fillet(x: number, y: number, corner: Fillet["corner"]): string {
	const f = FILLET;
	const a = (toX: number, toY: number) => `A${n(f)} ${n(f)} 0 0 0 ${n(toX)} ${n(toY)}Z`;
	switch (corner) {
		case "topLeft":
			return `M${n(x)} ${n(y)}H${n(x + f)}${a(x, y + f)}`;
		case "topRight":
			return `M${n(x + 1)} ${n(y)}V${n(y + f)}${a(x + 1 - f, y)}`;
		case "bottomRight":
			return `M${n(x + 1)} ${n(y + 1)}H${n(x + 1 - f)}${a(x + 1, y + 1 - f)}`;
		case "bottomLeft":
			return `M${n(x)} ${n(y + 1)}V${n(y + 1 - f)}${a(x + f, y + 1)}`;
	}
}

/** The shape of the user [id]'s code, in a square of [SIDE] modules. */
export function shape(id: string): Shape {
	const { runs, fillets } = layout(id);
	let path = "";
	for (const { row, from, to, round } of runs) {
		const r = (on: boolean) => (on ? ROUND : 0);
		path += rect(from + QUIET, row + QUIET, to - from + 1, 1, [
			r(round.topLeft),
			r(round.topRight),
			r(round.bottomRight),
			r(round.bottomLeft),
		]);
	}
	for (const { row, col, corner } of fillets) path += fillet(col + QUIET, row + QUIET, corner);
	for (const [row, col] of [
		[0, 0],
		[0, MODULES - FINDER],
		[MODULES - FINDER, 0],
	] as const) {
		const [x, y] = [col + QUIET, row + QUIET];
		path += rect(x, y, FINDER, FINDER, [RING_OUT, RING_OUT, RING_OUT, RING_OUT]);
		path += rect(x + 1, y + 1, FINDER - 2, FINDER - 2, [RING_IN, RING_IN, RING_IN, RING_IN], false);
		path += rect(x + 2, y + 2, FINDER - 4, FINDER - 4, [PUPIL, PUPIL, PUPIL, PUPIL]);
	}
	return { path, avatar: { cx: SIDE / 2, cy: SIDE / 2, r: AVATAR } };
}

/** The gradient the code is filled with, from its top left to its bottom right: Duvet's violet, cobalt and azure. */
export const GRADIENT = [
	{ at: 0, color: "#6a58d6" },
	{ at: 0.55, color: "#2f4cff" },
	{ at: 1, color: "#0b6fe8" },
] as const;
