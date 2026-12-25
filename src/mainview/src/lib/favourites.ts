import { derived, get, writable, type Readable } from "svelte/store";
import { getApiError } from "$lib/api/api";
import { addFavourite, getFavourites, removeFavourite } from "$lib/api/favourites";
import { t } from "$lib/i18n";
import { customEmojiId } from "$lib/recent-emoji";
import { toast } from "$lib/stores/toast.svelte";
import type { Favourite, SpaceEmoji, SpaceSticker } from "$lib/types";

// The user's favourite emojis and stickers (#749): kept on their account, so every device of theirs has them, in the
// order they were added. The session's lists bring them, FAVOURITE_ADD and FAVOURITE_REMOVE keep them current, and a
// change made here shows at once, over what the account has, until the API answers it: a refusal takes it back, and the
// list is as it was.

/** What names a favourite: its kind and its target. */
export type FavouriteRef = Pick<Favourite, "kind" | "target">;

// The mark that has a character drawn as an emoji, which the API always keeps (❤️, never ❤).
const EMOJI_MARK = String.fromCodePoint(0xfe0f);

/** One text for each favourite, however its emoji is written. */
export function favouriteKey({ kind, target }: FavouriteRef): string {
	return `${kind}:${kind === 0 ? target.replaceAll(EMOJI_MARK, "") : target}`;
}

type Change = { add: Favourite } | { remove: FavouriteRef };

// A list after a change: in the order they were added, as the API lists it.
function changed(list: Favourite[], change: Change): Favourite[] {
	const key = favouriteKey("add" in change ? change.add : change.remove);
	const others = list.filter((f) => favouriteKey(f) !== key);
	if ("remove" in change) return others;
	return [...others, change.add].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
}

// The account's favourites, as the app last heard: null until a list has come.
const kept = writable<Favourite[] | null>(null);
// The changes the account made since its list was asked for last. They go over it as it comes, as it may have been read
// before them.
let since: Change[] = [];

// The changes made here that the API hasn't answered, by favourite, the last one of each.
interface Unanswered {
	add: boolean;
	favourite: Favourite;
}
const unanswered = writable<ReadonlyMap<string, Unanswered>>(new Map());

/**
 * The user's favourites, in the order they added them, those added here last until the API answers. Null while the app
 * doesn't know them, an API without them among the reasons: nothing of the app's shows favourites then.
 */
export const favourites: Readable<Favourite[] | null> = derived([kept, unanswered], ([$kept, $unanswered]) => {
	if (!$kept) return null;
	const has = new Set($kept.map(favouriteKey));
	return [
		...$kept.filter((f) => $unanswered.get(favouriteKey(f))?.add !== false),
		...[...$unanswered].flatMap(([key, change]) => (change.add && !has.has(key) ? [change.favourite] : [])),
	];
});

function apply(change: Change) {
	since.push(change);
	kept.update((list) => list && changed(list, change));
}

/** Asks for the favourites a new session shows, for keepFavourites. */
export function askForFavourites(): Promise<Favourite[]> {
	since = [];
	return getFavourites();
}

/** Takes the favourites the session asked for, with what changed since it did. */
export function keepFavourites(list: Favourite[]) {
	kept.set(since.reduce(changed, list));
}

/** FAVOURITE_ADD: the user added a favourite, on any of their devices. */
export const favouriteAdded = (favourite: Favourite) => apply({ add: favourite });

/** FAVOURITE_REMOVE: the user removed one. */
export const favouriteRemoved = (favourite: FavouriteRef) => apply({ remove: favourite });

// Each change waits for the ones before it, so the account's order is the order they were made in, and an emoji added
// and removed at once ends up removed.
let turn: Promise<void> = Promise.resolve();

/** Adds a favourite, or removes it: here at once, then on the account. One the API refuses is put back, and the user is
 * told why. Resolves once it's answered. */
export function setFavourite({ kind, target }: FavouriteRef, add: boolean): Promise<void> {
	const favourite: Favourite = { kind, target, created_at: new Date().toISOString(), emoji: null, sticker: null };
	const key = favouriteKey(favourite);
	const change: Unanswered = { add, favourite };
	const withoutKey = (all: ReadonlyMap<string, Unanswered>) => new Map([...all].filter(([other]) => other !== key));
	unanswered.update((all) => withoutKey(all).set(key, change));
	turn = turn.then(async () => {
		try {
			if (add) apply({ add: await addFavourite(favourite) });
			else {
				await removeFavourite(favourite);
				apply({ remove: favourite });
			}
		} catch (err) {
			toast(getApiError(err, t("media_favourite_change_failed")), "error");
		}
		unanswered.update((all) => (all.get(key) === change ? withoutKey(all) : all));
	});
	return turn;
}

/**
 * What a menu offers for an emoji or a sticker: Remove from favourites for one that is; Add to favourites for one the
 * user can use, as the API adds no other; nothing while the app doesn't know the favourites.
 */
export function favouriteAction(
	list: readonly Favourite[] | null,
	ref: FavouriteRef,
	usable: boolean,
): "add" | "remove" | null {
	if (!list) return null;
	const key = favouriteKey(ref);
	if (list.some((f) => favouriteKey(f) === key)) return "remove";
	return usable ? "add" : null;
}

/** favouriteAction as things are now, for a menu that's opening. */
export const favouriteActionNow = (ref: FavouriteRef, usable: boolean) => favouriteAction(get(favourites), ref, usable);

/** An emoji of the emoji picker, by what a pick of it gives (a Unicode emoji, or <:id:>), as a favourite. */
export function emojiFavourite(code: string): FavouriteRef {
	const id = customEmojiId(code);
	return id === null ? { kind: 0, target: code } : { kind: 1, target: id };
}

/** A favourite emoji as the picker shows it. */
export interface FavouriteEmoji {
	/** What a pick of it gives: a Unicode emoji, or <:id:>. */
	code: string;
	/** Whether it can be picked: any Unicode emoji, and a custom one while a Space of the user's has it. */
	usable: boolean;
	/** The name of a custom one that can't, of a Space the user left: null once it's deleted. */
	name: string | null;
}

/** The favourite emojis, for the emoji picker, whose Spaces' emojis are `mine`, by ID. */
export function favouriteEmojis(
	list: readonly Favourite[] | null,
	mine: ReadonlyMap<string, SpaceEmoji>,
): FavouriteEmoji[] {
	return (list ?? []).flatMap((f) => {
		if (f.kind === 0) return [{ code: f.target, usable: true, name: null }];
		if (f.kind !== 1) return [];
		return [{ code: `<:${f.target}:>`, usable: mine.has(f.target), name: f.emoji?.name ?? null }];
	});
}

/**
 * A Space's sticker a message shows, by its attachment, as a favourite: `id` is its own when one of the user's Spaces has
 * it, and one they don't have is a favourite's or none, as a message says nothing else of it.
 */
export function stickerFavourite(
	id: string | undefined,
	attachmentId: string,
	list: readonly Favourite[] | null,
): FavouriteRef | null {
	const target = id ?? list?.find((f) => f.kind === 2 && f.sticker?.attachment_id === attachmentId)?.target;
	return target === undefined ? null : { kind: 2, target };
}

/** A favourite sticker as the picker shows it. */
export interface FavouriteSticker {
	ref: FavouriteRef;
	/** What a pick of it sends (lib/default-stickers.ts): a default sticker's ID, or a Space's sticker's attachment ID.
	 * Null for one the user can't send: of a Space they left, or deleted. */
	send: string | null;
	/** A Space's sticker's image, by its attachment ID: null for a default sticker, and once it's deleted. */
	image: string | null;
	/** Its name: null for a default sticker, which its pack names, and once it's deleted. */
	name: string | null;
	/** The Space it comes from, when the user is in it. */
	spaceId: string | null;
}

/** The favourite stickers, for the sticker picker, whose Spaces' stickers are `mine`. */
export function favouriteStickers(
	list: readonly Favourite[] | null,
	mine: readonly SpaceSticker[],
): FavouriteSticker[] {
	return (list ?? []).flatMap((f): FavouriteSticker[] => {
		const ref = { kind: f.kind, target: f.target };
		if (f.kind === 3) return [{ ref, send: f.target, image: null, name: null, spaceId: null }];
		if (f.kind !== 2) return [];
		const found = mine.find((s) => s.id === f.target);
		const image = (found ?? f.sticker)?.attachment_id ?? null;
		const name = (found ?? f.sticker)?.name ?? null;
		return [{ ref, send: found?.attachment_id ?? null, image, name, spaceId: found?.space_id ?? null }];
	});
}
