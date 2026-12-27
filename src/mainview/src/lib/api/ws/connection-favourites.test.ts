import { afterAll, beforeAll, beforeEach, expect, spyOn, test } from "bun:test";
import { get } from "svelte/store";
import { openGateway, type TestGateway } from "$lib/api/ws/test-gateway";

// The user's favourite emojis and stickers as a session starts (#749): with the lists a new session asks for as it
// identifies, then kept current by their events.
const stores = await import("$lib/stores.svelte");
const { favourites } = await import("$lib/favourites");

const ME = "01920000-0000-7000-8000-00000000b0b0";
const FAVOURITES = "/api/users/@me/favourites";
const favourite = (target: string, second: number) => ({
	...{ kind: 0, target, emoji: null, sticker: null },
	created_at: `2026-12-24T10:00:0${second}Z`,
});

const asked: string[] = [];
let answer: () => Response = () => Response.json([]);
const fetchSpy = spyOn(globalThis, "fetch");
const errors = spyOn(console, "error").mockImplementation(() => {});
let gateway: TestGateway;

beforeAll(async () => {
	// As the API of before the favourites answers: no route.
	answer = () => new Response("404 page not found", { status: 404 });
	fetchSpy.mockImplementation((async (input: string | URL | Request) => {
		const path = new URL(input instanceof Request ? input.url : input.toString()).pathname;
		asked.push(path);
		return path === FAVOURITES ? answer() : Response.json([]);
	}) as typeof fetch);
	localStorage.setItem("duvet_session_token", "access");
	gateway = await openGateway();
});

afterAll(() => {
	gateway.close();
	fetchSpy.mockRestore();
	errors.mockRestore();
});
beforeEach(() => errors.mockClear());

const ready = () =>
	gateway.receive("READY", { user: { id: ME, username: "me", status: 1 }, sessionToken: "session", guild_ids: [] });
const targets = () => get(favourites)?.map((f) => f.target) ?? null;

async function eventually(check: () => boolean) {
	for (let i = 0; i < 200 && !check(); i++) await Bun.sleep(5);
	return check();
}

test("the session asks for them with its other lists, and an API without them leaves the app as it was", async () => {
	expect(await eventually(() => asked.includes(FAVOURITES))).toBe(true);
	ready();
	expect(await eventually(() => get(stores.friendsReady))).toBe(true);
	expect(await eventually(() => errors.mock.calls.some((args) => String(args[0]).includes("favourites")))).toBe(true);
	expect(targets()).toBeNull();
});

test("the next session has them, and their events keep them current", async () => {
	answer = () => Response.json([favourite("👍", 1), favourite("🎉", 3)]);
	ready();
	expect(await eventually(() => targets() !== null)).toBe(true);
	expect(targets()).toEqual(["👍", "🎉"]);
	gateway.receive("FAVOURITE_ADD", favourite("🔥", 4));
	gateway.receive("FAVOURITE_REMOVE", { kind: 0, target: "👍" });
	expect(targets()).toEqual(["🎉", "🔥"]);
});

test("a later session whose list fails keeps those the app had", async () => {
	answer = () => Response.json({ error: "internal server error" }, { status: 500 });
	ready();
	expect(await eventually(() => errors.mock.calls.some((args) => String(args[0]).includes("favourites")))).toBe(true);
	expect(targets()).toEqual(["🎉", "🔥"]);
});
