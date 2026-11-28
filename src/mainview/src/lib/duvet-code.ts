import qrcodeGenerator from "qrcode-generator";

// A person's Duvet code: the QR a friend scans with Duvet on their phone to find them. It holds the person's user ID
// and nothing else. Mobile draws the same code the same way (lib/duvet_code.dart), and reads it back.
//
// The ID goes in upper case: QR's alphanumeric mode takes digits, A to Z and the hyphen, which makes the code version 4
// at error correction H (33 modules a side) where the ID's lower case would take version 5. H leaves room for the
// avatar drawn over the centre.
//
// How it's drawn: each dark module is a square dot a little smaller than its module, so the code reads as pixels. The
// finder patterns are eyes, squares with soft corners, in Duvet's violet where the dots are ink. The centre nine
// modules by nine are cleared for the avatar, the one circle in it. Every length is in modules, with a quiet zone of
// three round the code.

/** The code's version, and its side in modules. */
export const VERSION = 4;
export const MODULES = 17 + 4 * VERSION;

/** The quiet zone round the code, and the side of what's drawn, both in modules. */
export const QUIET = 3;
export const SIDE = MODULES + 2 * QUIET;

/** A dot's side: its module, less the gap that sets it apart from the next. */
export const DOT = 0.84;

/** The side of the square cleared at the code's centre for the avatar. */
export const CLEARING = 9;

/** The avatar's radius, which leaves most of a module between it and the dots round the clearing. */
export const AVATAR = 3.63;

/** The radius of the white tile's corners: an eye's. */
export const TILE_RADIUS = 1.32;

/** The finder patterns' side, and the radii of their eyes: the ring's outside, then its inside and the pupil. */
const FINDER = 7;
const EYE = 1.32;
const EYE_INSIDE = 0.66;

/** The dots' ink, near black, and the eyes' violet: a cool one, dark enough on the white tile for a scanner. */
export const INK = "#15172b";
export const EYE_INK = "#5048b0";

/** The text of the user [id]'s code: the ID in upper case. */
export function codeText(id: string): string {
	return id.toUpperCase();
}

/** What a code is drawn from: its modules, and whether a module is drawn as a dot. */
export interface Layout {
	isDark: (row: number, col: number) => boolean;
	drawn: (row: number, col: number) => boolean;
}

/** Whether a module is in one of the three finder patterns, which are drawn as eyes. */
export function inFinder(row: number, col: number): boolean {
	const far = MODULES - FINDER;
	return (row < FINDER && col < FINDER) || (row < FINDER && col >= far) || (row >= far && col < FINDER);
}

/** Whether a module is in the avatar's clearing. */
export function inClearing(row: number, col: number): boolean {
	const centre = (MODULES - 1) / 2;
	const reach = (CLEARING - 1) / 2;
	return Math.abs(row - centre) <= reach && Math.abs(col - centre) <= reach;
}

/** The layout of the user [id]'s code. */
export function layout(id: string): Layout {
	const code = qrcodeGenerator(VERSION, "H");
	code.addData(codeText(id), "Alphanumeric");
	code.make();
	const inside = (row: number, col: number) => row >= 0 && col >= 0 && row < MODULES && col < MODULES;
	const isDark = (row: number, col: number) => inside(row, col) && code.isDark(row, col);
	const drawn = (row: number, col: number) => isDark(row, col) && !inFinder(row, col) && !inClearing(row, col);
	return { isDark, drawn };
}

/** What's drawn of a code: its dots as one path, its eyes as another, and the circle the avatar fills, in modules. */
export interface Shape {
	dots: string;
	eyes: string;
	avatar: { cx: number; cy: number; r: number };
}

const n = (value: number) => String(Math.round(value * 1000) / 1000);

/** A square with corners of the radius given, clockwise; anticlockwise to cut a hole. */
function square(x: number, y: number, side: number, r: number, clockwise = true): string {
	const arc = (toX: number, toY: number) => `A${n(r)} ${n(r)} 0 0 ${clockwise ? 1 : 0} ${n(toX)} ${n(toY)}`;
	const [right, bottom] = [x + side, y + side];
	if (!clockwise) {
		return (
			`M${n(x + r)} ${n(y)}${arc(x, y + r)}V${n(bottom - r)}${arc(x + r, bottom)}` +
			`H${n(right - r)}${arc(right, bottom - r)}V${n(y + r)}${arc(right - r, y)}Z`
		);
	}
	return (
		`M${n(x + r)} ${n(y)}H${n(right - r)}${arc(right, y + r)}V${n(bottom - r)}${arc(right - r, bottom)}` +
		`H${n(x + r)}${arc(x, bottom - r)}V${n(y + r)}${arc(x + r, y)}Z`
	);
}

/** The shape of the user [id]'s code, in a square of [SIDE] modules. */
export function shape(id: string): Shape {
	const { drawn } = layout(id);
	const inset = QUIET + (1 - DOT) / 2;
	let dots = "";
	for (let row = 0; row < MODULES; row++) {
		for (let col = 0; col < MODULES; col++) {
			if (drawn(row, col)) dots += `M${n(col + inset)} ${n(row + inset)}h${DOT}v${DOT}h-${DOT}z`;
		}
	}
	let eyes = "";
	for (const [row, col] of [
		[0, 0],
		[0, MODULES - FINDER],
		[MODULES - FINDER, 0],
	] as const) {
		const [x, y] = [col + QUIET, row + QUIET];
		eyes += square(x, y, FINDER, EYE);
		eyes += square(x + 1, y + 1, FINDER - 2, EYE_INSIDE, false);
		eyes += square(x + 2, y + 2, FINDER - 4, EYE_INSIDE);
	}
	return { dots, eyes, avatar: { cx: SIDE / 2, cy: SIDE / 2, r: AVATAR } };
}
