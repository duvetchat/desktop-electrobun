import { expect, test } from "bun:test";
import { render } from "svelte/server";
import type { Favourite, GatewaySpace } from "$lib/types";
import { tags } from "./server-render";

// The stores' module keeps the session token in a $state, which only Svelte's compiler knows: here it's the value itself.
// The picker reads them for a sticker's menu (#445).
Object.assign(globalThis, { $state: <T>(value: T) => value });
const { default: StickerPicker } = await import("./StickerPicker.svelte");
const { keepFavourites } = await import("$lib/favourites");
const sticker = (space_id: string, name: string) => ({
	id: `${space_id}-${name}`,
	name,
	space_id,
	attachment_id: `file-${name}`,
	created_at: "",
	updated_at: "",
});
const space = (id: string, name: string): GatewaySpace => ({
	id,
	name,
	description: null,
	banner: null,
	icon: null,
	owner_id: "",
	locale: null,
	member_roles: {},
	room_overwrites: [],
	rooms: [],
	members: [],
	roles: [],
	users: [],
	created_at: "",
	updated_at: "",
});
const groups = [
	{ space: space("s1", "Alpha"), items: [sticker("s1", "cat")] },
	{ space: space("s2", "Beta"), items: [sticker("s2", "dog")] },
];
const files = { light: "/l.svg?v=1", dark: "/d.svg?v=1" };
const ghost = {
	id: "ghost",
	name: "Duvet ghost",
	stickers: [
		{ id: "ghost/wave", name: "Ghost waving", tags: ["hi"], files: { svg: files, webp: files, still: files } },
	],
};
const props = { groups, defaults: [ghost], onSelect: () => {} };

// The default stickers first, a section for each pack, then the stickers of every Space the user is in: a section for
// each Space, named as its Space, in the order pickerGroups gives.
test("the default packs first, then a section for each Space, named as its Space, with its stickers", async () => {
	const html = render(StickerPicker, { props }).body;
	expect(html.indexOf("Duvet ghost")).toBeGreaterThan(-1);
	expect(html.indexOf("Duvet ghost")).toBeLessThan(html.indexOf("Alpha"));
	expect(html.indexOf("Alpha")).toBeLessThan(html.indexOf("Beta"));
	const stickers = (await tags(StickerPicker, props)).filter((t) => t.name === "button" && t.attributes.title);
	expect(stickers.map((t) => t.attributes.title)).toEqual(["Ghost waving", "cat", "dog"]);
});

test("with no stickers at all, says so", () => {
	expect(render(StickerPicker, { props: { groups: [], defaults: [], onSelect: () => {} } }).body).toContain(
		"No stickers available",
	);
});

// #749: the user's favourites before every section, in the order they added them. A Space's sticker is a favourite by its
// own ID and is sent by its image's.
test("the favourites first, in the order they were added, those the user can't send there to remove alone", async () => {
	const favourite = (kind: Favourite["kind"], target: string, second: number, name?: string): Favourite => ({
		...{ kind, target, created_at: `2026-12-24T10:00:0${second}Z`, emoji: null },
		sticker: name === undefined ? null : { ...sticker("s9", name), id: target },
	});
	const buttons = async () =>
		(await tags(StickerPicker, props))
			.filter((t) => t.name === "button" && t.attributes.title)
			.map(({ attributes: a }) => [a["aria-label"], a["data-sticker-pick"], a["data-sticker-id"], a["aria-disabled"]]);
	const sections = [
		["Ghost waving", "ghost/wave", undefined, undefined],
		["cat", "file-cat", "s1-cat", undefined],
		["dog", "file-dog", "s2-dog", undefined],
	];
	keepFavourites([]);
	expect(await buttons()).toEqual(sections);
	expect(render(StickerPicker, { props }).body).not.toContain("Favorites");

	keepFavourites([
		...[favourite(2, "s2-dog", 1, "dog"), favourite(2, "s9-owl", 2, "owl"), favourite(3, "ghost/wave", 3)],
		...[favourite(2, "s9-gone", 4), favourite(0, "👍", 5)],
	]);
	expect(await buttons()).toEqual([
		["dog", "file-dog", "s2-dog", undefined],
		["You can't use owl any more", undefined, "s9-owl", "true"],
		["Ghost waving", "ghost/wave", undefined, undefined],
		["Sticker deleted", undefined, "s9-gone", "true"],
		...sections,
	]);
	const html = render(StickerPicker, { props }).body;
	expect(html.indexOf("Favorites")).toBeGreaterThan(-1);
	expect(html.indexOf("Favorites")).toBeLessThan(html.indexOf("Duvet ghost"));

	// Favourites alone still show, with no pack nor Space's sticker to go with them.
	expect(render(StickerPicker, { props: { groups: [], defaults: [], onSelect: () => {} } }).body).toContain(
		"Favorites",
	);
});
