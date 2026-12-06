import { describe, expect, mock, test } from "bun:test";
import { readable } from "svelte/store";
import type { CustomStatus } from "$lib/custom-status";
import { tags } from "./server-render";

const PARTY = "0190a3b2-0000-7000-8000-0000000000e3";
const ELSEWHERE = "0190a3b2-0000-7000-8000-0000000000e4";

mock.module("$lib/stores.svelte", () => ({
	// The emojis of the user's Spaces.
	everyEmoji: readable({ [PARTY]: { name: "party", attachment_id: "party-file" } }),
}));
const { default: StatusEmoji } = await import("./StatusEmoji.svelte");

// What a status's emoji draws after a person's name.
const afterName = async (status: CustomStatus) => await tags(StatusEmoji, { status, afterName: true });

// #845: the emoji of a custom status goes after a person's name, in a chat's author line and the lists, the whole
// status in its tooltip.
describe("a custom status's emoji after a name", () => {
	test("is at the name's text size, kept while the name is cut, and says the whole status in its tooltip", async () => {
		expect(await afterName({ status_text: "Away", status_emoji: "🌴" })).toEqual([
			{
				name: "img",
				attributes: {
					src: "https://cdn.jsdelivr.net/gh/jdecked/twemoji@16.0.1/assets/72x72/1f334.png",
					alt: "🌴",
					title: "🌴 Away",
					// An emoji image lets the pointer through (app.css), which a tooltip needs.
					class: "emoji-img size-[1em] shrink-0 pointer-events-auto",
					draggable: "false",
				},
			},
		]);
		expect((await afterName({ status_emoji: "🌴" }))[0]?.attributes.title).toBe("🌴");
	});

	test("takes the class it's given after its own", async () => {
		const [emoji] = await tags(StatusEmoji, { status: { status_emoji: "🌴" }, afterName: true, class: "opacity-60" });
		expect(emoji?.attributes.class).toBe("emoji-img size-[1em] shrink-0 pointer-events-auto opacity-60");
	});

	// emoji-retry.ts shows a custom emoji's title in its place once it gives up: here the title is the status, no name.
	test("goes once it's gone, a custom one of the user's Spaces and any other alike, rather than show its title", async () => {
		const [known] = await afterName({ status_text: "Party", status_emoji: PARTY });
		expect(known?.attributes).toMatchObject({
			src: "https://api.test/attachments/party-file",
			alt: ":party:",
			title: ":party: Party",
			"data-emoji-hide": "",
		});
		expect(known?.attributes.class?.split(" ")).toContain("custom-emoji");

		for (const status_text of ["Away", null]) {
			const [elsewhere] = await afterName({ status_text, status_emoji: ELSEWHERE });
			expect(elsewhere?.attributes).toMatchObject({
				src: `https://api.test/emojis/${ELSEWHERE}`,
				"data-emoji-hide": "",
			});
			expect(elsewhere?.attributes).not.toHaveProperty("data-emoji-unnamed");
			expect(elsewhere?.attributes.class?.split(" ")).toContain("custom-emoji");
		}
	});

	// customStatusLabel can't name an emoji of a Space the user isn't in: its tooltip is never empty.
	test("one of a Space the user isn't in says the status's text, or :emoji: alone", async () => {
		expect((await afterName({ status_text: "Away", status_emoji: ELSEWHERE }))[0]?.attributes.title).toBe("Away");
		expect((await afterName({ status_emoji: ELSEWHERE }))[0]?.attributes.title).toBe(":emoji:");
	});

	test("draws nothing for a status with no emoji, or no status", async () => {
		expect(await afterName({ status_text: "Away", status_emoji: null })).toEqual([]);
		expect(await tags(StatusEmoji, { status: undefined, afterName: true })).toEqual([]);
	});
});
