import { afterEach, expect, test } from "bun:test";
import {
	defaultSticker,
	forgetDefaultStickers,
	isDefaultStickerId,
	isSticker,
	loadDefaultStickers,
	MANIFEST_MAX_AGE_MS,
	onlySticker,
	resolveDefaultSticker,
	searchDefaultStickers,
	stickerFields,
	stickerFile,
	stickerOf,
	stickerPicture,
	stickerRow,
} from "$lib/default-stickers";
import type { DefaultSticker, DefaultStickerManifest } from "$lib/types";

const files = (name: string) => ({
	svg: { light: `/stickers/ghost/${name}/light.svg?v=1`, dark: `/stickers/ghost/${name}/dark.svg?v=2` },
	webp: { light: `/stickers/ghost/${name}/light.webp?v=3`, dark: `/stickers/ghost/${name}/dark.webp?v=4` },
	still: { light: `/stickers/ghost/${name}/light.still.webp?v=5`, dark: `/stickers/ghost/${name}/dark.still.webp?v=6` },
});
const wave: DefaultSticker = { id: "ghost/wave", name: "Ghost waving", tags: ["hi", "bye"], files: files("wave") };
const lol: DefaultSticker = { id: "ghost/lol", name: "Ghost laughing out loud", tags: ["haha"], files: files("lol") };
const manifest: DefaultStickerManifest = { packs: [{ id: "ghost", name: "Duvet ghost", stickers: [wave, lol] }] };
const ATTACHMENT = "01a22a25-46be-70fd-9b9c-a50c6209894b";

afterEach(() => forgetDefaultStickers());

// One string carries a sticker to send: a default sticker's ID has its "/", a Space's sticker's attachment ID is a UUID.
test("a sticker to send goes as default_sticker_id or sticker_attachment_id, by what it is", () => {
	expect(isDefaultStickerId("ghost/wave")).toBe(true);
	expect(isDefaultStickerId("ghost/heart-eyes")).toBe(true);
	expect(isDefaultStickerId(ATTACHMENT)).toBe(false);
	expect(isDefaultStickerId("ghost")).toBe(false);
	expect(isDefaultStickerId("ghost/wave/light.svg")).toBe(false);
	expect(stickerFields("ghost/wave")).toEqual({ default_sticker_id: "ghost/wave" });
	expect(stickerFields(ATTACHMENT)).toEqual({ sticker_attachment_id: ATTACHMENT });
	expect(stickerFields(undefined)).toEqual({});
	expect(stickerFields("")).toEqual({});
	expect(stickerRow("ghost/wave")).toEqual({ sticker_attachment_id: null, default_sticker_id: "ghost/wave" });
	expect(stickerRow(ATTACHMENT)).toEqual({ sticker_attachment_id: ATTACHMENT, default_sticker_id: null });
	expect(stickerRow(null)).toEqual({ sticker_attachment_id: null, default_sticker_id: null });
});

test("a message is a sticker when it has either, and carries it back as the same string", () => {
	expect(stickerOf({ default_sticker_id: "ghost/lol", sticker_attachment_id: null })).toBe("ghost/lol");
	expect(stickerOf({ sticker_attachment_id: ATTACHMENT })).toBe(ATTACHMENT);
	expect(stickerOf({})).toBeUndefined();
	expect(isSticker({ default_sticker_id: "ghost/lol" })).toBe(true);
	expect(isSticker({ sticker_attachment_id: null, default_sticker_id: null })).toBe(false);
	// A sticker alone is drawn as it; text beside it draws first.
	expect(onlySticker({ default_sticker_id: "ghost/lol", content: "" })).toBe(true);
	expect(onlySticker({ sticker_attachment_id: ATTACHMENT, content: null })).toBe(true);
	expect(onlySticker({ default_sticker_id: "ghost/lol", content: "and some words" })).toBe(false);
	expect(onlySticker({ content: "" })).toBe(false);
});

test("a default sticker is found by its ID, and searched by its name and tags", () => {
	expect(defaultSticker(manifest, "ghost/lol")?.name).toBe("Ghost laughing out loud");
	expect(defaultSticker(manifest, "ghost/nope")).toBeUndefined();
	expect(defaultSticker(null, "ghost/lol")).toBeUndefined();
	expect(searchDefaultStickers(manifest, "").map((s) => s.id)).toEqual(["ghost/wave", "ghost/lol"]);
	expect(searchDefaultStickers(manifest, "LAUGH").map((s) => s.id)).toEqual(["ghost/lol"]);
	expect(searchDefaultStickers(manifest, "bye").map((s) => s.id)).toEqual(["ghost/wave"]);
	expect(searchDefaultStickers(manifest, "zzz")).toEqual([]);
});

function fakeFetch(answer: (url: string) => Response) {
	const asked: string[] = [];
	const fetcher = (async (input: string | URL | Request) => {
		const url = input instanceof Request ? input.url : input.toString();
		asked.push(url);
		return answer(url);
	}) as typeof fetch;
	return { fetcher, asked };
}

test("the manifest is asked for once, and again after a failure", async () => {
	let fail = true;
	const { fetcher, asked } = fakeFetch(() => (fail ? new Response("", { status: 503 }) : Response.json(manifest)));
	await expect(loadDefaultStickers(fetcher)).rejects.toThrow("503");
	fail = false;
	expect((await loadDefaultStickers(fetcher)).packs.map((p) => p.id)).toEqual(["ghost"]);
	await loadDefaultStickers(fetcher);
	expect(asked).toHaveLength(2);
	expect(asked[1]).toEndWith("/api/stickers/default");
});

test("a sticker's picture for each theme is its SVG, fetched once and drawn from a blob: URL", async () => {
	const { fetcher, asked } = fakeFetch(
		(url) =>
			new Response(`<svg>${url}</svg>`, {
				status: url.includes("lol") ? 404 : 200,
				headers: { "Content-Type": "image/svg+xml" },
			}),
	);
	const dark = await stickerPicture(wave, "dark", fetcher);
	const light = await stickerPicture(wave, "light", fetcher);
	expect(dark).toStartWith("blob:");
	expect(light).not.toBe(dark);
	expect(await stickerPicture(wave, "dark", fetcher)).toBe(dark);
	expect(asked.filter((u) => u.includes("dark.svg"))).toHaveLength(1);
	expect(asked[0]).toEndWith("/stickers/ghost/wave/dark.svg?v=2");

	// A failure isn't kept.
	await expect(stickerPicture(lol, "light", fetcher)).rejects.toThrow("404");
	await expect(stickerPicture(lol, "light", fetcher)).rejects.toThrow("404");
	expect(asked.filter((u) => u.includes("lol"))).toHaveLength(2);
});

// With motion reduced (#821) a default sticker keeps still on its still picture, and plays its animated WebP while the
// pointer is on it; with full motion picked while the system asks for less, its animated WebP, as its SVG's own media
// query would hold it still.
test("a sticker is drawn from its SVG, its still picture or its animated WebP, by the motion asked for", () => {
	expect(stickerFile(false, false, false)).toBe("svg");
	expect(stickerFile(false, false, true)).toBe("svg");
	expect(stickerFile(true, false, false)).toBe("still");
	expect(stickerFile(true, true, false)).toBe("still");
	expect(stickerFile(true, false, true)).toBe("webp");
	expect(stickerFile(false, true, false)).toBe("webp");
});

test("a sticker's still picture and its animated WebP are WebPs, fetched once each", async () => {
	const { fetcher, asked } = fakeFetch(() => new Response(new Uint8Array([82, 73, 70, 70]), { status: 200 }));
	const still = await stickerPicture(wave, "light", fetcher, "still");
	const moving = await stickerPicture(wave, "light", fetcher, "webp");
	expect(still).not.toBe(moving);
	expect(await stickerPicture(wave, "light", fetcher, "still")).toBe(still);
	expect(asked).toHaveLength(2);
	expect(asked[0]).toEndWith("/stickers/ghost/wave/light.still.webp?v=5");
	expect(asked[1]).toEndWith("/stickers/ghost/wave/light.webp?v=3");
	expect((await (await fetch(still)).blob()).type).toBe("image/webp");
});

test("the manifest is kept an hour, then asked for again, and at once when fresh", async () => {
	const { fetcher, asked } = fakeFetch(() => Response.json(manifest));
	await loadDefaultStickers(fetcher, { now: 1000 });
	await loadDefaultStickers(fetcher, { now: 1000 + MANIFEST_MAX_AGE_MS - 1 });
	expect(asked).toHaveLength(1);
	await loadDefaultStickers(fetcher, { now: 1000 + MANIFEST_MAX_AGE_MS });
	expect(asked).toHaveLength(2);
	await loadDefaultStickers(fetcher, { fresh: true, now: 1000 + MANIFEST_MAX_AGE_MS + 1 });
	expect(asked).toHaveLength(3);
});

test("a sticker the manifest lacks asks for it again once, then is drawn from its files by name", async () => {
	const newer: DefaultStickerManifest = {
		packs: [
			{ id: "cat", name: "Cat", stickers: [{ id: "cat/wave", name: "Cat waving", tags: [], files: files("x") }] },
		],
	};
	let answer = manifest;
	const { fetcher, asked } = fakeFetch(() => Response.json(answer));
	expect(await resolveDefaultSticker("ghost/lol", fetcher, 0)).toEqual({ sticker: lol, known: true });
	expect(asked).toHaveLength(1);

	// A pack newer than the one kept: the manifest is asked for again, and has it.
	answer = newer;
	const cat = await resolveDefaultSticker("cat/wave", fetcher, 70_000);
	expect([cat.known, cat.sticker.name]).toEqual([true, "Cat waving"]);
	expect(asked).toHaveLength(2);

	// One nobody has: within the minute it isn't asked for again, and it's drawn by its files' names.
	const gone = await resolveDefaultSticker("dog/sit", fetcher, 80_000);
	expect(gone.known).toBe(false);
	expect(gone.sticker.files.svg.dark).toBe("/stickers/dog/sit/dark.svg");
	expect(asked).toHaveLength(2);
});
