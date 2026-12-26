import { afterAll, beforeAll, describe, expect, jest, spyOn, test } from "bun:test";
import { get } from "svelte/store";
import type { Conversation, DirectMessage } from "$lib/api/conversations";
import { openGateway, type TestGateway } from "$lib/api/ws/test-gateway";
import { callHistory } from "$lib/call-history";
import { changeDraft, chatDrafts, draftOf, putBack } from "$lib/drafts";
import { keepList, listSession, takeList } from "$lib/jumps";
import { onReactionChange, type ReactionChange } from "$lib/reactions";
import { notificationLevels } from "$lib/notification-levels";
import { MessageType, type GatewaySpace, type Message } from "$lib/types";
import { TYPING_TIMEOUT } from "$lib/typing";
import { sentBeforeCancel } from "$lib/uploads";

// A message that notifies plays its sound through an <audio>, which Bun has none of.
Object.assign(globalThis, {
	Audio: class {
		volume = 1;
		currentTime = 0;
		play() {
			return Promise.resolve();
		}
	},
});

const stores = await import("$lib/stores.svelte");
const { toastStore } = await import("$lib/stores/toast.svelte");
const { takeCameraAfterMove } = await import("$lib/api/ws/connection");

const ME = "01920000-0000-7000-8000-00000000b0b0";
const ALICE = "01920000-0000-7000-8000-00000000a11c";
const message = (n: number) => `01a15f8c-${String(n).padStart(4, "0")}-7000-8000-000000000000`;
const conversation = (n: number) => `01a15f8c-0000-7000-8000-${String(n).padStart(12, "0")}`;
const roomMessage = (id: string): Message => ({
	id,
	content: "the message",
	type: MessageType.Text,
	author_id: ALICE,
	author_name: "alice",
	author_avatar_url: null,
	author_is_bot: false,
	created_at: "",
	updated_at: "",
});

let gateway: TestGateway;

function deliver(type: string, data: unknown) {
	gateway.receive(type, data);
}

function ready(fields: Record<string, unknown>) {
	deliver("READY", { user: { id: ME, username: "me" }, sessionToken: "session", guild_ids: [], ...fields });
}

/** A call's notice in a conversation, of a call the user was in: its ID is minted as the call ends. */
function callNotice(id: string, conversationId: string) {
	deliver("DM_MESSAGE_CREATE", {
		id,
		conversation_id: conversationId,
		author_id: ALICE,
		content: "",
		type: 3,
		call: {
			participants: [ALICE, ME],
			started_at: "2026-11-01T12:00:00Z",
			ended_at: "2026-11-01T12:05:00Z",
		},
		created_at: "2026-11-01T12:05:00Z",
		updated_at: "2026-11-01T12:05:00Z",
	});
}

const fetchSpy = spyOn(globalThis, "fetch");

beforeAll(async () => {
	fetchSpy.mockImplementation((async (_input: string | URL | Request) => Response.json([])) as typeof fetch);
	localStorage.setItem("duvet_session_token", "access");
	gateway = await openGateway();
});

afterAll(() => {
	gateway.close();
	fetchSpy.mockRestore();
});

describe("who shows as typing outside the open chat", () => {
	const shown = (chatId: string) => (get(stores.typingNow)[chatId] ?? []).map((u) => u.user_id);
	const notice = (chatId: string, userId: string) => ({ room_id: chatId, user_id: userId, username: "someone" });

	test("anyone in any chat, a room or a conversation, once a TYPING or a RECORDING comes", () => {
		const unsubscribe = stores.typingNow.subscribe(() => {});
		const room = conversation(20);
		const conv = conversation(21);
		deliver("TYPING", notice(room, ALICE));
		deliver("DM_RECORDING", { conversation_id: conv, user_id: ALICE, username: "alice" });
		expect(shown(room)).toEqual([ALICE]);
		expect(shown(conv)).toEqual([ALICE]);
		expect(get(stores.typingNow)[conv]?.[0]?.recording).toBe(true);
		unsubscribe();
	});

	test("not the user, whose own typing the chat also notes", () => {
		const unsubscribe = stores.typingNow.subscribe(() => {});
		const room = conversation(22);
		ready({});
		stores.typingUsers.update((all) => ({
			...all,
			[room]: [{ user_id: ME, username: "me", alias: null, avatar: null, timestamp: Date.now() }],
		}));
		expect(shown(room)).toEqual([]);
		unsubscribe();
	});

	test("until they send their message", () => {
		const unsubscribe = stores.typingNow.subscribe(() => {});
		const room = conversation(23);
		const conv = conversation(24);
		deliver("TYPING", notice(room, ALICE));
		deliver("DM_TYPING", { conversation_id: conv, user_id: ALICE, username: "alice" });
		deliver("MESSAGE_CREATE", { id: message(1), room_id: room, author_id: ALICE, content: "hi" });
		deliver("DM_MESSAGE_CREATE", { id: message(1), conversation_id: conv, author_id: ALICE, content: "hi" });
		expect(shown(room)).toEqual([]);
		expect(shown(conv)).toEqual([]);
		unsubscribe();
	});

	test("or until their notice gets old, with nothing after it", () => {
		jest.useFakeTimers();
		const unsubscribe = stores.typingNow.subscribe(() => {});
		try {
			const room = conversation(25);
			deliver("TYPING", notice(room, ALICE));
			jest.advanceTimersByTime(TYPING_TIMEOUT - 1);
			expect(shown(room)).toEqual([ALICE]);
			jest.advanceTimersByTime(1);
			expect(shown(room)).toEqual([]);
		} finally {
			unsubscribe();
			jest.useRealTimers();
		}
	});
});

// The user's own typing shows on their own row of the members column, and nowhere else (ownTyping, which only MemberList
// reads).
describe("the user's own typing", () => {
	const own = (chatId: string) => get(stores.ownTyping)[chatId];

	test("shows as they type or record, kept apart from the notices the rows, tabs and chat show", () => {
		const unsubscribe = stores.typingNow.subscribe(() => {});
		ready({});
		const room = conversation(26);
		stores.noteOwnTyping(room, false);
		expect(own(room)).toBe(false);
		stores.noteOwnTyping(room, true);
		expect(own(room)).toBe(true);
		expect(get(stores.typingUsers)[room]).toBeUndefined();
		expect(get(stores.typingNow)[room]).toBeUndefined();
		stores.endOwnTyping(room);
		expect(own(room)).toBeUndefined();
		unsubscribe();
	});

	test("until TYPING_TIMEOUT after their last key", () => {
		jest.useFakeTimers();
		try {
			const room = conversation(27);
			stores.noteOwnTyping(room, false);
			jest.advanceTimersByTime(TYPING_TIMEOUT - 1);
			stores.noteOwnTyping(room, false);
			jest.advanceTimersByTime(TYPING_TIMEOUT - 1);
			expect(own(room)).toBe(false);
			jest.advanceTimersByTime(1);
			expect(own(room)).toBeUndefined();
		} finally {
			jest.useRealTimers();
		}
	});

	test("or until their own message comes, in a room or a conversation", () => {
		ready({});
		const room = conversation(28);
		const conv = conversation(29);
		stores.noteOwnTyping(room, false);
		stores.noteOwnTyping(conv, true);
		deliver("MESSAGE_CREATE", { id: message(70), room_id: room, author_id: ALICE, content: "hi" });
		deliver("DM_MESSAGE_CREATE", { id: message(71), conversation_id: conv, author_id: ALICE, content: "hi" });
		expect(own(room)).toBe(false);
		expect(own(conv)).toBe(true);
		deliver("MESSAGE_CREATE", { id: message(72), room_id: room, author_id: ME, content: "mine" });
		deliver("DM_MESSAGE_CREATE", { id: message(73), conversation_id: conv, author_id: ME, content: "mine" });
		expect(own(room)).toBeUndefined();
		expect(own(conv)).toBeUndefined();
	});
});

// A reaction event changes the message in the list that has it, a room's or a conversation's, and reaches what shows a
// message those lists don't keep (a pin, a search result, who reacted), which has its own copy to change.
describe("a reaction that comes", () => {
	const thumbs = (users: string[]) => ({ emoji_name: "👍", emoji_id: null, count: users.length, users });

	test("in a room, changes the message in its list, and reaches what hears them", () => {
		const room = conversation(30);
		stores.channelMessages.update((all) => ({
			...all,
			[room]: [{ ...roomMessage(message(40)), reactions: [thumbs([ALICE])] }],
		}));
		const heard: ReactionChange[] = [];
		const stop = onReactionChange((change) => heard.push(change));
		deliver("REACTION_ADD", { message_id: message(40), user_id: ME, emoji_name: "👍", emoji_id: null });
		deliver("REACTION_REMOVE", { message_id: message(40), user_id: ALICE, emoji_name: "👍" });
		stop();
		expect(get(stores.channelMessages)[room]![0]!.reactions).toEqual([thumbs([ME])]);
		expect(heard.map((c) => [c.message_id, c.user_id, c.emoji_name, c.added])).toEqual([
			[message(40), ME, "👍", true],
			[message(40), ALICE, "👍", false],
		]);
	});

	test("in a conversation, and for a message no list has, which only what hears them can show", () => {
		const conv = conversation(31);
		stores.dmMessages.update((all) => ({
			...all,
			[conv]: [
				{
					id: message(41),
					conversation_id: conv,
					author_id: ALICE,
					content: "hi",
					type: MessageType.Text,
					created_at: "",
					updated_at: "",
				},
			],
		}));
		const heard: ReactionChange[] = [];
		const stop = onReactionChange((change) => heard.push(change));
		deliver("DM_REACTION_ADD", { message_id: message(41), user_id: ALICE, emoji_name: "👍" });
		deliver("DM_REACTION_ADD", { message_id: message(42), user_id: ALICE, emoji_name: "🎉" });
		stop();
		expect(get(stores.dmMessages)[conv]![0]!.reactions).toEqual([thumbs([ALICE])]);
		expect(heard.map((c) => c.message_id)).toEqual([message(41), message(42)]);
	});
});

describe("the message a draft replies to is deleted", () => {
	test("in a room, the draft goes on as no reply", () => {
		const room = conversation(10);
		changeDraft(room, { text: "hello", replyTo: roomMessage(message(1)) });
		deliver("MESSAGE_DELETE", { id: message(2), room_id: room });
		expect(draftOf(get(chatDrafts), room).replyTo).not.toBeNull();
		deliver("MESSAGE_DELETE", { id: message(1), room_id: room });
		expect(draftOf(get(chatDrafts), room)).toMatchObject({ text: "hello", replyTo: null });
	});

	test("in a conversation too", () => {
		const conv = conversation(11);
		changeDraft(conv, { replyTo: roomMessage(message(1)) });
		deliver("DM_MESSAGE_DELETE", { id: message(1), conversation_id: conv });
		expect(draftOf(get(chatDrafts), conv).replyTo).toBeNull();
	});
});

// A message this window cancelled, which the API posted all the same (#211): its whole body was in as the client gave
// up. Its create event takes out of the draft what the Cancel put back, and a notice says so.
describe("a cancelled message that the API posts all the same", () => {
	const photo = new File(["png"], "photo.png", { type: "image/png" });
	const sent = { text: "fix this", files: [photo], replyTo: null, replyMention: true };
	const notices = () => toastStore.items.filter((t) => t.message === sentBeforeCancel()).length;
	const emptied = { text: "", files: [], replyTo: null, replyMention: true };

	test("in a room, leaves the draft as it was before the Cancel, says so, and shows as sent", () => {
		ready({});
		const room = conversation(40);
		const before = notices();
		putBack(room, "nonce-40", sent);
		// The room's pane shows it, as it did the Cancel.
		const release = stores.channelMessages.keep(room);
		deliver("MESSAGE_CREATE", {
			id: message(60),
			room_id: room,
			author_id: ME,
			content: "fix this",
			nonce: "nonce-40",
		});
		expect(draftOf(get(chatDrafts), room)).toEqual(emptied);
		expect(notices()).toBe(before + 1);
		expect(get(stores.channelMessages)[room]!.map((m) => m.id)).toEqual([message(60)]);
		release();
	});

	test("in a conversation too", () => {
		ready({});
		const conv = conversation(41);
		const before = notices();
		putBack(conv, "nonce-41", sent);
		deliver("DM_MESSAGE_CREATE", {
			id: message(61),
			conversation_id: conv,
			author_id: ME,
			content: "fix this",
			nonce: "nonce-41",
		});
		expect(draftOf(get(chatDrafts), conv)).toEqual(emptied);
		expect(notices()).toBe(before + 1);
	});

	test("not for someone else's message with that nonce", () => {
		ready({});
		const room = conversation(42);
		const before = notices();
		putBack(room, "nonce-42", sent);
		deliver("MESSAGE_CREATE", {
			id: message(62),
			room_id: room,
			author_id: ALICE,
			content: "fix this",
			nonce: "nonce-42",
		});
		expect(draftOf(get(chatDrafts), room)).toMatchObject({ text: "fix this", files: [photo] });
		expect(notices()).toBe(before);
	});
});

describe("a seen call's notice that comes late", () => {
	test("leaves a conversation unread for a newer message READY names, which never loaded", () => {
		const conv = conversation(1);
		ready({ unread_convs: [conv], last_read_convs: { [conv]: message(10) }, last_msg_convs: { [conv]: message(30) } });
		expect(get(stores.dmMessages)[conv]).toBeUndefined();
		callNotice(message(20), conv);
		expect(get(stores.unreadConversations).has(conv)).toBe(true);
		expect(get(stores.lastReadConvs)?.[conv]).toBe(message(20));
	});

	test("leaves it read when READY names the notice itself", () => {
		const conv = conversation(2);
		ready({ unread_convs: [conv], last_read_convs: { [conv]: message(10) }, last_msg_convs: { [conv]: message(20) } });
		callNotice(message(20), conv);
		expect(get(stores.unreadConversations).has(conv)).toBe(false);
	});

	test("goes by the loaded messages without an entry: an older gateway's READY, or a key past its 90 days", () => {
		const conv = conversation(3);
		ready({ unread_convs: [conv], last_read_convs: { [conv]: message(10) } });
		callNotice(message(20), conv);
		expect(get(stores.unreadConversations).has(conv)).toBe(false);

		const loaded = conversation(4);
		ready({ unread_convs: [loaded], last_read_convs: { [loaded]: message(10) } });
		stores.dmMessages.update((all) => ({
			...all,
			[loaded]: [
				{
					id: message(30),
					conversation_id: loaded,
					author_id: ALICE,
					content: "newer",
					type: MessageType.Text,
					created_at: "",
					updated_at: "",
				},
			],
		}));
		callNotice(message(20), loaded);
		expect(get(stores.unreadConversations).has(loaded)).toBe(true);
	});
});

// The API reads a message for its author (api#473): one of the user's own that comes from another of their devices leaves
// its chat read, as the API has it, never unread.
describe("the user's own message, from another of their devices", () => {
	test("leaves its room read up to it, its mentions with it", () => {
		const room = conversation(80);
		ready({ unread_rooms: [room], last_read_rooms: { [room]: message(10) }, last_msg_rooms: { [room]: message(20) } });
		stores.mentionCounts.set({ [room]: 2 });
		deliver("MESSAGE_CREATE", { id: message(30), room_id: room, author_id: ME, content: "mine" });
		expect(get(stores.unreadChannels).has(room)).toBe(false);
		expect(get(stores.lastReadRooms)[room]).toBe(message(30));
		expect(get(stores.mentionCounts)[room]).toBeUndefined();
	});

	test("but for a newer message known there: one whose files took their time comes after newer ones", () => {
		const room = conversation(81);
		ready({ unread_rooms: [room], last_read_rooms: { [room]: message(10) }, last_msg_rooms: { [room]: message(40) } });
		deliver("MESSAGE_CREATE", { id: message(30), room_id: room, author_id: ME, content: "mine" });
		expect(get(stores.unreadChannels).has(room)).toBe(true);
		expect(get(stores.lastReadRooms)[room]).toBe(message(30));
	});

	test("leaves its conversation read up to it too", () => {
		const conv = conversation(82);
		ready({ unread_convs: [conv], last_read_convs: { [conv]: message(10) }, last_msg_convs: { [conv]: message(20) } });
		stores.mentionCounts.set({ [conv]: 1 });
		deliver("DM_MESSAGE_CREATE", { id: message(30), conversation_id: conv, author_id: ME, content: "" });
		expect(get(stores.unreadConversations).has(conv)).toBe(false);
		expect(get(stores.lastReadConvs)?.[conv]).toBe(message(30));
		expect(get(stores.mentionCounts)[conv]).toBeUndefined();
	});

	test("while someone else's makes the chat unread", () => {
		const room = conversation(83);
		const conv = conversation(84);
		ready({ last_read_rooms: { [room]: message(10) }, last_read_convs: { [conv]: message(10) } });
		deliver("MESSAGE_CREATE", { id: message(30), room_id: room, author_id: ALICE, content: "hi" });
		deliver("DM_MESSAGE_CREATE", { id: message(31), conversation_id: conv, author_id: ALICE, content: "hi" });
		expect(get(stores.unreadChannels).has(room)).toBe(true);
		expect(get(stores.unreadConversations).has(conv)).toBe(true);
	});
});

// The Calls tab's list (#196), which the gateway's events keep current once it's loaded.
describe("the call history", () => {
	const calls = () => get(callHistory)?.calls.map((c) => c.id) ?? null;
	const loaded = (conversationId: string) =>
		callHistory.set({
			calls: [
				{
					id: message(5),
					conversation_id: conversationId,
					author_id: ALICE,
					content: null,
					type: MessageType.Call,
					created_at: "",
					updated_at: "",
					call: { participants: [ALICE], started_at: "2026-11-01T11:00:00Z", ended_at: "2026-11-01T11:00:30Z" },
				},
			],
			before: message(5),
			more: false,
		});

	test("takes a call notice that comes on top, and no other message", () => {
		const conv = conversation(20);
		loaded(conv);
		callNotice(message(40), conv);
		deliver("DM_MESSAGE_CREATE", {
			id: message(41),
			conversation_id: conv,
			author_id: ALICE,
			content: "hi",
			type: MessageType.Text,
			created_at: "",
			updated_at: "",
		});
		expect(calls()).toEqual([message(40), message(5)]);
	});

	test("loses a notice that's deleted", () => {
		const conv = conversation(21);
		loaded(conv);
		deliver("DM_MESSAGE_DELETE", { id: message(5), conversation_id: conv });
		expect(calls()).toEqual([]);
	});

	test("loses the calls of a conversation the user is no longer in", () => {
		const conv = conversation(22);
		loaded(conv);
		callNotice(message(40), conversation(23));
		deliver("CONVERSATION_MEMBER_REMOVE", { conversation_id: conv, user_id: ME });
		expect(calls()).toEqual([message(40)]);
	});

	test("is forgotten by a new session, whose events of the time away never came", () => {
		loaded(conversation(24));
		ready({});
		expect(get(callHistory)).toBeNull();
		callNotice(message(40), conversation(24));
		expect(get(callHistory)).toBeNull();
	});
});

describe("a conversation's list kept for its next view", () => {
	const list = [{ id: message(1) }, { id: message(2) }];

	test("is forgotten by a new session, whose events of the time away never came", () => {
		keepList(conversation(30), list, true, listSession());
		ready({});
		expect(takeList(conversation(30), list)).toBeNull();
	});

	test("is forgotten for a conversation the user is no longer in, whose messages no longer reach them", () => {
		ready({});
		keepList(conversation(31), list, true, listSession());
		keepList(conversation(32), list, true, listSession());
		deliver("CONVERSATION_MEMBER_REMOVE", { conversation_id: conversation(31), user_id: ME });
		expect(takeList(conversation(31), list)).toBeNull();
		expect(takeList(conversation(32), list)).toEqual({ hasMore: true });
	});
});

describe("notification levels", () => {
	const SPACE = "01a15f8c-0000-7000-8000-0000000000aa";
	const ROOM = "01a15f8c-0000-7000-8000-0000000000bb";
	async function eventually(check: () => boolean) {
		for (let i = 0; i < 200 && !check(); i++) await Bun.sleep(5);
		return check();
	}

	test("READY fetches the user's levels, and NOTIFICATION_SETTINGS_UPDATE keeps them current", async () => {
		fetchSpy.mockImplementation((async (input: string | URL | Request) => {
			const url = input instanceof Request ? input.url : String(input);
			return Response.json(
				url.endsWith("/api/users/@me/notification-settings") ? [{ target_id: ROOM, target_type: 1, level: 2 }] : [],
			);
		}) as typeof fetch);
		try {
			ready({});
			expect(await eventually(() => get(notificationLevels)[ROOM] === 2)).toBe(true);
			deliver("NOTIFICATION_SETTINGS_UPDATE", { target_id: SPACE, target_type: 0, level: 0 });
			deliver("NOTIFICATION_SETTINGS_UPDATE", { target_id: ROOM, target_type: 1, level: null });
			expect(get(notificationLevels)).toEqual({ [SPACE]: 0 });
		} finally {
			fetchSpy.mockImplementation((async (_input: string | URL | Request) => Response.json([])) as typeof fetch);
		}
	});

	test("SPACE_UPDATE brings a Space's new default", () => {
		const space: GatewaySpace = {
			id: SPACE,
			name: "S",
			description: null,
			banner: null,
			owner_id: ALICE,
			locale: null,
			default_notifications: 1,
			member_roles: {},
			room_overwrites: [],
			rooms: [],
			members: [],
			roles: [],
			users: [],
			created_at: "",
			updated_at: "",
		};
		stores.gatewaySpaces.set([space]);
		deliver("SPACE_UPDATE", { id: SPACE, name: "S", default_notifications: 0 });
		expect(get(stores.gatewaySpaces)[0]!.default_notifications).toBe(0);
	});

	// #714: a description cleared is null in the Space the API sends, as an icon removed is.
	test("SPACE_UPDATE clears a Space's description, and keeps it when the event leaves it out", () => {
		const space: GatewaySpace = {
			id: SPACE,
			name: "S",
			description: "About S",
			banner: null,
			owner_id: ALICE,
			locale: null,
			member_roles: {},
			room_overwrites: [],
			rooms: [],
			members: [],
			roles: [],
			users: [],
			created_at: "",
			updated_at: "",
		};
		stores.gatewaySpaces.set([space]);
		deliver("SPACE_UPDATE", { id: SPACE, name: "S" });
		expect(get(stores.gatewaySpaces)[0]!.description).toBe("About S");
		deliver("SPACE_UPDATE", { id: SPACE, name: "S", description: null });
		expect(get(stores.gatewaySpaces)[0]!.description).toBeNull();
	});
});

// #680: a Space or a team handed on: every member's client follows its new owner.
describe("an owner handing on", () => {
	const SPACE = "01a15f8c-0000-7000-8000-0000000000cc";
	const TEAM = "01a15f8c-0000-7000-8000-0000000000dd";

	test("SPACE_UPDATE brings a Space's new owner, whom the owner's actions follow", () => {
		const space: GatewaySpace = {
			id: SPACE,
			name: "S",
			description: null,
			banner: null,
			owner_id: ME,
			locale: null,
			member_roles: {},
			room_overwrites: [],
			rooms: [],
			members: [],
			roles: [],
			users: [],
			created_at: "",
			updated_at: "",
		};
		stores.gatewaySpaces.set([space]);
		deliver("SPACE_UPDATE", { id: SPACE, name: "S", owner_id: ALICE });
		expect(get(stores.gatewaySpaces)[0]!.owner_id).toBe(ALICE);
	});

	test("TEAM_UPDATE reaches what shows the team, which no store keeps, while it hears", () => {
		const team = { id: TEAM, name: "Bots", owner_id: ALICE, created_at: "", updated_at: "", deleted_at: null };
		const heard: unknown[] = [];
		const stop = stores.onTeamUpdate((t) => heard.push(t));
		deliver("TEAM_UPDATE", team);
		stop();
		deliver("TEAM_UPDATE", { ...team, owner_id: ME });
		expect(heard).toEqual([team]);
	});
});

// #694: a user's custom status shows wherever they do, as USER_UPDATE brings it.
// #672: a moderator moves the user's voice to another room of the Space (VOICE_MOVE), or takes them out of voice
// (VOICE_SESSION_REPLACED with "disconnected").
describe("a moderator's move and disconnect", () => {
	const ROOM = "01a15f8c-0000-7000-8000-0000000000f1";
	const LOUNGE = "01a15f8c-0000-7000-8000-0000000000f2";
	const STAGE = "01a15f8c-0000-7000-8000-0000000000f3";
	const move = (from_room_id: string, room_id: string) => deliver("VOICE_MOVE", { from_room_id, room_id });

	test("a move takes the voice to the room it names, and the camera with it, once", () => {
		stores.activeVoiceRoomId.set(ROOM);
		stores.isCameraOn.set(true);
		move(ROOM, LOUNGE);
		expect(get(stores.activeVoiceRoomId)).toBe(LOUNGE);
		expect(takeCameraAfterMove(ROOM)).toBe(false);
		expect(takeCameraAfterMove(LOUNGE)).toBe(true);
		expect(takeCameraAfterMove(LOUNGE)).toBe(false);
		stores.isCameraOn.set(false);
		stores.activeVoiceRoomId.set(null);
	});

	test("with the camera off none comes on there, and a move from a room the user isn't in changes nothing", () => {
		stores.activeVoiceRoomId.set(ROOM);
		move(ROOM, LOUNGE);
		expect(takeCameraAfterMove(LOUNGE)).toBe(false);
		move(ROOM, STAGE);
		expect(get(stores.activeVoiceRoomId)).toBe(LOUNGE);
		stores.activeVoiceRoomId.set(null);
	});

	test("a voice state keeps a moderator's mute and deafen, and loses them as they're taken off", () => {
		const SPACE = "01a15f8c-0000-7000-8000-0000000000e9";
		const CAROL = "01a15f8c-0000-7000-8000-00000000ca01";
		stores.gatewaySpaces.set([
			{
				...{ id: SPACE, name: "S", description: null, banner: null, owner_id: ME, locale: null },
				...{ member_roles: {}, room_overwrites: [], members: [], roles: [], users: [], created_at: "", updated_at: "" },
				rooms: [
					{
						...{ id: ROOM, space_id: SPACE, parent_id: null, type: 2, name: "general", description: null },
						...{ position: 0, nsfw: false, created_at: "", updated_at: "" },
					},
				],
			},
		]);
		const update = (version: number, held: { server_muted?: boolean; server_deafened?: boolean }) =>
			deliver("VOICE_STATE_UPDATE", {
				...{ room_id: ROOM, user_id: CAROL, joined: true, muted: true, deafened: false },
				...{ screen_sharing: false, camera: false, version, ...held },
			});
		const held = () => {
			const state = get(stores.gatewaySpaces)[0]?.voice_states?.find((v) => v.user_id === CAROL);
			return [state?.server_muted, state?.server_deafened];
		};
		update(1, { server_muted: true });
		expect(held()).toEqual([true, false]);
		update(2, { server_muted: true, server_deafened: true });
		expect(held()).toEqual([true, true]);
		// A gateway from before leaves them out: nobody holds anything then.
		update(3, {});
		expect(held()).toEqual([false, false]);
		stores.gatewaySpaces.set([]);
	});

	test("a disconnect leaves voice and says so as a notice, not an error", () => {
		stores.activeVoiceRoomId.set(ROOM);
		deliver("VOICE_SESSION_REPLACED", { room_id: ROOM, reason: "disconnected" });
		expect(get(stores.activeVoiceRoomId)).toBeNull();
		expect(toastStore.items.filter((t) => t.message === "You were disconnected from voice").map((t) => t.type)).toEqual(
			["info"],
		);
	});
});

describe("a user's custom status", () => {
	const SPACE = "01a15f8c-0000-7000-8000-0000000000ee";
	const DM = conversation(60);
	const profile = (id: string, username: string) => ({ id, username, alias: null, avatar: null, banner: null });
	const user = (id: string, username: string, fields: Record<string, unknown> = {}) => ({
		...profile(id, username),
		...{ email_verified: true, bio: null, flags: 0, badges: 0, is_bot: false, created_at: "", updated_at: "" },
		...fields,
	});
	const update = (fields: Record<string, unknown>) => ({
		...profile(ALICE, "alice"),
		bio: null,
		flags: 0,
		badges: 0,
		...fields,
	});
	// Alice in a Space and a DM with the user, and the user themselves, each with the custom status given.
	function showing(status: Record<string, unknown>) {
		stores.currentUser.set(user(ME, "me", status));
		stores.gatewaySpaces.set([
			{
				...{ id: SPACE, name: "S", description: null, banner: null, owner_id: ME, locale: null },
				...{ member_roles: {}, room_overwrites: [], rooms: [], members: [], roles: [], created_at: "", updated_at: "" },
				users: [user(ALICE, "alice", status)],
			},
		]);
		const member = { id: "m1", conversation_id: DM, user_id: ALICE, created_at: "", updated_at: "" };
		stores.conversations.set([
			{
				...{ id: DM, type: 1, name: null, owner_id: ME, created_at: "", updated_at: "", deleted_at: null },
				members: [{ ...member, user: { ...profile(ALICE, "alice"), ...status } }],
			},
		]);
	}
	const shown = () => ({
		inSpace: get(stores.gatewaySpaces)[0]!.users.find((u) => u.id === ALICE),
		inDM: get(stores.conversations).find((c) => c.id === DM)?.members[0]?.user,
	});

	test("comes with USER_UPDATE to their Spaces' users and their conversations' members, and to the user's own", () => {
		showing({});
		deliver("USER_UPDATE", update({ status_text: "Away", status_emoji: "🌴" }));
		expect(shown().inSpace).toMatchObject({ status_text: "Away", status_emoji: "🌴" });
		expect(shown().inDM).toMatchObject({ status_text: "Away", status_emoji: "🌴" });

		deliver("USER_UPDATE", { ...update({ status_text: "Back soon", status_emoji: null }), id: ME, username: "me" });
		expect(get(stores.currentUser)).toMatchObject({ status_text: "Back soon", status_emoji: null });
	});

	test("stays through an update from an API from before custom statuses, and goes with one that clears it", () => {
		showing({ status_text: "Away", status_emoji: "🌴" });
		deliver("USER_UPDATE", update({ alias: "Alice" }));
		expect(shown().inSpace).toMatchObject({ alias: "Alice", status_text: "Away", status_emoji: "🌴" });
		expect(shown().inDM).toMatchObject({ alias: "Alice", status_text: "Away", status_emoji: "🌴" });

		deliver("USER_UPDATE", update({ status_text: null, status_emoji: null }));
		expect(shown().inSpace).toMatchObject({ status_text: null, status_emoji: null });
		expect(shown().inDM).toMatchObject({ status_text: null, status_emoji: null });
	});

	// #845: the emoji after an author's name goes by the message's own copy of them when the chat's members don't have
	// them, which follows them as the name there does.
	test("comes with USER_UPDATE to the messages' own copy of their author, a room's and a conversation's", () => {
		const room = conversation(61);
		stores.channelMessages.update((all) => ({
			...all,
			[room]: [{ ...roomMessage(message(61)), author_status: { status_text: null, status_emoji: null } }],
		}));
		stores.dmMessages.update((all) => ({
			...all,
			[DM]: [
				{
					...{ id: message(62), conversation_id: DM, author_id: ALICE, content: "hi", type: MessageType.Text },
					...{ created_at: "", updated_at: "", user: profile(ALICE, "alice") },
				},
			],
		}));
		const inRoom = () => get(stores.channelMessages)[room]![0]!.author_status;
		const inDM = () => get(stores.dmMessages)[DM]![0]!.user;

		deliver("USER_UPDATE", update({ status_text: "Away", status_emoji: "🌴" }));
		expect(inRoom()).toEqual({ status_text: "Away", status_emoji: "🌴" });
		expect(inDM()).toMatchObject({ status_text: "Away", status_emoji: "🌴" });

		// An API from before custom statuses sends neither: the one shown stays.
		deliver("USER_UPDATE", update({ alias: "Alice" }));
		expect(inRoom()).toEqual({ status_text: "Away", status_emoji: "🌴" });
		expect(inDM()).toMatchObject({ alias: "Alice", status_text: "Away", status_emoji: "🌴" });
	});
});

// #775: the status the user chose, from READY and from an update about them in any of their sessions. Everyone sees an
// invisible user offline, the user too, so offline about them, while they're connected, says they're invisible.
describe("the user's own status", () => {
	const status = () => get(stores.currentUser)?.status;
	const about = (status_id: number, space_id?: string) =>
		deliver("USER_STATUS_UPDATE", { user_id: ME, status_id, ...(space_id ? { space_id } : {}) });

	test("is what they chose, from READY and from an update about them", () => {
		ready({ user: { id: ME, username: "me", status: 4 } });
		expect(status()).toBe(4);
		about(3);
		expect(status()).toBe(3);
		about(2);
		expect(status()).toBe(2);
		about(1);
		expect(status()).toBe(1);
	});

	test("is invisible once an update about them says offline, and a Space's update leaves it alone", () => {
		ready({ user: { id: ME, username: "me", status: 1 } });
		about(0);
		expect(status()).toBe(4);
		about(1, "01920000-0000-7000-8000-0000000005ac");
		expect(status()).toBe(4);
	});
});

// A message moves its conversation up the list, as the API orders it, whatever it notifies.
describe("a conversation's message", () => {
	test("moves its conversation to the top of the list", () => {
		const older = conversation(50);
		const newer = conversation(51);
		const listed = (id: string, updatedAt: string): Conversation => ({
			id,
			type: 1,
			name: null,
			owner_id: ME,
			created_at: updatedAt,
			updated_at: updatedAt,
			deleted_at: null,
			members: [],
		});
		stores.conversations.set([listed(newer, "2026-11-02T00:00:00Z"), listed(older, "2026-11-01T00:00:00Z")]);
		deliver("DM_MESSAGE_CREATE", {
			id: message(90),
			conversation_id: older,
			author_id: ALICE,
			content: "hi",
			created_at: "2026-11-03T00:00:00Z",
			updated_at: "2026-11-03T00:00:00Z",
		});
		expect(get(stores.conversations).map((c) => c.id)).toEqual([older, newer]);
	});
});

// #324: an edit rebuilt the list of every room kept, where only its own room holds the message and the replies that
// quote it, as a reply quotes a message of its own room.
describe("a message's edit", () => {
	test("changes its own room's list, and leaves the others' as they were", () => {
		const room = conversation(60);
		const other = conversation(61);
		stores.channelMessages.update((all) => ({
			...all,
			[room]: [
				roomMessage(message(60)),
				{
					...roomMessage(message(61)),
					referenced_message: {
						type: 0,
						message_id: message(60),
						room_id: room,
						space_id: null,
						content: "the message",
					},
				},
			],
			[other]: [roomMessage(message(62))],
		}));
		const before = get(stores.channelMessages);
		deliver("MESSAGE_UPDATE", { id: message(60), room_id: room, author_id: ALICE, content: "edited" });
		const after = get(stores.channelMessages);
		expect(after[room]![0]!.content).toBe("edited");
		expect(after[room]![1]!.referenced_message?.content).toBe("edited");
		expect(after[other]).toBe(before[other]);
	});
});

// #375: MESSAGE_UPDATE has no forwarded_from, and an update of a forward (its previews' copies) took its label away.
test("an update of a forward leaves it one", () => {
	const room = conversation(68);
	const origin = { message_id: message(1), room_id: conversation(1), space_id: conversation(2), author_id: ALICE };
	stores.channelMessages.update((all) => ({ ...all, [room]: [roomMessage(message(63))] }));
	deliver("MESSAGE_CREATE", { id: message(64), room_id: room, author_id: ME, content: "hi", forwarded_from: origin });
	const embeds = [{ type: "rich", title: "A page" }];
	deliver("MESSAGE_UPDATE", { id: message(64), room_id: room, author_id: ME, content: "hi", embeds });
	const forward = get(stores.channelMessages)[room]!.find((m) => m.id === message(64))!;
	expect(forward).toMatchObject({ content: "hi", embeds, forwarded_from: origin });
});

// #326: every room's and conversation's live messages went into a list, whether anyone had loaded the chat or not, and
// nothing ever cut those lists back.
describe("a live message of a chat nobody loaded", () => {
	test("makes no list of it, and neither do an edit or a deletion there", () => {
		const room = conversation(70);
		const conv = conversation(71);
		deliver("MESSAGE_CREATE", { id: message(80), room_id: room, author_id: ALICE, content: "hi" });
		deliver("MESSAGE_DELETE", { id: message(81), room_id: room });
		deliver("DM_MESSAGE_CREATE", { id: message(82), conversation_id: conv, author_id: ALICE, content: "hi" });
		deliver("DM_MESSAGE_UPDATE", { id: message(83), conversation_id: conv, author_id: ALICE, content: "edited" });
		deliver("DM_MESSAGE_DELETE", { id: message(84), conversation_id: conv });
		expect(get(stores.channelMessages)[room]).toBeUndefined();
		expect(get(stores.dmMessages)[conv]).toBeUndefined();
	});

	test("goes into the list of a chat a view holds, whose first page is still on its way", () => {
		const room = conversation(72);
		const conv = conversation(73);
		const releaseRoom = stores.channelMessages.keep(room);
		const releaseConv = stores.dmMessages.keep(conv);
		deliver("MESSAGE_CREATE", { id: message(85), room_id: room, author_id: ALICE, content: "hi" });
		deliver("DM_MESSAGE_CREATE", { id: message(86), conversation_id: conv, author_id: ALICE, content: null, seq: 1 });
		releaseRoom();
		releaseConv();
		expect(get(stores.channelMessages)[room]?.map((m) => m.id)).toEqual([message(85)]);
		expect(get(stores.dmMessages)[conv]?.map((m) => m.id)).toEqual([message(86)]);
	});

	// #575 (I1): a conversation's row that's neither numbered nor a notice is no message a member sent, whatever it
	// carries: it isn't listed.
	test("a conversation's row neither numbered nor a notice isn't listed", () => {
		const conv = conversation(74);
		const release = stores.dmMessages.keep(conv);
		const sealed = { id: message(88), key: "a2V5", sha256: "c2hh", size: 3, name: "photo.png", said: "image/png" };
		const file = {
			...{ id: message(88), message_id: message(87), filename: "photo.png", content_type: "image/png", size_bytes: 3 },
			...{ created_at: "", url: "/attachments/a", sealed: { ...sealed, url: "/attachments/a" } },
		};
		deliver("DM_MESSAGE_CREATE", {
			...{ id: message(87), conversation_id: conv, author_id: ALICE, content: null, type: 1, attachments: [file] },
		});
		release();
		expect(get(stores.dmMessages)[conv] ?? []).toEqual([]);
	});

	// #575 (M2): a pending row is the person's own: a message with its nonce takes its place only when it's theirs too,
	// so the text they typed never shows under someone else's name.
	test("a conversation's pending row gives way only to the person's own message with its nonce", async () => {
		const { contentOf, keepTyped } = await import("$lib/e2e/conversation-content.svelte");
		ready({});
		const conv = conversation(75);
		const release = stores.dmMessages.keep(conv);
		const nonce = "f3c1d7a2-0000-4c8d-9e0f-1a2b3c4d5e75";
		keepTyped(conv, nonce, "my words");
		const pending: DirectMessage = {
			...{ id: nonce, conversation_id: conv, author_id: ME, content: null, type: MessageType.Text, nonce },
			...{ created_at: "", updated_at: "" },
		};
		stores.dmMessages.update((all) => ({ ...all, [conv]: [pending] }));
		deliver("DM_MESSAGE_CREATE", {
			...{ id: message(89), conversation_id: conv, author_id: ALICE, content: null, type: 0, seq: 3, nonce },
		});
		release();
		expect(get(stores.dmMessages)[conv]?.map((m) => m.id)).toEqual([nonce, message(89)]);
		expect(contentOf(conv, ME).typed(message(89), ALICE)).toBeUndefined();
		expect(contentOf(conv, ME).typed(nonce, ME)).toBe("my words");
	});
});

// The emojis and stickers of every Space the user is in, which the pickers offer and the messages draw: one call each,
// with the session's other lists, never one per Space; a Space joined later brings its own, and one left takes them.
describe("the user's custom emojis and stickers", () => {
	const A = "01a15f8c-0000-7000-8000-0000000000c1";
	const B = "01a15f8c-0000-7000-8000-0000000000c2";
	const JOINED = "01a15f8c-0000-7000-8000-0000000000c3";
	const asset = (space_id: string, id: string, name: string) => ({
		id,
		name,
		space_id,
		attachment_id: `file-${name}`,
		created_at: "",
		updated_at: "",
	});
	const wave = asset(A, "01a15f8c-0000-7000-8000-0000000000e1", "wave");
	const party = asset(B, "01a15f8c-0000-7000-8000-0000000000e2", "party");
	const emojis = [wave, party];
	const stickers = [asset(A, "01a15f8c-0000-7000-8000-0000000000f1", "cat")];
	const joinedEmojis = [asset(JOINED, "01a15f8c-0000-7000-8000-0000000000e3", "hello")];
	const joinedStickers = [asset(JOINED, "01a15f8c-0000-7000-8000-0000000000f3", "dog")];
	const spaceCreate = (id: string) => ({
		space: { id, name: "S", owner_id: ALICE, created_at: "", updated_at: "" },
		rooms: {},
		roles_permissions: {},
		member_roles: {},
		overwrites: {},
		voice_states: [],
	});
	async function eventually(check: () => boolean) {
		for (let i = 0; i < 200 && !check(); i++) await Bun.sleep(5);
		return check();
	}
	// What the API answers each list with, and the paths asked for.
	function answering(): string[] {
		const asked: string[] = [];
		fetchSpy.mockImplementation((async (input: string | URL | Request) => {
			const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
			asked.push(path);
			const lists: Record<string, unknown> = {
				"/api/users/@me/emojis": emojis,
				"/api/users/@me/stickers": stickers,
				[`/api/spaces/${JOINED}/emojis`]: joinedEmojis,
				[`/api/spaces/${JOINED}/stickers`]: joinedStickers,
				[`/api/spaces/${A}/emojis`]: [wave],
				[`/api/spaces/${A}/stickers`]: stickers,
			};
			return Response.json(lists[path] ?? []);
		}) as typeof fetch);
		return asked;
	}
	const answerNothing = () =>
		fetchSpy.mockImplementation((async (_input: string | URL | Request) => Response.json([])) as typeof fetch);
	const loaded = () => Object.keys(get(stores.spaceEmojis)).length === 2 && !!get(stores.spaceStickers)[A];

	test("READY fetches every Space's emojis and stickers in one call each, kept by Space", async () => {
		const asked = answering();
		try {
			ready({ guild_ids: [A, B] });
			deliver("SPACE_CREATE", spaceCreate(A));
			deliver("SPACE_CREATE", spaceCreate(B));
			expect(await eventually(loaded)).toBe(true);
			expect(get(stores.spaceEmojis)).toEqual({ [A]: [wave], [B]: [party] });
			expect(get(stores.spaceStickers)).toEqual({ [A]: stickers });
			expect(Object.keys(get(stores.everyEmoji)).sort()).toEqual(emojis.map((e) => e.id).sort());
			expect(asked.filter((p) => p.startsWith("/api/spaces/"))).toEqual([]);
		} finally {
			answerNothing();
		}
	});

	test("a SPACE_CREATE READY didn't list loads that Space's own", async () => {
		const asked = answering();
		try {
			ready({ guild_ids: [A, B] });
			deliver("SPACE_CREATE", spaceCreate(A));
			deliver("SPACE_CREATE", spaceCreate(B));
			expect(await eventually(loaded)).toBe(true);
			deliver("SPACE_CREATE", spaceCreate(JOINED));
			expect(await eventually(() => !!get(stores.spaceStickers)[JOINED])).toBe(true);
			expect(get(stores.spaceEmojis)[JOINED]).toEqual(joinedEmojis);
			expect(get(stores.spaceStickers)[JOINED]).toEqual(joinedStickers);
			expect(asked.filter((p) => p.startsWith("/api/spaces/")).sort()).toEqual(
				[`/api/spaces/${JOINED}/emojis`, `/api/spaces/${JOINED}/stickers`].sort(),
			);
		} finally {
			answerNothing();
		}
	});

	test("READY's own SPACE_CREATEs ask for nothing, but one of a Space come back to after leaving does", async () => {
		const asked = answering();
		try {
			ready({ guild_ids: [A, B] });
			deliver("SPACE_CREATE", spaceCreate(A));
			deliver("SPACE_CREATE", spaceCreate(B));
			expect(await eventually(loaded)).toBe(true);
			expect(asked.filter((p) => p.startsWith("/api/spaces/"))).toEqual([]);
			deliver("SPACE_DELETE", { id: A });
			deliver("SPACE_CREATE", spaceCreate(A));
			expect(await eventually(() => asked.filter((p) => p.startsWith(`/api/spaces/${A}/`)).length === 2)).toBe(true);
			expect(await eventually(() => get(stores.spaceStickers)[A]?.length === 1)).toBe(true);
		} finally {
			answerNothing();
		}
	});

	test("SPACE_DELETE drops the Space's emojis and stickers", async () => {
		answering();
		try {
			ready({ guild_ids: [A, B] });
			deliver("SPACE_CREATE", spaceCreate(A));
			deliver("SPACE_CREATE", spaceCreate(B));
			expect(await eventually(loaded)).toBe(true);
			deliver("SPACE_DELETE", { id: A });
			expect(A in get(stores.spaceEmojis)).toBe(false);
			expect(A in get(stores.spaceStickers)).toBe(false);
			expect(get(stores.spaceEmojis)[B]).toEqual([party]);
			expect(Object.keys(get(stores.everyEmoji))).toEqual([party.id]);
		} finally {
			answerNothing();
		}
	});
});

// End-to-end encryption's events (PLAN-E2E-API.md, its events; PLAN-E2E-CLIENTES.md, Tasks 10 and 16): the nine new ones
// are the encryption engine's alone, which hears them through its hook (lib/e2e/events.ts), and nothing else of the app
// reads them; a DM's messages reach it before the app takes them, so their entries go to the core before the views ask
// it for their text, and READY once the app took it.
describe("end-to-end encryption's events", () => {
	const DEVICE = "0193a4b2-0000-7000-8000-0000000d0001";
	const conv = conversation(90);
	const entry = (seq: number, kind: string) => ({ seq, kind, data: "Ynl0ZXM=", sent_at: 1, generation: 0, epoch: 2 });
	const NEW_EVENTS: [string, unknown][] = [
		["MLS_COMMIT", { conversation_id: conv, generation: 0, epoch: 3, entry: entry(4, "commit") }],
		["MLS_WELCOME", { conversation_id: conv, generation: 0, epoch: 3, devices: [DEVICE], entry: entry(5, "welcome") }],
		[
			"MLS_PROPOSAL",
			{ conversation_id: conv, generation: 0, epoch: 3, entry: { ...entry(6, "proposal"), data: undefined } },
		],
		["DEVICE_MESSAGE", { device_id: DEVICE, id: message(91) }],
		["KEY_PACKAGES_LOW", { device_id: DEVICE, remaining: 12 }],
		[
			"DEVICE_ADD",
			{
				id: DEVICE,
				name: "Duvet for Windows",
				client: "desktop-windows/1.2.0",
				listed: false,
				created_at: "2026-11-25T00:00:00Z",
				last_seen_at: "2026-11-25T00:00:00Z",
			},
		],
		["DEVICE_REMOVE", { device_id: DEVICE }],
		["IDENTITY_UPDATE", { user_id: ALICE, identity_key: "a2V5", device_list_version: 2 }],
		[
			"HISTORY_SHARE_CREATE",
			{
				id: message(92),
				conversation_id: conv,
				from_user_id: ALICE,
				kind: "share",
				range: "week",
				starts_at: "2025-11-13T02:13:20Z",
				size: 4096,
				parts: 1,
			},
		],
	];

	/** Counts what each store the app keeps chats and their marks in tells its subscribers, from now on. */
	function watchLists() {
		const lists = {
			dmMessages: stores.dmMessages,
			channelMessages: stores.channelMessages,
			ephemeralMessages: stores.ephemeralMessages,
			conversations: stores.conversations,
			unreadConversations: stores.unreadConversations,
			unreadChannels: stores.unreadChannels,
			mentionCounts: stores.mentionCounts,
			typingUsers: stores.typingUsers,
		};
		const told: Record<string, number> = {};
		const stops = Object.entries(lists).map(([name, store]) => {
			let first = true;
			return store.subscribe(() => {
				if (first) first = false;
				else told[name] = (told[name] ?? 0) + 1;
			});
		});
		return {
			told,
			stop: () => stops.forEach((stop) => stop()),
		};
	}

	test("each new event reaches the engine, and none touches the message lists", async () => {
		const { engineEvents } = await import("$lib/e2e/events");
		const heard: unknown[] = [];
		const stopListening = engineEvents.listen((event) => heard.push(event));
		const lists = watchLists();
		try {
			for (const [type, data] of NEW_EVENTS) deliver(type, data);
			// Each as the gateway sent it, in its order: an entry without its data too, which the engine reads from the queue.
			expect(heard).toEqual(NEW_EVENTS.map(([type, data]) => JSON.parse(JSON.stringify({ type, data }))));
			expect(lists.told).toEqual({});
		} finally {
			lists.stop();
			stopListening();
		}
	});

	test("a DM's messages reach it before the app takes them, and READY once the app took it", async () => {
		const { engineEvents } = await import("$lib/e2e/events");
		const created = {
			id: message(93),
			conversation_id: conv,
			author_id: ALICE,
			content: null,
			type: 0,
			created_at: "2026-11-25T00:00:00Z",
			updated_at: "2026-11-25T00:00:00Z",
			nonce: "f3c1d7a2-5b6e-4c8d-9e0f-1a2b3c4d5e6f",
			ciphertext: "Y2lwaGVy",
			seq: 7,
			sent_at: 1_764_028_800_000,
			generation: 0,
			epoch: 3,
			sender_device_id: DEVICE,
		};
		const heard: { type: string; took: boolean }[] = [];
		const stopListening = engineEvents.listen((event) => {
			// What the app made of it by then.
			const row = get(stores.dmMessages)[conv]?.find((m) => m.id === created.id);
			const took =
				event.type === "READY"
					? get(stores.currentUser)?.id === ME
					: event.type === "DM_MESSAGE_CREATE"
						? !!row
						: event.type === "DM_MESSAGE_UPDATE"
							? row?.edited_at === "2026-11-25T00:01:00Z"
							: !row;
			heard.push({ type: event.type, took });
		});
		const release = stores.dmMessages.keep(conv);
		try {
			ready({});
			deliver("DM_MESSAGE_CREATE", created);
			deliver("DM_MESSAGE_UPDATE", {
				id: created.id,
				conversation_id: conv,
				edited_at: "2026-11-25T00:01:00Z",
				entry: entry(8, "edit"),
			});
			deliver("DM_MESSAGE_DELETE", { id: created.id, conversation_id: conv, entry: entry(9, "delete") });
			expect(heard).toEqual([
				{ type: "READY", took: true },
				{ type: "DM_MESSAGE_CREATE", took: false },
				{ type: "DM_MESSAGE_UPDATE", took: false },
				{ type: "DM_MESSAGE_DELETE", took: false },
			]);
		} finally {
			release();
			stopListening();
		}
	});

	// N-I1: a DM is its two people, whom its view shows: a member's addition to one isn't taken, as the engine holds the
	// DM's group to the page's drawing of it. A group's is.
	test("a member's addition to a DM isn't taken; a group's is", () => {
		const [dm, group] = [conversation(97), conversation(98)];
		const at = { created_at: "2026-11-25T00:00:00Z", updated_at: "2026-11-25T00:00:00Z" };
		const member = (where: string, user: string) => ({
			...{ id: crypto.randomUUID(), conversation_id: where, user_id: user, ...at },
			user: { id: user, username: user, alias: null, avatar: null, banner: null },
		});
		const drawnAs = (id: string, type: 1 | 2) => ({
			...{ id, type, name: null, owner_id: ALICE, members: [member(id, ALICE), member(id, ME)] },
			...{ ...at, deleted_at: null },
		});
		stores.conversations.set([drawnAs(dm, 1), drawnAs(group, 2)]);
		const third = crypto.randomUUID();
		for (const id of [dm, group]) {
			deliver("CONVERSATION_MEMBER_ADD", { conversation_id: id, member_id: crypto.randomUUID(), user_id: third });
		}
		const users = (id: string) =>
			get(stores.conversations)
				.find((c) => c.id === id)
				?.members.map((m) => m.user_id);
		expect(users(dm)).toEqual([ALICE, ME]);
		expect(users(group)).toEqual([ALICE, ME, third]);
	});

	// #550 (step 5's engines review, Minor 6): a group's owner handed on as they leave goes by CONVERSATION_UPDATE, which
	// the engine hears once the app took it, so what the conversation says and its restart go by the new owner at once.
	test("a conversation's change reaches it once the app took it", async () => {
		const { engineEvents } = await import("$lib/e2e/events");
		const group = conversation(96);
		stores.conversations.set([
			{
				...{ id: group, type: 2, name: null, owner_id: ALICE, members: [] },
				...{ created_at: "2026-11-25T00:00:00Z", updated_at: "2026-11-25T00:00:00Z", deleted_at: null },
			},
		]);
		const heard: { type: string; took: boolean }[] = [];
		const stopListening = engineEvents.listen((event) => {
			const took = get(stores.conversations).find((c) => c.id === group)?.owner_id === ME;
			heard.push({ type: event.type, took });
		});
		try {
			deliver("CONVERSATION_UPDATE", { id: group, name: null, owner_id: ME });
			expect(heard).toEqual([{ type: "CONVERSATION_UPDATE", took: true }]);
		} finally {
			stopListening();
		}
	});

	// An encrypted message's edit carries its entry, not its text (PLAN-E2E-API.md, G): its row keeps what it showed, and
	// says when it was edited, until the engine has the new text from its entry.
	test("an edit's event keeps its message's row, and says when it was edited", () => {
		const row = {
			id: message(94),
			conversation_id: conv,
			author_id: ALICE,
			content: "kept",
			type: MessageType.Text,
			created_at: "2026-11-25T00:00:00Z",
			updated_at: "2026-11-25T00:00:00Z",
		};
		stores.dmMessages.update((all) => ({ ...all, [conv]: [row] }));
		deliver("DM_MESSAGE_UPDATE", {
			id: row.id,
			conversation_id: conv,
			edited_at: "2026-11-25T00:02:00Z",
			entry: entry(10, "edit"),
		});
		expect(get(stores.dmMessages)[conv]).toEqual([{ ...row, edited_at: "2026-11-25T00:02:00Z" }]);
	});

	// The app's own handling of an event may end early (a DM's message without its conversation): the engine still hears it.
	test("an event whose case leaves the switch early still reaches the engine", async () => {
		const { engineEvents } = await import("$lib/e2e/events");
		const heard: string[] = [];
		const stopListening = engineEvents.listen((event) => heard.push(event.type));
		try {
			deliver("DM_MESSAGE_CREATE", { id: message(95), conversation_id: null, author_id: ALICE, content: null });
			expect(heard).toEqual(["DM_MESSAGE_CREATE"]);
		} finally {
			stopListening();
		}
	});

	test("an engine that fails on an event doesn't keep it from the others, nor from the app", async () => {
		const { engineEvents } = await import("$lib/e2e/events");
		const heard: string[] = [];
		const logged = spyOn(console, "error").mockImplementation(() => {});
		const stops = [
			engineEvents.listen(() => {
				throw new Error("the engine broke");
			}),
			engineEvents.listen((event) => heard.push(event.type)),
		];
		try {
			ready({});
			deliver("KEY_PACKAGES_LOW", { device_id: DEVICE, remaining: 3 });
			expect(heard).toEqual(["READY", "KEY_PACKAGES_LOW"]);
			expect(get(stores.currentUser)?.id).toBe(ME);
			expect(logged).toHaveBeenCalled();
		} finally {
			for (const stop of stops) stop();
			logged.mockRestore();
		}
	});
});
