import { expect, mock, test } from "bun:test";
import { join } from "node:path";
import { AVATAR, GRADIENT, SIDE, shape } from "$lib/duvet-code";
import { tags } from "../server-render";

// UserAvatar draws with facehash-sv, whose package names its entry for the "svelte" condition alone, which Bun doesn't read.
const facehash = await import(join(import.meta.dir, "../../../../node_modules/facehash-sv/dist/index.js"));
void mock.module("facehash-sv", () => facehash);

// A person's Duvet code, as Add a friend shows the user's own ($lib/duvet-code draws it).
const { default: DuvetCode } = await import("./DuvetCode.svelte");

const ID = "01a1568a-f979-7cfb-b09c-1087b3443a99";

test("draws the ID's code in Duvet's gradient on a white tile, as an image a screen reader names", async () => {
	const drawn = await tags(DuvetCode, { id: ID, name: "yuzucchii", label: "Your Duvet code", size: 164 });
	const tile = drawn.find((tag) => tag.attributes.role === "img");
	expect(tile?.attributes["aria-label"]).toBe("Your Duvet code");
	// White in either theme: a scanner reads dark on light.
	expect(tile?.attributes.class).toContain("bg-fixed-white");
	expect(tile?.attributes.style).toContain("width: 164px; height: 164px");
	// Its corners as mobile's and the site's: 3.5 of its 41 modules.
	expect(tile?.attributes.style).toContain(`border-radius: ${(3.5 * 164) / 41}px`);

	const svg = drawn.find((tag) => tag.name === "svg");
	expect(svg?.attributes).toMatchObject({ viewbox: `0 0 ${SIDE} ${SIDE}`, "aria-hidden": "true" });
	const gradient = drawn.find((tag) => tag.name === "lineargradient");
	expect(gradient?.attributes).toMatchObject({ x1: "0", y1: "0", x2: "1", y2: "1" });
	expect(drawn.filter((tag) => tag.name === "stop").map((tag) => tag.attributes["stop-color"])).toEqual(
		GRADIENT.map((stop) => stop.color),
	);
	const path = drawn.find((tag) => tag.name === "path");
	expect(path?.attributes.d).toBe(shape(ID).path);
	expect(path?.attributes.fill).toBe(`url(#${gradient?.attributes.id})`);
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

// Svelte's $props.id() is unique among the components of a page, so two codes on one page don't share a gradient.
test("names its gradient by the component's own ID", async () => {
	const source = await Bun.file(join(import.meta.dir, "DuvetCode.svelte")).text();
	expect(source).toContain("const uid = $props.id();");
	expect(source).toContain('<linearGradient id="{uid}-fill"');
	expect(source).toContain('fill="url(#{uid}-fill)"');
});
