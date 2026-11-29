import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { deleteAccount, deletionRefusal } from "$lib/api/user";

const GROUP = "01920000-0000-7000-8000-00000000c0a1";
const SPACE = "01920000-0000-7000-8000-0000000005a0";
const TEAM = "01920000-0000-7000-8000-00000000fea1";

// What the client sends: each request's method, URL, body and Content-Type. Each answers as the API does (`answer`).
interface Sent {
	method: string;
	url: string;
	body: string | null;
	type: string | null;
}
const sent: Sent[] = [];
let answer = () => new Response(null, { status: 204 });
let fetched: ReturnType<typeof spyOn<typeof globalThis, "fetch">>;
beforeEach(() => {
	sent.length = 0;
	answer = () => new Response(null, { status: 204 });
	fetched = spyOn(globalThis, "fetch").mockImplementation((async (
		input: string | URL | Request,
		init?: RequestInit,
	) => {
		const headers = new Headers(init?.headers);
		sent.push({
			method: init?.method ?? "GET",
			url: input instanceof Request ? input.url : input.toString(),
			body: typeof init?.body === "string" ? init.body : null,
			type: headers.get("Content-Type"),
		});
		return answer();
	}) as typeof fetch);
});
afterEach(() => fetched.mockRestore());

/** The deletion refused with this answer, as the client reads it. */
async function refusedWith(status: number, body: unknown) {
	answer = () => Response.json(body, { status });
	return deletionRefusal(await deleteAccount("hunter22").catch((error: unknown) => error));
}

describe("deleting the account", () => {
	test("is a DELETE of the user's own, with the password and the statements as JSON", async () => {
		await deleteAccount("hunter22");
		await deleteAccount("hunter22", [{ conversation_id: GROUP, statement: "c2lnbmVk" }]);
		expect(sent).toEqual([
			{
				method: "DELETE",
				url: "https://api.test/api/users/@me",
				body: JSON.stringify({ password: "hunter22", statements: [] }),
				type: "application/json",
			},
			{
				method: "DELETE",
				url: "https://api.test/api/users/@me",
				body: JSON.stringify({ password: "hunter22", statements: [{ conversation_id: GROUP, statement: "c2lnbmVk" }] }),
				type: "application/json",
			},
		]);
	});

	test("reads the Spaces and Teams it owns from the 409 that lists them, an empty list as Go's null too", async () => {
		const owned = await refusedWith(409, {
			error: "delete or transfer the spaces and teams this account owns first",
			spaces: [{ id: SPACE, name: "Book club" }],
			teams: null,
		});
		expect(owned).toEqual({ kind: "owned", spaces: [{ id: SPACE, name: "Book club" }], teams: [] });
		expect(await refusedWith(409, { error: "…", spaces: null, teams: [{ id: TEAM, name: "Bots" }] })).toEqual({
			kind: "owned",
			spaces: [],
			teams: [{ id: TEAM, name: "Bots" }],
		});
	});

	test("reads the groups still without this device's statement from the 409 that names them", async () => {
		const asked = await refusedWith(409, {
			error: "sign a leave statement for each of these groups with this session's device",
			conversations: [GROUP],
		});
		expect(asked).toEqual({ kind: "statements", conversations: [GROUP] });
	});

	test("reads the group that refused its statement (a 400) or holds no leaf of this device (a 403)", async () => {
		for (const [status, error] of [
			[400, "the statement doesn't verify"],
			[403, "this device isn't in the group"],
		] as const) {
			expect(await refusedWith(status, { error, conversation_id: GROUP })).toEqual({
				kind: "group",
				conversationId: GROUP,
			});
		}
	});

	test("reads nothing to ask of any other refusal, or of a 409 that names nothing", async () => {
		expect(await refusedWith(400, { error: "invalid password" })).toBeNull();
		expect(await refusedWith(429, { error: "too many password tries, try again later" })).toBeNull();
		expect(
			await refusedWith(409, { error: "the account's places kept changing while it was being deleted: try again" }),
		).toBeNull();
		expect(await refusedWith(403, { error: "this device isn't on your device list" })).toBeNull();
		expect(await refusedWith(409, { error: "…", spaces: null, teams: null })).toBeNull();
		expect(await refusedWith(409, { error: "…", conversations: null })).toBeNull();
		expect(await refusedWith(409, { error: "…", spaces: [{ id: 7 }], conversations: [7] })).toBeNull();
		expect(deletionRefusal(new TypeError("Failed to fetch"))).toBeNull();
	});
});
