import { beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { get } from "svelte/store";
import type { DirectMessage } from "$lib/api/conversations";
import type { ListCut } from "$lib/stores.svelte";
import { MessageType, type Message } from "$lib/types";

// The stores' module uses $state, which only Svelte's compiler knows: here it's the value itself (as test-gateway.ts).
Object.assign(globalThis, { $state: <T>(value: T) => value });
const { channelMessages, dmMessages, ephemeralMessages, keepEphemeral, newestPage, MESSAGE_PAGE } =
	await import("$lib/stores.svelte");

// #320: the stores of chats' messages keep the lists of some chats at most (#866: 10 across both, where each kept 50).
// They dropped the lists they had seen first, whatever their use: every change marked every list as used, in the order
// the chats came in, so the chat on screen could lose its list.
const message = (id: string): Message => ({
	id,
	content: "",
	type: MessageType.Text,
	author_id: "alice",
	author_name: "alice",
	author_avatar_url: null,
	author_is_bot: false,
	created_at: "",
	updated_at: "",
});
const lists = () => Object.keys(get(channelMessages));
/** A message more in a room's list, adding the list when the room has none. */
const add = (room: string) =>
	channelMessages.update((all) => ({
		...all,
		[room]: [...(all[room] ?? []), message(`${room}-${all[room]?.length ?? 0}`)],
	}));
const fill = () => {
	for (let i = 0; i < 10; i++) add(`room${i}`);
};
const conversations = () => Object.keys(get(dmMessages));
const addConversation = (chat: string) => dmMessages.update((all) => ({ ...all, [chat]: [] as DirectMessage[] }));

beforeEach(() => {
	channelMessages.set({});
	dmMessages.set({});
});

test("past 10 lists, the one changed least recently goes, not the first that came", () => {
	fill();
	add("room0");
	add("room10");
	expect(lists()).toHaveLength(10);
	expect(lists()).toContain("room0");
	expect(lists()).not.toContain("room1");
});

test("a list a view holds stays, however long it goes unchanged", () => {
	fill();
	const release = channelMessages.keep("room0");
	add("room10");
	add("room11");
	expect(lists()).toContain("room0");
	expect(lists()).not.toContain("room1");
	expect(lists()).not.toContain("room2");
	release();
});

test("a view letting go of a list counts as its use", () => {
	fill();
	channelMessages.keep("room0")();
	add("room10");
	expect(lists()).toContain("room0");
	expect(lists()).not.toContain("room1");
});

test("a list taken out of the store isn't counted against the others", () => {
	fill();
	channelMessages.update(({ room0: _gone, ...rest }) => rest);
	add("room10");
	expect(lists()).toHaveLength(10);
	expect(lists()).toContain("room1");
});

// #866: each store kept 50 lists, so the app kept the messages of 100 chats.
test("rooms and conversations count together: the chat used least recently goes, whichever store has it", () => {
	for (let i = 0; i < 5; i++) add(`room${i}`);
	for (let i = 0; i < 5; i++) addConversation(`dm${i}`);
	// A new conversation's list takes the place of the room used least recently.
	addConversation("dm5");
	expect(lists()).toEqual(["room1", "room2", "room3", "room4"]);
	expect(conversations()).toHaveLength(6);
	// A room used again outlives the conversations used before it, and a new room takes the place of the first of them.
	add("room1");
	add("room5");
	expect(lists()).toEqual(["room1", "room3", "room4", "room5"]);
	expect(conversations()).toEqual(["dm0", "dm1", "dm2", "dm3", "dm4", "dm5"]);
	addConversation("dm6");
	expect(lists()).toEqual(["room1", "room4", "room5"]);
	expect(conversations()).toHaveLength(7);
	expect(lists().length + conversations().length).toBe(10);
});

test("a conversation's list a view holds stays too, and the next least used list goes in its place", () => {
	for (let i = 0; i < 10; i++) addConversation(`dm${i}`);
	const release = dmMessages.keep("dm0");
	add("room0");
	expect(conversations()).toContain("dm0");
	expect(conversations()).not.toContain("dm1");
	expect(lists()).toEqual(["room0"]);
	release();
});

test("the views hold the lists they show", () => {
	const source = (file: string) => readFileSync(join(import.meta.dir, "components", file), "utf8");
	// A pane holds its room's list, shown or under the Friends view, which keeps the panes' chats mounted.
	expect(source("PaneView.svelte")).toMatch(
		/const room = heldRoom;\s*if \(!room\) return;\s*const release = channelMessages\.keep\(room\);/,
	);
	// A conversation's view holds its list from its mount to its end.
	const conversation = source("ConversationView.svelte");
	expect(conversation).toContain("const release = dmMessages.keep(convId);");
	expect(conversation).toMatch(/hide\(\);\s*release\(\);/);
});

// #321: the ephemeral messages bots send were kept without a limit, where the API keeps the newest 50 per person and
// bot, for 15 minutes.
test("a room keeps its newest 50 ephemeral messages", () => {
	for (let i = 0; i < 60; i++) keepEphemeral("room", message(`e${i}`));
	const kept = get(ephemeralMessages).room;
	expect(kept).toHaveLength(50);
	expect(kept![0]!.id).toBe("e10");
	expect(kept!.at(-1)?.id).toBe("e59");
	// One replaced (edited by its bot) is still one.
	keepEphemeral("room", { ...message("e30"), content: "edited" });
	expect(get(ephemeralMessages).room).toHaveLength(50);
	expect(get(ephemeralMessages).room![0]!.id).toBe("e10");
});

// #326: a chat's list only grew, older pages as its reader scrolled up and live messages as they came, for every chat
// whether a view showed it or not, and a chat shown again mounted all of it.
describe("a chat's list cut back to its newest page", () => {
	const page = (room: string, from: number, n: number) =>
		Array.from({ length: n }, (_, i) => message(`${room}-${String(from + i).padStart(4, "0")}`));
	const ids = (list: Message[] | undefined) => list?.map((m) => m.id);

	test("keeps the newest page by ID, in the list's order, and every message being sent", () => {
		const sending = { ...message("nonce-1"), nonce: "nonce-1" };
		// Older pages go after the newer ones, as a room's list gets them.
		const list = [...page("r", 200, 50), sending, ...page("r", 100, 100), ...page("r", 0, 100)];
		const kept = newestPage(list);
		expect(kept).toHaveLength(MESSAGE_PAGE + 1);
		expect(ids(kept)).toEqual([...ids(page("r", 200, 50))!, "nonce-1", ...ids(page("r", 150, 50))!]);
		// A page or less stays as it is.
		const short = page("r", 0, MESSAGE_PAGE);
		expect(newestPage(short)).toBe(short);
	});

	test("is cut once it holds more than its caller allows, and every view hears of it", () => {
		channelMessages.set({ r: page("r", 0, 250) });
		const heard: string[] = [];
		const stop = channelMessages.onTrim((chat) => heard.push(chat));
		expect(channelMessages.trim("r", 300)).toBe(false);
		expect(channelMessages.trim("r", 200)).toBe(true);
		stop();
		expect(ids(get(channelMessages).r)).toEqual(ids(page("r", 150, 100)));
		expect(heard).toEqual(["r"]);
		// Nothing to cut: no list.
		expect(channelMessages.trim("nowhere", 0)).toBe(false);
	});

	test("isn't cut while a view other than the asking one holds it", () => {
		channelMessages.set({ r: page("r", 0, 250) });
		const mine = channelMessages.keep("r");
		const other = channelMessages.keep("r");
		expect(channelMessages.trim("r", MESSAGE_PAGE)).toBe(false);
		other();
		expect(channelMessages.trim("r", MESSAGE_PAGE)).toBe(true);
		mine();
	});

	test("says whether a view holds a chat, before its list is there too", () => {
		expect(channelMessages.holds("r")).toBe(false);
		const release = channelMessages.keep("r");
		expect(channelMessages.holds("r")).toBe(true);
		release();
		expect(channelMessages.holds("r")).toBe(false);
	});

	test("one no view holds goes once a page of messages came after its view let go of it", () => {
		channelMessages.set({ r: page("r", 0, 50), held: page("held", 0, 50) });
		channelMessages.keep("r")();
		const stillHeld = channelMessages.keep("held");
		const arrive = (chat: string, n: number) =>
			channelMessages.update((all) => ({
				...all,
				[chat]: [...all[chat]!, ...page(chat, 1000 + all[chat]!.length, n)],
			}));
		arrive("r", MESSAGE_PAGE);
		expect(get(channelMessages).r).toHaveLength(50 + MESSAGE_PAGE);
		arrive("r", 1);
		expect(get(channelMessages).r).toBeUndefined();
		// One a view holds keeps them, as its view shows them.
		arrive("held", 3 * MESSAGE_PAGE);
		expect(get(channelMessages).held).toHaveLength(50 + 3 * MESSAGE_PAGE);
		stillHeld();
	});

	test("the conversations' lists the same way", () => {
		const dm = (id: string): DirectMessage => ({
			id,
			conversation_id: "dm",
			author_id: "alice",
			content: "",
			type: MessageType.Text,
			created_at: "",
			updated_at: "",
		});
		dmMessages.set({ dm: Array.from({ length: 150 }, (_, i) => dm(`dm-${String(i).padStart(4, "0")}`)) });
		expect(dmMessages.trim("dm", MESSAGE_PAGE)).toBe(true);
		expect(get(dmMessages).dm![0]!.id).toBe("dm-0050");
	});
});

// #865: a chat's list kept every message its reader had scrolled through, however far they went from them.
describe("a chat's list cut to the window its reader rests on", () => {
	const page = (room: string, from: number, n: number) =>
		Array.from({ length: n }, (_, i) => message(`${room}-${String(from + i).padStart(4, "0")}`));
	const ids = (list: Message[] | undefined) => list?.map((m) => m.id);
	const sending = { ...message("nonce-1"), nonce: "nonce-1" };

	test("keeps the messages between the window's ends and every one being sent, and says what went", () => {
		channelMessages.set({ r: [...page("r", 0, 300), sending] });
		const heard: [string, ListCut][] = [];
		const stop = channelMessages.onTrim((chat, cut) => heard.push([chat, cut]));
		expect(channelMessages.cut("r", "r-0100", "r-0150")).toBe(true);
		stop();
		expect(ids(get(channelMessages).r)).toEqual([...ids(page("r", 100, 51))!, "nonce-1"]);
		// Older ones to load above, and newer ones below the newest kept.
		expect(heard).toEqual([["r", { older: true, newestKept: "r-0150" }]]);
	});

	test("older ones alone, or newer ones alone", () => {
		channelMessages.set({ r: page("r", 0, 300) });
		const heard: ListCut[] = [];
		const stop = channelMessages.onTrim((_, cut) => heard.push(cut));
		expect(channelMessages.cut("r", "r-0200", null)).toBe(true);
		expect(channelMessages.cut("r", null, "r-0250")).toBe(true);
		stop();
		expect(ids(get(channelMessages).r)).toEqual(ids(page("r", 200, 51)));
		expect(heard).toEqual([
			{ older: true, newestKept: null },
			{ older: false, newestKept: "r-0250" },
		]);
	});

	test("nothing when nothing would go, there's no list, or a view other than the asking one holds it", () => {
		channelMessages.set({ r: page("r", 0, 10) });
		expect(channelMessages.cut("r", "r-0000", "r-0009")).toBe(false);
		expect(channelMessages.cut("nowhere", "a", "b")).toBe(false);
		const mine = channelMessages.keep("r");
		const other = channelMessages.keep("r");
		expect(channelMessages.cut("r", "r-0005", null)).toBe(false);
		other();
		expect(channelMessages.cut("r", "r-0005", null)).toBe(true);
		mine();
		expect(ids(get(channelMessages).r)).toEqual(ids(page("r", 5, 5)));
	});

	test("never newer ones without a message of its own left to load them after", () => {
		channelMessages.set({ r: [...page("r", 0, 10), sending] });
		expect(channelMessages.cut("r", "r-0005", "r-0003")).toBe(false);
		expect(get(channelMessages).r).toHaveLength(11);
	});

	test("the conversations' lists the same way", () => {
		const dm = (id: string): DirectMessage => ({
			id,
			conversation_id: "dm",
			author_id: "alice",
			content: "",
			type: MessageType.Text,
			created_at: "",
			updated_at: "",
		});
		dmMessages.set({ dm: Array.from({ length: 150 }, (_, i) => dm(`dm-${String(i).padStart(4, "0")}`)) });
		expect(dmMessages.cut("dm", "dm-0100", null)).toBe(true);
		expect(get(dmMessages).dm![0]!.id).toBe("dm-0100");
	});
});
