import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { getSpaceMembers, transferSpaceOwnership, updateSpace } from "$lib/api/spaces";

// What the client sends: JSON through fetch, a form through XMLHttpRequest (Bun has none, this one stands in for the
// webview's). Only while a test of this file runs (#166).
const jsonBodies: unknown[] = [];
const forms: FormData[] = [];
class FakeXHR {
	status = 0;
	statusText = "";
	response: ArrayBuffer | null = null;
	upload = { onprogress: null, onload: null };
	onload: (() => void) | null = null;
	open() {}
	setRequestHeader() {}
	getAllResponseHeaders() {
		return "content-type: application/json\r\n";
	}
	send(body: FormData) {
		forms.push(body);
		queueMicrotask(() => {
			this.status = 200;
			this.response = new TextEncoder().encode("{}").buffer;
			this.onload?.();
		});
	}
	abort() {}
}
let fetched: ReturnType<typeof spyOn<typeof globalThis, "fetch">>;
beforeEach(() => {
	jsonBodies.length = 0;
	forms.length = 0;
	Object.assign(globalThis, { XMLHttpRequest: FakeXHR });
	fetched = spyOn(globalThis, "fetch").mockImplementation((async (
		_input: string | URL | Request,
		init?: RequestInit,
	) => {
		const body = init?.body;
		jsonBodies.push(typeof body === "string" ? JSON.parse(body) : body);
		return Response.json({});
	}) as typeof fetch);
});
afterEach(() => {
	fetched.mockRestore();
	delete (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest;
});

const SPACE = "01920000-0000-7000-8000-0000000000a1";

// What a Space notifies its members of until they choose: every message (0) or only mentions (1), set by its owner and
// its Administrators with the rest of its overview.
test("a Space's default notifications go in its JSON", async () => {
	await updateSpace(SPACE, { default_notifications: 0 });
	expect(jsonBodies).toEqual([{ default_notifications: 0 }]);
});

test("and in the form that carries a new icon", async () => {
	await updateSpace(SPACE, { icon: new File([new Uint8Array(4)], "icon.png"), default_notifications: 0 });
	expect(forms).toHaveLength(1);
	expect(forms[0]!.get("default_notifications")).toBe("0");
});

// #698: a save that also changes an image goes as a form, where a cleared description or locale is an empty field (the
// API clears it), and one the save doesn't touch isn't there (the API keeps it).
test("its form sends a cleared description or locale empty, and leaves out one the save doesn't touch", async () => {
	const icon = new File([new Uint8Array(4)], "icon.png");
	await updateSpace(SPACE, { icon, description: null, locale: null });
	await updateSpace(SPACE, { icon, name: "Harbour" });
	await updateSpace(SPACE, { icon, description: "Boats", locale: "en-GB" });
	expect(forms).toHaveLength(3);
	expect([forms[0]!.get("description"), forms[0]!.get("locale")]).toEqual(["", ""]);
	expect([forms[1]!.has("description"), forms[1]!.has("locale")]).toEqual([false, false]);
	expect([forms[2]!.get("description"), forms[2]!.get("locale")]).toEqual(["Boats", "en-GB"]);
});

// #380: a Space's settings load its every page of members. The API gives 100 a page at most (GetSpaceMembersForUser),
// half the requests of the 50 it gives by default.
test("a page of a Space's members asks for as many as the API gives", async () => {
	await getSpaceMembers(SPACE, { id: "01920000-0000-7000-8000-0000000000e1", pos: 3 });
	const url = new URL(String(fetched.mock.calls[0]![0]));
	expect(url.pathname).toBe(`/api/spaces/${SPACE}/members`);
	expect(url.searchParams.get("count")).toBe("100");
	expect(url.searchParams.get("after_id")).toBe("01920000-0000-7000-8000-0000000000e1");
	expect(url.searchParams.get("after_pos")).toBe("3");
});

// #680: its owner hands a Space on to one of its members, by their user ID, and gets the Space as saved.
test("a Space's transfer puts its new owner's user ID, as JSON, and gives the Space as saved", async () => {
	const owner = "01920000-0000-7000-8000-0000000000b2";
	fetched.mockImplementationOnce((async (_input: string | URL | Request) =>
		Response.json({ id: SPACE, owner_id: owner })) as typeof fetch);
	expect(await transferSpaceOwnership(SPACE, owner)).toMatchObject({ id: SPACE, owner_id: owner });
	const [input, init] = fetched.mock.calls[0]!;
	expect([init?.method, input instanceof Request ? input.url : input.toString(), init?.body]).toEqual([
		"PUT",
		`https://api.test/api/spaces/${SPACE}/owner`,
		JSON.stringify({ user_id: owner }),
	]);
});
