import { expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { tags } from "./server-render";
import type { Guild } from "$lib/types";

// UserAvatar draws with facehash-sv, whose package names its entry for the "svelte" condition alone, which Bun doesn't read.
const facehash = await import(join(import.meta.dir, "../../../node_modules/facehash-sv/dist/index.js"));
void mock.module("facehash-sv", () => facehash);
// The stores' .svelte.ts modules use runes, which only Svelte's compiler knows: the value itself, and no effects.
Object.assign(globalThis, {
	$state: <T>(value: T) => value,
	$effect: Object.assign(() => {}, { root: () => () => {} }),
});
const { default: SpaceEdge } = await import("./SpaceEdge.svelte");

// A Space's button on the folded sidebar set its icon on a line of text, as a button does by default, and the line's
// descent made a picture's button 6 px taller than the icon: the selected Space's outline, and the focus one, had an
// empty band under the picture (#434). A flex container is the icon's size.
test("a Space's button on the folded sidebar is a flex container, the size of its icon", async () => {
	const guild: Guild = {
		id: "space-1",
		name: "Harbour",
		icon_url: "https://cdn.example/h.png",
		banner_url: "",
		channels: [],
	};
	const elements = await tags(SpaceEdge, {
		guilds: [guild],
		selectedSpaceId: guild.id,
		openChats: {
			tabs: [],
			activeChannelId: null,
			onActivate: () => {},
			onClose: () => {},
			onReorder: () => {},
			onSplitWith: () => {},
			onSplitWithChat: () => {},
			onSeparate: null,
		},
		onSpaceSelect: () => {},
		onFriendsSelect: () => {},
	});
	const button = elements.find((t) => t.name === "button" && t.attributes["aria-label"] === guild.name);
	expect(button?.attributes["aria-current"]).toBe("true");
	expect(button?.attributes.class?.split(/\s+/)).toContain("flex");
});

// The sidebar is there, or hidden by its toggle to this edge; it no longer folds itself away and shows over the chat
// when the pointer comes (Settings' Auto-hide), nor does the edge bring it out on hover.
test("the hidden sidebar stays hidden under the pointer, and Settings has no Auto-hide", () => {
	const read = (path: string) => readFileSync(join(import.meta.dir, path), "utf8");
	const page = read("../../routes/app/+page.svelte");
	expect(page).toContain("const navDocked = $derived(layoutPrefs.showChannelsSidebar);");
	expect(page).not.toMatch(/onpointerenter|onpointerleave|revealNav|navRevealed|scheduleNavHide/);
	expect(page).toContain('<div class={navDocked ? "h-full w-full min-w-0" : "hidden"}>');
	expect(page).toContain("onShowSidebar={navDocked ? null : toggleSidebar}");
	const settings = read("settings/SettingsScreen.svelte");
	expect(settings).not.toMatch(/spacesColumn|settings_sidebar_|auto-hide/);
	expect(read("../layout-prefs.ts")).not.toMatch(/SpacesColumnMode|prefs\.spacesColumn/);
	expect(read("../../../messages/en.json")).not.toContain('"settings_sidebar_');
});
