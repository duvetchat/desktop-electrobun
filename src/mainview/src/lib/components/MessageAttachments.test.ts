import { expect, test } from "bun:test";
import type { SealedFile } from "$lib/e2e/engine/files";
import { MessageType, type Attachment, type Message } from "$lib/types";
import { tags } from "./server-render";

// The stores' module keeps the session token in a $state, which only Svelte's compiler knows: here it's the value itself.
Object.assign(globalThis, { $state: <T>(value: T) => value });
const { default: MessageAttachments } = await import("./MessageAttachments.svelte");
const { keepFavourites } = await import("$lib/favourites");
const { spaceStickers } = await import("$lib/stores.svelte");

const NOW = "2026-11-26T12:00:00.000Z";
/** A conversation's picture or video whose sender says it's `width` × `height`. */
function sealedFile(type: string, width: number, height: number): Attachment {
	const id = crypto.randomUUID();
	const sealed: SealedFile = {
		...{ id, key: "a2V5", sha256: "aGFzaA==", name: "a.png", said: type, size: 100, width, height },
		url: `/attachments/${id}?sig=test`,
	};
	return {
		id,
		message_id: "m",
		filename: "a.png",
		content_type: type,
		size_bytes: 100,
		width,
		height,
		created_at: NOW,
		sealed,
	};
}

/** The box a message draws its one picture or video in, as its style sets it. */
async function boxOf(attachment: Attachment): Promise<{ width: number; height: number }> {
	const message: Message = {
		...{ id: "m", content: null, type: MessageType.Text, author_id: "u", author_name: "Ana" },
		...{ author_avatar_url: null, author_is_bot: false, created_at: NOW, updated_at: NOW, attachments: [attachment] },
	};
	const styles = (await tags(MessageAttachments, { message, channelName: "", onPreview: () => {} }))
		.map((tag) => /width: (\d+)px; height: (\d+)px/.exec(tag.attributes.style ?? ""))
		.filter((found) => found !== null);
	expect(styles).toHaveLength(1);
	return { width: Number(styles[0]![1]), height: Number(styles[0]![2]) };
}

// Step 5's review, M3 (desktop-electrobun#544): the box is drawn from what the sender says before the bytes are here,
// and any sides from 1 to 65535 kept their ratio: 65535 × 1 was a box 0 px tall, which nothing showed in or took a tap.
test("a conversation's picture or video keeps a box to see and tap, whatever sides its sender says", async () => {
	for (const type of ["image/png", "video/mp4"]) {
		const wide = await boxOf(sealedFile(type, 65_535, 1));
		expect(wide.width).toBe(360);
		expect(wide.height).toBeGreaterThanOrEqual(44);
		const tall = await boxOf(sealedFile(type, 1, 65_535));
		expect(tall.height).toBe(380);
		expect(tall.width).toBeGreaterThanOrEqual(44);
		// A picture of a plain shape keeps it.
		expect(await boxOf(sealedFile(type, 640, 480))).toEqual({ width: 360, height: 270 });
	}
});

// #749: a message names a Space's sticker by its image, and a favourite is one by its own ID, which the default menu
// reads from the sticker (lib/default-menu.ts): its Space's, or, once the user left the Space, its favourite's.
test("a sticker says which favourite it is, and whose Space it comes from while the user is in it", async () => {
	const party = {
		...{ id: "st1", name: "party", space_id: "s1", attachment_id: "file-party", created_at: NOW, updated_at: NOW },
	};
	const shown = async () => {
		const message: Message = {
			...{ id: "m", content: null, type: MessageType.Text, author_id: "u", author_name: "Ana" },
			...{ author_avatar_url: null, author_is_bot: false, created_at: NOW, updated_at: NOW },
			sticker_attachment_id: "file-party",
		};
		const drawn = await tags(MessageAttachments, { message, channelName: "", onPreview: () => {} });
		const sticker = drawn.find((t) => t.attributes["data-menu-lead"] === "view")?.attributes;
		return [sticker?.["data-menu-favourite"], sticker?.["data-menu-space"]];
	};
	spaceStickers.set({ s1: [party] });
	expect(await shown()).toEqual(["2:st1", "s1"]);
	spaceStickers.set({});
	expect(await shown()).toEqual([undefined, undefined]);
	keepFavourites([{ kind: 2, target: "st1", created_at: NOW, emoji: null, sticker: party }]);
	expect(await shown()).toEqual(["2:st1", undefined]);
});
