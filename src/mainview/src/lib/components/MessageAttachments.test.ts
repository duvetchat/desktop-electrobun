import { expect, test } from "bun:test";
import type { SealedFile } from "$lib/e2e/engine/files";
import { MessageType, type Attachment, type Message } from "$lib/types";
import { tags, type Tag } from "./server-render";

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

/** The elements a message draws its one file with. */
function tagsOf(attachment: Attachment): Promise<Tag[]> {
	const message: Message = {
		...{ id: "m", content: null, type: MessageType.Text, author_id: "u", author_name: "Ana" },
		...{ author_avatar_url: null, author_is_bot: false, created_at: NOW, updated_at: NOW, attachments: [attachment] },
	};
	return tags(MessageAttachments, { message, channelName: "", onPreview: () => {} });
}

/** The box a message draws its one picture or video in, as its style sets it. */
async function boxOf(attachment: Attachment): Promise<{ width: number; height: number }> {
	const styles = (await tagsOf(attachment))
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

/** A room's file, as the API gives it. */
const file = (filename: string, content_type: string): Attachment => ({
	...{ id: "f", message_id: "m", filename, content_type, size_bytes: 2048, width: null, height: null },
	...{ created_at: NOW, url: "/attachments/f?exp=1&sig=a" },
});
const named = (all: Tag[], label: string) => all.find((tag) => tag.attributes["aria-label"] === label);

// #695: a text file's card was a link to it, which a browser downloads: nothing in the chat showed what it says.
test("a text file's card opens its preview, with its download beside it", async () => {
	for (const [name, type] of [
		["notes.txt", "text/plain"],
		["README.md", "application/octet-stream"],
		["index.ts", "text/plain"],
		// As Chrome on Windows types it: it was drawn as a video that never played.
		["index.ts", "video/vnd.dlna.mpeg-tts"],
	] as const) {
		const all = await tagsOf(file(name, type));
		expect(named(all, `Preview ${name}`)?.name, name).toBe("button");
		const download = named(all, `Download ${name}`);
		expect(download?.name).toBe("a");
		expect(download?.attributes.href).toEndWith("/attachments/f?exp=1&sig=a");
		expect(download?.attributes.rel).toBe("noopener noreferrer");
		expect(all.some((tag) => tag.name === "video")).toBe(false);
	}
});

test("any other file's card is its download, and a video is one", async () => {
	const zip = await tagsOf(file("a.zip", "application/zip"));
	expect(zip.some((tag) => tag.name === "button")).toBe(false);
	expect(zip.filter((tag) => tag.name === "a")).toHaveLength(1);
	expect((await tagsOf(file("clip.mp4", "video/mp4"))).some((tag) => tag.name === "video")).toBe(true);
});

test("a spoiler's text file can't be opened until it's revealed", async () => {
	const all = await tagsOf(file("SPOILER_ending.txt", "text/plain"));
	const card = all.findIndex((tag) => tag.attributes["aria-label"] === "Preview ending.txt");
	const covered = all.findIndex((tag) => "inert" in tag.attributes);
	expect(covered).toBeGreaterThan(-1);
	expect(card).toBeGreaterThan(covered);
	expect(all[covered]!.attributes.class).toContain("blur-md");
	expect((await tagsOf(file("ending.txt", "text/plain"))).some((tag) => "inert" in tag.attributes)).toBe(false);
});

test("a conversation's text file opens its preview too, and is saved, never linked", async () => {
	const sealed = sealedFile("text/plain", 0, 0);
	const all = await tagsOf({ ...sealed, filename: "a.txt", sealed: { ...sealed.sealed!, name: "a.txt" } });
	expect(named(all, "Preview a.txt")?.name).toBe("button");
	expect(named(all, "Save a.txt")?.name).toBe("button");
	expect(all.some((tag) => tag.name === "a")).toBe(false);
});
