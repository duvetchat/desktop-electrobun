import { describe, expect, mock, test } from "bun:test";
import { render } from "svelte/server";
import { readable } from "svelte/store";
import { tags } from "./server-render";

const PARTY = "0190a3b2-0000-7000-8000-0000000000e3";
const ELSEWHERE = "0190a3b2-0000-7000-8000-0000000000e4";

mock.module("$lib/stores.svelte", () => ({
	// The emojis of the user's Spaces.
	everyEmoji: readable({ [PARTY]: { name: "party", attachment_id: "party-file" } }),
}));
const { default: CustomStatus } = await import("./CustomStatus.svelte");

type Props = { text?: string | null; emoji?: string | null; part?: "all" | "emoji" | "text"; class?: string };
// What it draws, under the element that holds it.
const inside = async (props: Props) => (await tags(CustomStatus, props)).slice(1);
const html = (props: Props) => render(CustomStatus, { props }).body;

describe("a custom status", () => {
	test("draws its Unicode emoji as its Twemoji, then its text", async () => {
		const [emoji] = await inside({ text: "Away", emoji: "🌴" });
		expect(emoji).toEqual({
			name: "img",
			attributes: {
				src: "https://cdn.jsdelivr.net/gh/jdecked/twemoji@16.0.1/assets/72x72/1f334.png",
				alt: "🌴",
				class: "emoji-img mr-1",
				draggable: "false",
			},
		});
		expect(html({ text: "Away", emoji: "🌴" })).toContain(">Away");
	});

	test("draws a custom emoji of the user's Spaces from its image, named", async () => {
		const [emoji] = await inside({ emoji: PARTY });
		expect(emoji?.attributes).toMatchObject({ src: "https://api.test/attachments/party-file", alt: ":party:" });
		// #694's review: retried as a message's custom emoji is (emoji-retry.ts), and named once its retries give up.
		expect(emoji?.attributes.class?.split(" ")).toContain("custom-emoji");
		expect(emoji?.attributes.title).toBe(":party:");
	});

	test("draws any other custom emoji from the API, marked to go once it's gone beside a text (emoji-retry.ts)", async () => {
		const [emoji] = await inside({ emoji: ELSEWHERE, text: "Away" });
		expect(emoji?.attributes).toMatchObject({ src: `https://api.test/emojis/${ELSEWHERE}`, "data-emoji-hide": "" });
		expect(emoji?.attributes.class?.split(" ")).toContain("custom-emoji");
	});

	// #694's review: a status that is the emoji alone kept an empty span where the activity or "Online" would show.
	test("a status that is that emoji alone reads :emoji: once it's gone, as a message's, not an empty line", async () => {
		const [emoji] = await inside({ emoji: ELSEWHERE });
		expect(emoji?.attributes).toMatchObject({ title: ":emoji:", "data-emoji-unnamed": "" });
		expect(emoji?.attributes).not.toHaveProperty("data-emoji-hide");
		expect(emoji?.attributes.class?.split(" ")).toContain("custom-emoji");
	});

	test("draws its text as written, its emojis as Twemoji", async () => {
		const drawn = html({ text: "<b>Party</b> 🎉" });
		expect(drawn).toContain("&lt;b&gt;Party&lt;/b&gt;");
		expect(drawn).not.toContain("<b>");
		expect((await inside({ text: "<b>Party</b> 🎉" })).map((tag) => tag.attributes.alt)).toEqual(["🎉"]);
	});

	test("takes the class it's given, which cuts it to a line or lets it wrap", async () => {
		const [root] = await tags(CustomStatus, { text: "Away", class: "truncate text-[11.5px]" });
		expect(root).toEqual({ name: "span", attributes: { class: "truncate text-[11.5px]" } });
	});

	// A row of people draws the two apart: the emoji at the right of the person's name, the text on the line under.
	test("draws its emoji alone, with no room kept for a text after it", async () => {
		const drawn = await inside({ text: "Away", emoji: "🌴", part: "emoji" });
		expect(drawn.map((tag) => tag.attributes.alt)).toEqual(["🌴"]);
		expect(drawn[0]?.attributes.class).toBe("emoji-img");
		expect(html({ text: "Away", emoji: "🌴", part: "emoji" })).not.toContain("Away");
		expect(await tags(CustomStatus, { text: "Away", part: "emoji" })).toEqual([]);
	});

	test("draws its text alone, without its emoji", async () => {
		expect(await inside({ text: "Away", emoji: "🌴", part: "text" })).toEqual([]);
		expect(html({ text: "Away", emoji: "🌴", part: "text" })).toContain(">Away");
		expect(await tags(CustomStatus, { emoji: "🌴", part: "text" })).toEqual([]);
	});

	test("an emoji drawn alone goes once it's gone: beside a name it has no text to stand in for", async () => {
		const [emoji] = await inside({ emoji: ELSEWHERE, part: "emoji" });
		expect(emoji?.attributes).toMatchObject({ "data-emoji-hide": "" });
		expect(emoji?.attributes).not.toHaveProperty("data-emoji-unnamed");
		// One of the user's Spaces' too, whose name would take the person's name's room in the row.
		const [known] = await inside({ emoji: PARTY, part: "emoji" });
		expect(known?.attributes).toMatchObject({ "data-emoji-hide": "" });
		expect((await inside({ emoji: PARTY }))[0]?.attributes).not.toHaveProperty("data-emoji-hide");
	});

	test("draws nothing without a text or an emoji", async () => {
		expect(await tags(CustomStatus, {})).toEqual([]);
		expect(await tags(CustomStatus, { text: "", emoji: null })).toEqual([]);
	});
});
