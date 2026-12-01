import { expect, test } from "bun:test";
import { tags } from "./server-render";

// Loaded once ./server-render has Bun compile .svelte files for the server, as the icons are components too.
const { Layers, LayoutGrid, MessageCircle } = await import("@lucide/svelte");
const { default: SidebarFilterSwitch } = await import("./SidebarFilterSwitch.svelte");

// A radio's children are presentational: a screen reader reads the radio's name alone, and an image inside it drops out
// of the accessibility tree. So the dot that marks the side the sidebar doesn't list, while something there is unread,
// is in that option's name; the dot itself is only drawn.
test("an option's unread dot is in its name, and the dot is only drawn", async () => {
	const options = [
		{ value: "all", label: "All", title: "Chats and Spaces", icon: Layers, dot: null },
		{ value: "chats", label: "Chats", title: "Chats only", icon: MessageCircle, dot: null },
		{ value: "spaces", label: "Spaces", title: "Spaces only", icon: LayoutGrid, dot: "Unread rooms" },
	];
	const drawn = await tags(SidebarFilterSwitch, { options, value: "chats", label: "Show" });
	const radios = drawn.filter((tag) => tag.attributes.role === "radio");
	expect(radios.map((tag) => tag.attributes["aria-label"])).toEqual(["All", "Chats", "Spaces, Unread rooms"]);
	const dot = drawn.find((tag) => tag.attributes.class?.split(/\s+/).includes("size-[5px]"));
	expect(dot?.attributes["aria-hidden"]).toBe("true");
	expect(drawn.some((tag) => tag.attributes.role === "img")).toBe(false);
	// No dot, no words: the picked option and the others say their own name.
	const quiet = await tags(SidebarFilterSwitch, {
		options: options.map((o) => ({ ...o, dot: null })),
		value: "all",
		label: "Show",
	});
	expect(quiet.filter((tag) => tag.attributes.role === "radio").map((tag) => tag.attributes["aria-label"])).toEqual([
		"All",
		"Chats",
		"Spaces",
	]);
});
