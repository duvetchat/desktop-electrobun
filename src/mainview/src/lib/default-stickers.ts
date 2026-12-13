import { getHostURL } from "$lib/common/common";
import type { DefaultSticker, DefaultStickerManifest } from "$lib/types";

// The default stickers: packs the API ships, which anyone may send anywhere, in a room or a conversation, whatever
// Space they're in (GET /api/stickers/default). A message names one by its ID, "<pack>/<sticker>", in
// default_sticker_id, beside sticker_attachment_id, a Space's sticker's image: a message has one sticker at most.
//
// The app carries a sticker to send as one string, from the picker to the request: a Space's sticker's attachment ID
// (a UUID) or a default sticker's ID, which always has its "/". stickerFields turns it into the request's field.
//
// A default sticker's picture is an SVG animated with CSS, which the API serves itself; the app fetches each file once
// and draws it from memory (a blob: URL), so a sticker on screen many times is one request, and each theme's picture is
// at hand when the theme changes. The packs' list is kept an hour, as the API lets it be, and asked for again early for
// a sticker it doesn't have; one it still doesn't have is drawn from its files by name.

/** A default sticker's ID: its pack's and its own, lower-case letters, digits and hyphens. */
const DEFAULT_STICKER_ID = /^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9-]*$/;

/** Whether a sticker to send is a default sticker's ID, not a Space's sticker's attachment ID. */
export function isDefaultStickerId(sticker: string): boolean {
	return DEFAULT_STICKER_ID.test(sticker);
}

/** A sticker to send as its request's field: a default sticker's default_sticker_id, a Space's sticker_attachment_id. */
export function stickerFields(sticker: string | null | undefined): {
	sticker_attachment_id?: string;
	default_sticker_id?: string;
} {
	if (!sticker) return {};
	return isDefaultStickerId(sticker) ? { default_sticker_id: sticker } : { sticker_attachment_id: sticker };
}

type WithSticker = { sticker_attachment_id?: string | null; default_sticker_id?: string | null };

/** A message's sticker as the app carries one (stickerFields' string), or undefined when it isn't a sticker. */
export function stickerOf(message: WithSticker): string | undefined {
	return message.default_sticker_id || message.sticker_attachment_id || undefined;
}

/** Whether a message is a sticker, a Space's or a default one. */
export function isSticker(message: WithSticker): boolean {
	return !!stickerOf(message);
}

/** Whether a message is its sticker alone: one with text beside it draws its text, then its sticker. */
export function onlySticker(message: WithSticker & { content?: string | null }): boolean {
	return isSticker(message) && !message.content?.trim();
}

/** A sticker to send as a message row's fields, both of them, as the API gives a message: one set, the other null. */
export function stickerRow(sticker: string | null | undefined): {
	sticker_attachment_id: string | null;
	default_sticker_id: string | null;
} {
	const fields = stickerFields(sticker);
	return {
		sticker_attachment_id: fields.sticker_attachment_id ?? null,
		default_sticker_id: fields.default_sticker_id ?? null,
	};
}

let manifest: Promise<DefaultStickerManifest> | null = null;
let manifestAt = 0;
let missRefetchAt = 0;

/** How long the manifest is kept before it's asked for again: the hour the API lets it be kept, so a new pack shows. */
export const MANIFEST_MAX_AGE_MS = 60 * 60 * 1000;
/** A sticker the manifest doesn't have asks for it again at most this often (a newer pack than the one kept). */
const MISS_REFETCH_MS = 60 * 1000;

/**
 * The default packs, asked for with no session (the API answers anyone) and kept for MANIFEST_MAX_AGE_MS, or asked for
 * again at once when fresh; a failure isn't kept, so the next call asks again.
 */
export function loadDefaultStickers(
	fetcher: typeof fetch = fetch,
	{ fresh = false, now = Date.now() }: { fresh?: boolean; now?: number } = {},
): Promise<DefaultStickerManifest> {
	if (manifest && !fresh && now - manifestAt < MANIFEST_MAX_AGE_MS) return manifest;
	manifestAt = now;
	const asked: Promise<DefaultStickerManifest> = fetcher(`${getHostURL()}/api/stickers/default`)
		.then((res): Promise<DefaultStickerManifest> => {
			if (!res.ok) throw new Error(`default stickers: ${res.status}`);
			return res.json();
		})
		.catch((e: unknown) => {
			if (manifest === asked) manifest = null;
			throw e;
		});
	manifest = asked;
	return asked;
}

/** A default sticker by its ID alone, for one the manifest doesn't have: its files by their names, which the API serves. */
export function stickerByName(id: string): DefaultSticker {
	const files = (suffix: string) => ({
		light: `/stickers/${id}/light${suffix}`,
		dark: `/stickers/${id}/dark${suffix}`,
	});
	return { id, name: "", tags: [], files: { svg: files(".svg"), webp: files(".webp"), still: files(".still.webp") } };
}

/**
 * The default sticker of id, as a message names it: the manifest's; else, once a minute at most, the manifest asked for
 * again (a pack newer than the one kept); else the sticker by its files' names (known: false), which the API serves
 * if it has it.
 */
export async function resolveDefaultSticker(
	id: string,
	fetcher: typeof fetch = fetch,
	now = Date.now(),
): Promise<{ sticker: DefaultSticker; known: boolean }> {
	let found = defaultSticker(await loadDefaultStickers(fetcher, { now }), id);
	if (!found && now - missRefetchAt >= MISS_REFETCH_MS) {
		missRefetchAt = now;
		found = defaultSticker(await loadDefaultStickers(fetcher, { fresh: true, now }), id);
	}
	return found ? { sticker: found, known: true } : { sticker: stickerByName(id), known: false };
}

/** The default sticker of id in the manifest, or undefined when no pack has it. */
export function defaultSticker(m: DefaultStickerManifest | null | undefined, id: string): DefaultSticker | undefined {
	for (const pack of m?.packs ?? []) {
		const found = pack.stickers.find((s) => s.id === id);
		if (found) return found;
	}
	return undefined;
}

/** The default stickers whose name or tags have what was typed, each pack's in its order. */
export function searchDefaultStickers(m: DefaultStickerManifest | null | undefined, query: string): DefaultSticker[] {
	const q = query.trim().toLowerCase();
	const all = (m?.packs ?? []).flatMap((p) => p.stickers);
	if (!q) return all;
	return all.filter((s) => s.name.toLowerCase().includes(q) || s.tags.some((tag) => tag.toLowerCase().includes(q)));
}

// Each file's picture, by its path (with its ?v=, so a changed picture is another path): a blob: URL, made once.
const pictures = new Map<string, Promise<string>>();

/** One of a default sticker's files: its SVG, its animated WebP, or its still picture. */
export type StickerFile = keyof DefaultSticker["files"];

/**
 * Which of a default sticker's files draws it. Its SVG plays its own animation, which holds still for the system's
 * setting alone (its own media query). With motion reduced (Appearance's, or the system's), its still picture, and its
 * animated WebP while the pointer is on it; with full motion picked while the system asks for less, the animated WebP,
 * which the system's setting doesn't stop.
 */
export function stickerFile(reduced: boolean, systemReduces: boolean, pointed: boolean): StickerFile {
	if (reduced) return pointed ? "webp" : "still";
	return systemReduces ? "webp" : "svg";
}

/**
 * The picture of a default sticker for a light or a dark background, as a URL to draw: one of its files (its SVG
 * unless asked), fetched once and kept as a blob: URL. A failure isn't kept, so the next call fetches again.
 */
export function stickerPicture(
	sticker: DefaultSticker,
	theme: "light" | "dark",
	fetcher: typeof fetch = fetch,
	file: StickerFile = "svg",
): Promise<string> {
	const path = sticker.files[file][theme];
	let picture = pictures.get(path);
	if (!picture) {
		picture = fetcher(`${getHostURL()}${path}`)
			.then(async (res) => {
				if (!res.ok) throw new Error(`sticker ${sticker.id}: ${res.status}`);
				const type = file === "svg" ? "image/svg+xml" : "image/webp";
				const blob = new Blob([await res.arrayBuffer()], { type });
				return URL.createObjectURL(blob);
			})
			.catch((e) => {
				pictures.delete(path);
				throw e;
			});
		pictures.set(path, picture);
	}
	return picture;
}

/** Forgets what was fetched (tests). */
export function forgetDefaultStickers() {
	manifest = null;
	manifestAt = 0;
	missRefetchAt = 0;
	for (const picture of pictures.values())
		void picture.then(
			(url) => URL.revokeObjectURL(url),
			() => {},
		);
	pictures.clear();
}
