import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { transferTeamOwnership, type Team } from "$lib/api/developer";

const TEAM = "01920000-0000-7000-8000-0000000007e0";
const CAROL = "01920000-0000-7000-8000-00000000ca01";
const team: Team = {
	id: TEAM,
	name: "Bots",
	owner_id: CAROL,
	created_at: "2026-11-01T00:00:00Z",
	updated_at: "2026-11-29T00:00:00Z",
};

// What the client sends: each request's method, URL, body and Content-Type. Each answers as the API does (`answer`).
// Only while a test of this file runs (#166).
interface Sent {
	method: string;
	url: string;
	body: string | null;
	type: string | null;
}
const sent: Sent[] = [];
let answer = () => Response.json(team);
let fetched: ReturnType<typeof spyOn<typeof globalThis, "fetch">>;
beforeEach(() => {
	sent.length = 0;
	answer = () => Response.json(team);
	fetched = spyOn(globalThis, "fetch").mockImplementation((async (
		input: string | URL | Request,
		init?: RequestInit,
	) => {
		sent.push({
			method: init?.method ?? "GET",
			url: input instanceof Request ? input.url : input.toString(),
			body: typeof init?.body === "string" ? init.body : null,
			type: new Headers(init?.headers).get("Content-Type"),
		});
		return answer();
	}) as typeof fetch);
});
afterEach(() => fetched.mockRestore());

// #680: its owner hands a team on to one of its members, by their user ID.
test("a team's transfer puts its new owner's user ID, as JSON, and gives the team as saved", async () => {
	expect(await transferTeamOwnership(TEAM, CAROL)).toEqual(team);
	expect(sent).toEqual([
		{
			method: "PUT",
			url: `https://api.test/api/users/@me/teams/${TEAM}/owner`,
			body: JSON.stringify({ user_id: CAROL }),
			type: "application/json",
		},
	]);
});

test("refused, fails with the API's answer: a member who hasn't verified their email can't own it", async () => {
	answer = () => Response.json({ error: "the new owner must verify their email first" }, { status: 400 });
	const refused = await transferTeamOwnership(TEAM, CAROL).catch((err) => err);
	expect(refused.response.status).toBe(400);
	expect(refused.response.data).toEqual({ error: "the new owner must verify their email first" });
});
