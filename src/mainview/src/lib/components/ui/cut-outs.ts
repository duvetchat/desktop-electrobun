import type { MemberOnSidebar } from "$lib/types";
import { PRESENCE_SIZES, type PresenceAvatar } from "./recipes";

// What sits on a round picture (a status dot, a typing bubble, the next face of a stack) stands apart from it by a gap
// that is really cut out of the picture, and so are a status's own marks out of its dot: a style's clip-path (#843).
// They were painted in the colour behind the picture before, and that is only one of the colours a picture shows over:
// its row hovered, picked or pressed, a banner behind it and the sidebar's glass are others.

/** A rounded rectangle, or a circle, in px from the top left corner of the box it's cut out of. */
export interface Hole {
	x: number;
	y: number;
	width: number;
	height: number;
	radius: number;
}

const px = (length: number) => Math.round(length * 100) / 100;
const rounded = ({ x, y, width, height, radius: r }: Hole) => {
	const [across, down] = [px(width - 2 * r), px(height - 2 * r)];
	const corner = (dx: number, dy: number) => `a${px(r)} ${px(r)} 0 0 1 ${px(dx)} ${px(dy)}`;
	return (
		`M${px(x + r)} ${px(y)}h${across}${corner(r, r)}v${down}${corner(-r, r)}` +
		`h${-across}${corner(-r, -r)}v${-down}${corner(r, -r)}z`
	);
};

/** The clip-path that cuts `holes` out of a box, and leaves what is in two of them. `bleed` px round the box stay: one,
 * as an edge between two of the screen's pixels is drawn in part outside it, or as many as a ring round it takes. */
export function cutOut(box: { width: number; height: number }, holes: Hole[], bleed = 1): string {
	const [width, height] = [px(box.width + 2 * bleed), px(box.height + 2 * bleed)];
	const outline = `M${-bleed} ${-bleed}h${width}v${height}h${-width}z`;
	return `path(evenodd, "${outline}${holes.map(rounded).join("")}")`;
}

const square = (size: number) => ({ width: size, height: size });

/** The place of an avatar's presence dot (PRESENCE_DOTS), its gap included, cut out of the avatar: `past` px past its
 * right and bottom edges, where the dot's classes put it. A phone's is half as tall again as it is wide (StatusDot). */
export function presenceCut(
	avatar: PresenceAvatar,
	past: { right: number; bottom: number },
	mobileOnly = false,
	bleed?: number,
): string {
	const { width } = PRESENCE_SIZES[avatar];
	const height = mobileOnly ? width * 1.5 : width;
	const radius = mobileOnly ? width * 0.3 : width / 2;
	const [x, y] = [avatar + past.right - width, avatar + past.bottom - height];
	return cutOut(square(avatar), [{ x, y, width, height, radius }], bleed);
}

/** The place of the next face of a stack, `overlap` px over this one, and a gap round it, cut out of this one: `size`
 * px across, with a ring as wide as the gap when it speaks. */
export function faceCut(size: number, overlap: number, gap: number): string {
	const across = size + 2 * gap;
	return cutOut(square(size), [{ ...square(across), x: size - overlap - gap, y: -gap, radius: across / 2 }], gap);
}

/** A dot's width, its ring included, and that ring's, in px. */
export interface DotSize {
	width: number;
	ring: number;
}

// A hole between two edges, each on a whole pixel, so a mark 2 px thick is sharp.
const between = (left: number, top: number, right: number, bottom: number, radius: number): Hole => {
	const [x, y] = [Math.round(left), Math.round(top)];
	return { x, y, width: Math.round(right) - x, height: Math.round(bottom) - y, radius };
};

/** A status's own mark, cut out of its dot: do not disturb's bar across its middle, about half as wide as its colour,
 * and for away all but a moon, a circle as wide as the colour from 44% of its width, as the status pill's frame draws
 * it (#775). */
export function statusCut(status: MemberOnSidebar["status"], { width, ring }: DotSize): string | undefined {
	const colour = width - 2 * ring;
	if (status === "dnd") {
		const top = Math.round(width / 2 - 1);
		const [left, right] = [ring + colour * 0.24, ring + colour * 0.76];
		return cutOut(square(width), [between(left, top, right, top + 2, 1)]);
	}
	if (status === "idle")
		return cutOut(square(width), [{ ...square(colour), x: ring + colour * 0.44, y: ring, radius: colour / 2 }]);
	return undefined;
}

/** The phone's screen, cut out of its body (inside the ring), with a deeper edge below it than above; do not disturb's
 * bar stays across it. */
export function screenCut(status: MemberOnSidebar["status"], { width, ring }: DotSize): string {
	const body = { width: width - 2 * ring, height: width * 1.5 - 2 * ring };
	const edge = body.width * 0.18;
	const screen = between(edge, body.width * 0.2, body.width - edge, body.height - body.width * 0.45, 1);
	const top = screen.y + Math.round(screen.height / 2 - 1);
	const side = screen.width * 0.1875;
	const bar = between(screen.x + side, top, screen.x + screen.width - side, top + 2, 0);
	return cutOut(body, status === "dnd" ? [screen, bar] : [screen]);
}
