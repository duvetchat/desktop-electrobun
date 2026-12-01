import { expect, test } from "bun:test";
import { render } from "svelte/server";
import type { GatewaySpace } from "$lib/types";
import { tags } from "./server-render";

// The stores' module keeps the session token in a $state, which only Svelte's compiler knows: here it's the value itself.
// The picker reads them for a sticker's menu (#445).
Object.assign(globalThis, { $state: <T>(value: T) => value });
const { default: StickerPicker } = await import("./StickerPicker.svelte");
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
