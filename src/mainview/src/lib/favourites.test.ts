import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { get } from "svelte/store";
import type { Favourite, SpaceEmoji, SpaceSticker } from "$lib/types";

// The toasts are a .svelte.ts module, whose $state only Svelte's compiler knows: here it's the value itself.
Object.assign(globalThis, { $state: <T>(value: T) => value });
const favourites = await import("$lib/favourites");
const { toastStore } = await import("$lib/stores/toast.svelte");

const EMOJI = "01a15f8c-0000-7000-8000-00000000e001";
const OTHER_EMOJI = "01a15f8c-0000-7000-8000-00000000e002";
const STICKER = "01a15f8c-0000-7000-8000-00000000c001";
const IMAGE = "01a15f8c-0000-7000-8000-00000000f001";
const SPACE = "01a15f8c-0000-7000-8000-0000000005a0";
// The mark that has a character drawn as an emoji: with it, as the API keeps a heart, and without.
const HEART = String.fromCodePoint(0x2764, 0xfe0f);
const BARE_HEART = String.fromCodePoint(0x2764);

const asset = (id: string, name: string) => ({
	...{ id, name, space_id: SPACE, attachment_id: IMAGE },
	...{ created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
});
// A favourite, added at that second of the minute.
const favourite = (kind: Favourite["kind"], target: string, second: number, more: Partial<Favourite> = {}) => ({
	...{ kind, target, emoji: null, sticker: null },
	created_at: `2026-12-24T10:00:${String(second).padStart(2, "0")}Z`,
	...more,
});
const shown = () => get(favourites.favourites)?.map(favourites.favouriteKey) ?? null;

// Each request to the API, which waits until the test answers it.
interface Asked {
	call: string;
	answer: (response: Response) => void;
}
let asked: Asked[] = [];
let fetchSpy: ReturnType<typeof spyOn<typeof globalThis, "fetch">>;

beforeEach(() => {
	asked = [];
	toastStore.items = [];
	localStorage.setItem("duvet_session_token", "access");
	fetchSpy = spyOn(globalThis, "fetch").mockImplementation(((input: string | URL | Request, init?: RequestInit) => {
		const url = new URL(input instanceof Request ? input.url : input.toString());
		const method = input instanceof Request ? input.method : (init?.method ?? "GET");
		return new Promise<Response>((answer) => {
			asked.push({ call: `${method} ${url.pathname.replace("/api/users/@me/favourites", "")}`, answer });
		});
	}) as typeof fetch);
});
afterEach(() => fetchSpy.mockRestore());

// The nth request, once it's made.
async function request(n: number): Promise<Asked> {
	for (let i = 0; i < 200 && asked.length <= n; i++) await Bun.sleep(5);
	return asked[n]!;
}
const noContent = () => new Response(null, { status: 204 });
const refusal = (status: number, error: string) => Response.json({ error }, { status });
// The account's list, as a session's start brings it.
async function load(list: Favourite[]) {
	const asking = favourites.askForFavourites();
	(await request(asked.length - 1)).answer(Response.json(list));
	favourites.keepFavourites(await asking);
	asked = [];
}

// First: an app that hasn't had the list, as with an API without its route, which nothing below undoes.
describe("before the app has the favourites", () => {
	test("there are none to show, and no menu offers a change", () => {
		favourites.favouriteAdded(favourite(0, "👍", 1));
		expect(shown()).toBeNull();
		expect(favourites.favouriteActionNow({ kind: 0, target: "👍" }, true)).toBeNull();
		expect(favourites.favouriteEmojis(get(favourites.favourites), new Map())).toEqual([]);
		expect(favourites.favouriteStickers(get(favourites.favourites), [])).toEqual([]);
	});
});

describe("the account's favourites", () => {
	test("show in the order they were added, and stay in it as others are added and removed", async () => {
		await load([favourite(0, "👍", 1), favourite(1, EMOJI, 3)]);
		expect(shown()).toEqual(["0:👍", `1:${EMOJI}`]);
		// Added on another device before the last one here, whose event came later.
		favourites.favouriteAdded(favourite(3, "ghost/wave", 2));
		expect(shown()).toEqual(["0:👍", "3:ghost/wave", `1:${EMOJI}`]);
		// The same event again changes nothing.
		favourites.favouriteAdded(favourite(3, "ghost/wave", 2));
		expect(shown()).toEqual(["0:👍", "3:ghost/wave", `1:${EMOJI}`]);
		favourites.favouriteRemoved({ kind: 0, target: "👍" });
		expect(shown()).toEqual(["3:ghost/wave", `1:${EMOJI}`]);
	});

	test("have an emoji once, written with the mark that draws it as one or without", async () => {
		await load([favourite(0, HEART, 1)]);
		expect(favourites.favouriteActionNow({ kind: 0, target: BARE_HEART }, true)).toBe("remove");
		favourites.favouriteRemoved({ kind: 0, target: BARE_HEART });
		expect(shown()).toEqual([]);
	});

	test("have what changed while their list was on its way, whichever was read first", async () => {
		await load([]);
		const asking = favourites.askForFavourites();
		favourites.favouriteAdded(favourite(0, "🔥", 5));
		favourites.favouriteRemoved({ kind: 0, target: "👍" });
		(await request(0)).answer(Response.json([favourite(0, "👍", 1), favourite(0, "🎉", 2)]));
		favourites.keepFavourites(await asking);
		expect(shown()).toEqual(["0:🎉", "0:🔥"]);
	});
});

describe("a change made here", () => {
	test("shows at once, last, and goes to the account by its kind and its target", async () => {
		await load([favourite(0, "👍", 1)]);
		const change = favourites.setFavourite({ kind: 3, target: "ghost/wave" }, true);
		expect(shown()).toEqual(["0:👍", "3:ghost/wave"]);
		expect(favourites.favouriteActionNow({ kind: 3, target: "ghost/wave" }, true)).toBe("remove");
		const put = await request(0);
		// Its slash is the target's own, one segment of the path with it.
		expect(put.call).toBe("PUT /3/ghost%2Fwave");
		// Its event may come before the answer: it shows once all the same.
		favourites.favouriteAdded(favourite(3, "ghost/wave", 9));
		expect(shown()).toEqual(["0:👍", "3:ghost/wave"]);
		put.answer(Response.json(favourite(3, "ghost/wave", 9), { status: 201 }));
		await change;
		expect(shown()).toEqual(["0:👍", "3:ghost/wave"]);

		const removal = favourites.setFavourite({ kind: 0, target: "👍" }, false);
		expect(shown()).toEqual(["3:ghost/wave"]);
		const gone = await request(1);
		expect(gone.call).toBe(`DELETE /0/${encodeURIComponent("👍")}`);
		gone.answer(noContent());
		await removal;
		expect(shown()).toEqual(["3:ghost/wave"]);
		expect(toastStore.items).toEqual([]);
	});

	test("is put back when the API refuses it, with why", async () => {
		await load([favourite(0, "👍", 1), favourite(0, "🎉", 2), favourite(0, "🔥", 3)]);
		const add = favourites.setFavourite({ kind: 1, target: EMOJI }, true);
		expect(shown()).toHaveLength(4);
		(await request(0)).answer(refusal(400, "you have 200 favourite emojis already, remove one first"));
		await add;
		expect(shown()).toEqual(["0:👍", "0:🎉", "0:🔥"]);
		expect(toastStore.items.map((t) => [t.type, t.message])).toEqual([
			["error", "You have 200 favorite emojis already, remove one first"],
		]);

		// A removal that fails has it back in its place.
		const removal = favourites.setFavourite({ kind: 0, target: "🎉" }, false);
		expect(shown()).toEqual(["0:👍", "0:🔥"]);
		(await request(1)).answer(refusal(500, "internal server error"));
		await removal;
		expect(shown()).toEqual(["0:👍", "0:🎉", "0:🔥"]);
		expect(toastStore.items).toHaveLength(2);
	});

	test("waits for the one before, so the last one made is the one the account keeps", async () => {
		await load([]);
		const first = favourites.setFavourite({ kind: 0, target: "👍" }, true);
		const second = favourites.setFavourite({ kind: 0, target: "👍" }, false);
		const third = favourites.setFavourite({ kind: 0, target: "🔥" }, true);
		expect(shown()).toEqual(["0:🔥"]);
		const put = await request(0);
		await Bun.sleep(20);
		expect(asked).toHaveLength(1);
		put.answer(Response.json(favourite(0, "👍", 1), { status: 201 }));
		await first;
		// Removed since, so its answer doesn't bring it back.
		expect(shown()).toEqual(["0:🔥"]);
		(await request(1)).answer(noContent());
		await second;
		(await request(2)).answer(Response.json(favourite(0, "🔥", 2), { status: 201 }));
		await third;
		expect(asked.map((a) => a.call.split(" ")[0])).toEqual(["PUT", "DELETE", "PUT"]);
		expect(shown()).toEqual(["0:🔥"]);
	});

	test("one refused leaves those after it to go on", async () => {
		await load([]);
		const refused = favourites.setFavourite({ kind: 1, target: EMOJI }, true);
		const after = favourites.setFavourite({ kind: 0, target: "👍" }, true);
		(await request(0)).answer(refusal(404, "emoji not found"));
		await refused;
		(await request(1)).answer(Response.json(favourite(0, "👍", 1), { status: 201 }));
		await after;
		expect(shown()).toEqual(["0:👍"]);
	});
});

describe("what a menu offers", () => {
	const list = [favourite(1, EMOJI, 1)];

	test("Remove for a favourite, whether the user can still use it or not", () => {
		expect(favourites.favouriteAction(list, { kind: 1, target: EMOJI }, true)).toBe("remove");
		expect(favourites.favouriteAction(list, { kind: 1, target: EMOJI }, false)).toBe("remove");
	});

	test("Add for anything else the user can use, and nothing for what the API would refuse", () => {
		expect(favourites.favouriteAction(list, { kind: 1, target: OTHER_EMOJI }, true)).toBe("add");
		expect(favourites.favouriteAction(list, { kind: 1, target: OTHER_EMOJI }, false)).toBeNull();
		// The same target as another kind is another favourite.
		expect(favourites.favouriteAction(list, { kind: 2, target: EMOJI }, true)).toBe("add");
	});

	test("the picker's emoji by what a pick of it gives", () => {
		expect(favourites.emojiFavourite("👍")).toEqual({ kind: 0, target: "👍" });
		expect(favourites.emojiFavourite(`<:${EMOJI}:>`)).toEqual({ kind: 1, target: EMOJI });
	});

	// #749: a message names a Space's sticker by its image, and the favourites by its own ID.
	test("a message's sticker by its own ID: its Space's, or its favourite's once the user left the Space", () => {
		const kept = [favourite(2, STICKER, 1, { sticker: asset(STICKER, "party") })];
		expect(favourites.stickerFavourite(STICKER, IMAGE, [])).toEqual({ kind: 2, target: STICKER });
		expect(favourites.stickerFavourite(undefined, IMAGE, kept)).toEqual({ kind: 2, target: STICKER });
		expect(favourites.stickerFavourite(undefined, IMAGE, [])).toBeNull();
		expect(favourites.stickerFavourite(undefined, IMAGE, null)).toBeNull();
	});
});

describe("the favourites as the pickers show them", () => {
	const list: Favourite[] = [
		favourite(2, STICKER, 1, { sticker: asset(STICKER, "party") }),
		favourite(1, EMOJI, 2, { emoji: asset(EMOJI, "wave") }),
		favourite(3, "ghost/wave", 3),
		favourite(0, "👍", 4),
		favourite(1, OTHER_EMOJI, 5),
	];

	test("the emojis: one of a Space the user left, or deleted, isn't usable", () => {
		const mine = new Map<string, SpaceEmoji>([[EMOJI, asset(EMOJI, "wave")]]);
		expect(favourites.favouriteEmojis(list, mine)).toEqual([
			{ code: `<:${EMOJI}:>`, usable: true, name: "wave" },
			{ code: "👍", usable: true, name: null },
			{ code: `<:${OTHER_EMOJI}:>`, usable: false, name: null },
		]);
		expect(favourites.favouriteEmojis(list, new Map())[0]).toEqual({
			...{ code: `<:${EMOJI}:>`, usable: false, name: "wave" },
		});
	});

	test("the stickers: what's sent is a Space's sticker's image, while the user is in the Space", () => {
		// Renamed since its favourite was read: its Space's list has it as it is now.
		const mine: SpaceSticker[] = [asset(STICKER, "party time")];
		const ref = { kind: 2 as const, target: STICKER };
		const ghost = { kind: 3 as const, target: "ghost/wave" };
		expect(favourites.favouriteStickers(list, mine)).toEqual([
			{ ref, send: IMAGE, image: IMAGE, name: "party time", spaceId: SPACE },
			{ ref: ghost, send: "ghost/wave", image: null, name: null, spaceId: null },
		]);
		// Its Space left: its image still shows, and it isn't sent.
		expect(favourites.favouriteStickers(list, [])[0]).toEqual({
			...{ ref, send: null, image: IMAGE, name: "party", spaceId: null },
		});
		// Deleted.
		expect(favourites.favouriteStickers([favourite(2, STICKER, 1)], [])).toEqual([
			{ ref, send: null, image: null, name: null, spaceId: null },
		]);
	});
});
