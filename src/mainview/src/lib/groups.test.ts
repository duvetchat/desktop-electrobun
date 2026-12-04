import { describe, expect, test } from "bun:test";
import { groupActions, newConversation, pickFriend, startsDirectMessage, type NewConversation } from "$lib/groups";
import { t } from "$lib/i18n";

const ME = "01920000-0000-7000-8000-00000000b0b0";
const THEM = "01920000-0000-7000-8000-00000000a11c";
const OTHER = "01920000-0000-7000-8000-0000000000c3";

describe("groupActions", () => {
	test("a group's owner renames it and leaves it", () => {
		expect(groupActions({ type: 2, owner_id: ME }, ME)).toEqual({ rename: true, leave: true });
	});

	test("any other member only leaves it", () => {
		expect(groupActions({ type: 2, owner_id: THEM }, ME)).toEqual({ rename: false, leave: true });
	});

	test("a DM offers neither, whoever opened it: its owner_id is just that", () => {
		expect(groupActions({ type: 1, owner_id: ME }, ME)).toEqual({ rename: false, leave: false });
		expect(groupActions({ type: 1, owner_id: THEM }, ME)).toEqual({ rename: false, leave: false });
	});

	test("before the user is known, nobody owns a thing", () => {
		expect(groupActions({ type: 2, owner_id: ME }, undefined)).toEqual({ rename: false, leave: true });
	});
});

describe("newConversation", () => {
	test("one friend picked is the DM with them, with or without a name", () => {
		expect(newConversation([THEM], "")).toEqual({ kind: "dm", userId: THEM });
		expect(newConversation(new Set([THEM]), "Just us")).toEqual({ kind: "dm", userId: THEM });
	});

	test("two friends or more are a group, under the name typed", () => {
		expect(newConversation(new Set([THEM, OTHER]), "  Best friends ")).toEqual({
			kind: "group",
			name: "Best friends",
			userIds: [THEM, OTHER],
		});
	});

	// A refusal's words, as the dialog draws them from its key.
	const refusal = (plan: NewConversation) => (plan.kind === "refused" ? t(plan.why) : plan.kind);

	test("a group needs its name", () => {
		expect(refusal(newConversation([THEM, OTHER], "   "))).toBe("Enter a group name");
	});

	test("a group has 20 members at most, its owner among them: refused before anything is asked", () => {
		const picked = (count: number) => Array.from({ length: count }, (_, n) => `friend-${n}`);
		expect(newConversation(picked(19), "Twenty")).toEqual({ kind: "group", name: "Twenty", userIds: picked(19) });
		expect(newConversation(picked(20), "Twenty-one")).toEqual({ kind: "refused", why: "e2e_group_full" });
		expect(refusal(newConversation(picked(20), "Twenty-one"))).toBe("A group can have 20 members at most.");
	});

	test("nobody picked is nothing to open, whatever name was typed", () => {
		expect(refusal(newConversation([], "Best friends"))).toBe("Add at least one friend to the group");
	});

	// #771: opened for a chat (the Create chooser's Chat), the dialog asks for a friend to chat with, not for a group's.
	test("nobody picked for a chat is refused in a chat's words", () => {
		expect(refusal(newConversation([], "", "chat"))).toBe("Pick a friend to chat with");
		expect(newConversation([THEM], "", "chat")).toEqual({ kind: "dm", userId: THEM });
	});
});

// #771: the Create chooser opens the new group dialog for a chat or for a group. A chat is a direct message: one friend,
// the one pressed last. A group's friends add up, as they always did.
describe("pickFriend", () => {
	test("for a group, a press adds a friend, and a second press takes them away", () => {
		const one = pickFriend(new Set(), THEM, "group");
		const two = pickFriend(one, OTHER, "group");
		expect([...two]).toEqual([THEM, OTHER]);
		expect([...pickFriend(two, THEM, "group")]).toEqual([OTHER]);
	});

	test("for a chat, a press picks that friend alone, and a second press picks nobody", () => {
		const one = pickFriend(new Set(), THEM, "chat");
		expect([...one]).toEqual([THEM]);
		expect([...pickFriend(one, OTHER, "chat")]).toEqual([OTHER]);
		expect(pickFriend(one, THEM, "chat").size).toBe(0);
	});

	test("leaves the friends it was given as they were", () => {
		const picked = new Set([THEM]);
		pickFriend(picked, OTHER, "group");
		pickFriend(picked, OTHER, "chat");
		expect([...picked]).toEqual([THEM]);
	});
});

describe("startsDirectMessage", () => {
	test("a chat always does, a group while one friend is picked", () => {
		expect([0, 1, 2].map((picked) => startsDirectMessage("chat", picked))).toEqual([true, true, true]);
		expect([0, 1, 2].map((picked) => startsDirectMessage("group", picked))).toEqual([false, true, false]);
	});
});
