import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadEmojiData } from "$lib/emoji";
import { emojiUsed } from "$lib/recent-emoji";
import type { Favourite, GatewaySpace } from "$lib/types";
import { tags, type Tag } from "./server-render";

// The stores' module keeps the session token in a $state, which only Svelte's compiler knows: here it's the value itself.
// The picker reads them for an emoji's menu (#753).
Object.assign(globalThis, { $state: <T>(value: T) => value });
const { default: EmojiPicker } = await import("./EmojiPicker.svelte");
const { keepFavourites } = await import("$lib/favourites");

const props = { onSelect: () => {} };
const source = () => readFileSync(join(import.meta.dir, "EmojiPicker.svelte"), "utf8");
const emoji = (space_id: string, name: string) => ({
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
	{ space: space("s1", "Alpha"), items: [emoji("s1", "wave")] },
	{ space: space("s2", "Beta"), items: [emoji("s2", "party")] },
];

// #339: since #318 the emoji dataset loads as a picker first opens. A picker drawn before it came, with no Space
// emojis, took its first category from the empty list of categories and threw (Cannot read properties of undefined),
// in the message box's picker and in every reaction picker.
test("a picker drawn before the emoji dataset is in draws its search and no category", async () => {
	const drawn = await tags(EmojiPicker, props);
	expect(drawn.some((t) => t.attributes["aria-label"] === "Search emoji")).toBe(true);
	expect(drawn.filter((t) => t.attributes.role === "tab")).toEqual([]);
});

test("once the dataset is in, a picker without Space emojis draws its first category", async () => {
	await loadEmojiData();
	const drawn = await tags(EmojiPicker, props);
	const tabs = drawn.filter((t) => t.attributes.role === "tab");
	expect(tabs[0]!.attributes["aria-label"]).toBe("Smileys & Emotion");
	expect(tabs[0]!.attributes["aria-selected"]).toBe("true");
	expect(drawn.some((t) => t.name === "button" && t.attributes.title === "grinning")).toBe(true);
});

// The custom emojis of every Space the user is in, wherever they write: a tab for each Space with emojis, first, named
// as its Space, then the dataset's categories; the first Space's emojis show.
test("a tab for each Space with emojis comes first, named as its Space, and the first one's emojis show", async () => {
	await loadEmojiData();
	const drawn = await tags(EmojiPicker, { ...props, groups });
	const tabs = drawn.filter((t) => t.attributes.role === "tab");
	expect(tabs.slice(0, 3).map((t) => t.attributes["aria-label"])).toEqual(["Alpha", "Beta", "Smileys & Emotion"]);
	expect(tabs[0]!.attributes["aria-selected"]).toBe("true");
	const shown = drawn.filter((t) => t.name === "button").map((t) => t.attributes.title);
	expect(shown).toContain(":wave:");
	expect(shown).not.toContain(":party:");
});

// Each Space with emojis adds a tab before the dataset's nine, so the row soon passes the picker's width and scrolls
// sideways, with its scrollbar hidden: a mouse, whose wheel only turns up and down, reaches the rest with that wheel.
test("the categories' row scrolls sideways under a mouse wheel", () => {
	const picker = source();
	const start = picker.lastIndexOf("<div", picker.indexOf('aria-label={t("media_emoji_categories")}'));
	const row = picker.slice(start, picker.indexOf("{#each", start));
	expect(row).toContain("onwheel={(e) => scrollSideways(e, e.currentTarget)}");
});

// #381: the emoji used lately (lib/recent-emoji.ts) lead the picker, as on the mobile app: Recently used is its first tab,
// shown as it opens, the best first. Every pick counts as a use, in the message box's picker as in a reaction's.
test("a pick counts as a use of its emoji, wherever the picker is", () => {
	expect(source()).toMatch(/function pick\(emoji: string\) \{\s*emojiUsed\(emoji\);\s*onSelect\(emoji\);\s*\}/);
});

// The uses below stay for the file's tests after them: the tests before draw a picker with nothing used yet.
const cellsOf = (drawn: Tag[]) =>
	drawn.filter((t) => t.name === "button" && t.attributes.role !== "tab").map((t) => t.attributes.title);

// A custom emoji goes only while one of the user's Spaces has it: one whose Space they left, or that was deleted, takes
// no place in Recently used.
test("a custom emoji no Space of the user's has makes no Recently used", async () => {
	await loadEmojiData();
	emojiUsed("<:01a15f8c-0000-7000-8000-00000000dead:>");
	const drawn = await tags(EmojiPicker, { ...props, groups });
	expect(drawn.filter((t) => t.attributes.role === "tab")[0]?.attributes["aria-label"]).toBe("Alpha");
	expect(cellsOf(drawn)).toEqual([":wave:"]);
});

test("Recently used is the first tab, shown as the picker opens, the best first", async () => {
	await loadEmojiData();
	const now = Date.now();
	emojiUsed("🔥", now - 2000);
	emojiUsed("🔥", now - 2000);
	emojiUsed(`<:${groups[0]!.items[0]!.id}:>`, now - 1000);
	emojiUsed("😂", now - 1000);
	const drawn = await tags(EmojiPicker, { ...props, groups });
	const tabs = drawn.filter((t) => t.attributes.role === "tab");
	expect(tabs.slice(0, 4).map((t) => t.attributes["aria-label"])).toEqual([
		"Recently used",
		"Alpha",
		"Beta",
		"Smileys & Emotion",
	]);
	expect(tabs.map((t) => t.attributes["aria-selected"] === "true")).toEqual(tabs.map((_, i) => i === 0));
	// A Unicode emoji by its dataset's name; two used once at one time by their code. The deleted one isn't there.
	expect(cellsOf(drawn)).toEqual(["fire", ":wave:", "joy"]);
});

test("a Space the user left takes its emojis out of Recently used", async () => {
	await loadEmojiData();
	const drawn = await tags(EmojiPicker, { ...props, groups: [groups[1]!] });
	expect(cellsOf(drawn)).toEqual(["fire", "joy"]);
});

// In a Space, its emojis show as the picker opens, under Recently used and under its name: no tab to find first, and
// nothing to search. Another Space's stay behind their tab.
test("the current Space's emojis show under Recently used as the picker opens", async () => {
	await loadEmojiData();
	const here = [groups[0]!, { ...groups[1]!, current: true }];
	const drawn = await tags(EmojiPicker, { ...props, groups: here });
	expect(drawn.filter((t) => t.attributes.role === "tab")[0]?.attributes["aria-label"]).toBe("Recently used");
	expect(cellsOf(drawn)).toEqual(["fire", ":wave:", "joy", ":party:"]);
});

test("in a conversation, or a Space with no emojis, only Recently used shows", async () => {
	await loadEmojiData();
	expect(cellsOf(await tags(EmojiPicker, { ...props, groups }))).toEqual(["fire", ":wave:", "joy"]);
});

// #749: the user's favourites lead the picker, before Recently used, which shows under them as it opens, so nothing it
// opened on before is lost. The tests below follow the uses above.
const favourite = (kind: Favourite["kind"], target: string, second: number, name?: string): Favourite => ({
	...{ kind, target, created_at: `2026-12-24T10:00:0${second}Z`, sticker: null },
	emoji: name === undefined ? null : { ...emoji("s9", name), id: target },
});
const cells = (drawn: Tag[]) => drawn.filter((t) => t.attributes["data-emoji-pick"] !== undefined);

test("the favourites are the first tab, shown as the picker opens, in the order they were added", async () => {
	await loadEmojiData();
	const wave = groups[0]!.items[0]!.id;
	keepFavourites([favourite(0, "🎉", 1), favourite(1, wave, 2, "wave"), favourite(0, "👍", 3)]);
	const drawn = await tags(EmojiPicker, { ...props, groups: [groups[0]!, { ...groups[1]!, current: true }] });
	const tabs = drawn.filter((t) => t.attributes.role === "tab");
	expect(tabs.slice(0, 3).map((t) => t.attributes["aria-label"])).toEqual(["Favorites", "Recently used", "Alpha"]);
	expect(tabs.map((t) => t.attributes["aria-selected"] === "true")).toEqual(tabs.map((_, i) => i === 0));
	expect(cells(drawn).map((t) => t.attributes["data-emoji-pick"])).toEqual([
		...["🎉", `<:${wave}:>`, "👍"],
		...["🔥", `<:${wave}:>`, "😂"],
		`<:${groups[1]!.items[0]!.id}:>`,
	]);
	expect(cells(drawn).map((t) => t.attributes["aria-label"])).toContain(":wave:");
});

test("a favourite of a Space the user left, or deleted, is there to remove and takes no pick", async () => {
	await loadEmojiData();
	const [left, deleted] = ["01a15f8c-0000-7000-8000-00000000a001", "01a15f8c-0000-7000-8000-00000000a002"];
	keepFavourites([favourite(1, left, 1, "blob"), favourite(1, deleted, 2), favourite(0, "👍", 3)]);
	const drawn = await tags(EmojiPicker, { ...props, groups });
	const [first, second, third] = cells(drawn);
	for (const [cell, id, name] of [
		[first, left, ":blob:"],
		[second, deleted, ":emoji:"],
	] as const) {
		expect(cell?.attributes["data-emoji-pick"]).toBe(`<:${id}:>`);
		expect(cell?.attributes["aria-disabled"]).toBe("true");
		expect(cell?.attributes["aria-label"]).toBe(`You can't use ${name} any more`);
		// Its picture as a message draws an emoji the app doesn't have, or its name once that's gone (lib/emoji-retry.ts).
		const picture = drawn.find((t) => t.name === "img" && t.attributes.src?.endsWith(`/emojis/${id}`));
		expect(picture?.attributes.alt).toBe(name);
		expect(picture?.attributes.class).toContain("custom-emoji");
	}
	expect(third?.attributes["data-emoji-pick"]).toBe("👍");
	expect(third?.attributes["aria-disabled"]).toBeUndefined();
	// It takes no click: the button has nothing to run.
	const gone = source().slice(source().indexOf("{#snippet goneCell"));
	expect(gone.slice(0, gone.indexOf("{/snippet}"))).not.toContain("onclick");
});

test("no favourites, no tab: the picker opens on Recently used, as before", async () => {
	await loadEmojiData();
	keepFavourites([favourite(3, "ghost/wave", 1)]);
	const drawn = await tags(EmojiPicker, { ...props, groups });
	expect(drawn.filter((t) => t.attributes.role === "tab")[0]?.attributes["aria-label"]).toBe("Recently used");
	expect(cellsOf(drawn)).toEqual(["fire", ":wave:", "joy"]);
});
