import { expect, mock, test } from "bun:test";
import { join } from "node:path";
import { AVATAR, EYE_INK, INK, SIDE, TILE_RADIUS, shape } from "$lib/duvet-code";
import { tags } from "../server-render";

// UserAvatar draws with facehash-sv, whose package names its entry for the "svelte" condition alone, which Bun doesn't read.
const facehash = await import(join(import.meta.dir, "../../../../node_modules/facehash-sv/dist/index.js"));
void mock.module("facehash-sv", () => facehash);

// A person's Duvet code, as Add a friend shows the user's own ($lib/duvet-code draws it).
const { default: DuvetCode } = await import("./DuvetCode.svelte");

const ID = "01a1568a-f979-7cfb-b09c-1087b3443a99";

test("draws the ID's code as ink dots and violet eyes on a white tile, as an image a screen reader names", async () => {
	const drawn = await tags(DuvetCode, { id: ID, name: "yuzucchii", label: "Your Duvet code", size: 164 });
	const tile = drawn.find((tag) => tag.attributes.role === "img");
	expect(tile?.attributes["aria-label"]).toBe("Your Duvet code");
	// White in either theme: a scanner reads dark on light.
	expect(tile?.attributes.class).toContain("bg-fixed-white");
	expect(tile?.attributes.style).toContain("width: 164px; height: 164px");
	// Its corners as mobile's: an eye's, 1.32 of its 39 modules.
	expect(tile?.attributes.style).toContain(`border-radius: ${(TILE_RADIUS * 164) / SIDE}px`);

	const svg = drawn.find((tag) => tag.name === "svg");
	expect(svg?.attributes).toMatchObject({ viewbox: `0 0 ${SIDE} ${SIDE}`, "aria-hidden": "true" });
	const { dots, eyes } = shape(ID);
	// Two flat colours, the dots under the eyes: no gradient.
	expect(drawn.filter((tag) => tag.name === "path").map((tag) => [tag.attributes.d, tag.attributes.fill])).toEqual([
		[dots, INK],
		[eyes, EYE_INK],
	]);
	expect(drawn.some((tag) => tag.name === "lineargradient")).toBe(false);
});

// Five pixels to a module: a whole number, so every dot is drawn alike and the code keeps its pixel look.
test("is drawn at a whole number of pixels to a module when it isn't given a size", async () => {
	const drawn = await tags(DuvetCode, { id: ID, name: "yuzucchii", label: "Your Duvet code" });
	const tile = drawn.find((tag) => tag.attributes.role === "img");
	expect(tile?.attributes.style).toContain(`width: ${5 * SIDE}px; height: ${5 * SIDE}px`);
});

test("puts the person's avatar in the code's clearing, at its size", async () => {
	const drawn = await tags(DuvetCode, { id: ID, name: "yuzucchii", label: "Your Duvet code", size: 164 });
	const face = (2 * AVATAR * 164) / SIDE;
	const at = drawn.findIndex((tag) => tag.attributes.style?.includes("border-radius: 50%"));
	expect(drawn[at]?.attributes.style).toContain(`width: ${face}px; height: ${face}px`);
	// Centred by the box round it, which covers the tile: the avatar's own inline position: relative would win over a
	// class of its, and drew it under the tile.
	expect(drawn[at - 1]?.attributes.class).toBe("pointer-events-none absolute inset-0 grid place-items-center");
});
