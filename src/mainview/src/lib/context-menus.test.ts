import { describe, expect, test } from "bun:test";
import {
	chipLink,
	emojiOf,
	failedMenu,
	menuPart,
	noticeMenu,
	partAt,
	reactionMenu,
	referenceLink,
	repliedInThread,
	stickerOf,
	tileMenu,
	viewableRoom,
	type PartElement,
} from "$lib/context-menus";
import { MessageFlag, MessageType, type GatewaySpace, type InteractionMetadata } from "$lib/types";

const SPACE = "0190a3b2-0000-7000-8000-000000000001";
const ROOM = "0190a3b2-0000-7000-8000-000000000002";
const MESSAGE = "0190a3b2-0000-7000-8000-000000000003";
const USER = "0190a3b2-0000-7000-8000-000000000004";
// A command's use, as a bot's answer carries it: no message of a component.
const COMMAND: InteractionMetadata = {
	id: "0190a3b2-0000-7000-8000-000000000005",
	type: 2,
	user: { id: USER, username: "mira", alias: null, avatar: null },
	name: "notes",
};
const EMOJI = "0190a3b2-0000-7000-8000-000000000005";
const ATTACHMENT = "0190a3b2-0000-7000-8000-000000000006";

describe("a notice's menu", () => {
	const pin = {
		type: MessageType.PinNotice,
		referenced_message: { type: 0, message_id: MESSAGE, room_id: null, space_id: null },
	};
	const call = { type: MessageType.Call, referenced_message: null };

	test("a pin notice jumps to the message it pinned and opens the pins; Delete for whoever may", () => {
		expect(noticeMenu(pin, { delete: false, callBack: "call" })).toEqual({
			jump: true,
			pins: true,
			call: null,
			delete: false,
		});
		expect(noticeMenu(pin, { delete: true, callBack: null })?.delete).toBe(true);
		// A pin notice that names no message has the pins all the same.
		expect(noticeMenu({ ...pin, referenced_message: null }, { delete: false, callBack: null })).toEqual({
			jump: false,
			pins: true,
			call: null,
			delete: false,
		});
	});

	test("a call notice calls back or joins as the call history's button does", () => {
		expect(noticeMenu(call, { delete: false, callBack: "join" })).toEqual({
			jump: false,
			pins: false,
			call: "join",
			delete: false,
		});
		expect(noticeMenu(call, { delete: true, callBack: "call" })?.call).toBe("call");
	});

	test("no menu where nothing is left: a call notice during a call, for one who may not delete it", () => {
		expect(noticeMenu(call, { delete: false, callBack: null })).toBeNull();
		expect(noticeMenu({ type: MessageType.HistoryShare }, { delete: false, callBack: "call" })).toBeNull();
		expect(noticeMenu({ type: MessageType.HistoryShare }, { delete: true, callBack: null })?.delete).toBe(true);
	});
});

describe("a message that didn't send", () => {
	test("Retry, unless only its Dismiss can take it on; Copy text when it has text", () => {
		expect(failedMenu({ content: "hi" })).toEqual({ retry: true, copyText: true });
		expect(failedMenu({ content: "", unsent_note: "Too big" })).toEqual({ retry: false, copyText: false });
		expect(failedMenu({ content: null })).toEqual({ retry: true, copyText: false });
	});
});

describe("a thread's message", () => {
	test("is replied to from the thread, but a notice, a bot's ephemeral message and one being sent", () => {
		const message = { id: MESSAGE, nonce: "n", type: MessageType.Text };
		expect(repliedInThread(message)).toBe(true);
		expect(repliedInThread({ ...message, type: MessageType.PinNotice })).toBe(false);
		expect(repliedInThread({ ...message, flags: MessageFlag.Ephemeral })).toBe(false);
		expect(repliedInThread({ ...message, id: "n" })).toBe(false);
	});
});

describe("a reaction's menu", () => {
	test("reacts, or removes the user's reaction, as its click does", () => {
		const reaction = { emoji_name: "👍", users: [USER] };
		expect(reactionMenu(reaction, USER).toggle).toBe("remove");
		expect(reactionMenu(reaction, "someone else").toggle).toBe("react");
		expect(reactionMenu(reaction, null).toggle).toBe("react");
	});

	test("copies a Unicode emoji itself, and a custom one's name as :name:", () => {
		expect(reactionMenu({ emoji_name: "👍", users: [] }, USER).copy).toEqual({ custom: false, text: "👍" });
		expect(reactionMenu({ emoji_name: "party", emoji_id: EMOJI, users: [] }, USER).copy).toEqual({
			custom: true,
			text: ":party:",
		});
	});
});

describe("a custom emoji in a message", () => {
	const emojis = { [SPACE]: [{ id: EMOJI, attachment_id: ATTACHMENT, space_id: SPACE }] };

	test("copies its :name: and opens the Space of the user's it comes from", () => {
		expect(emojiOf({ src: `https://api.test/attachments/${ATTACHMENT}`, title: ":party:" }, emojis)).toEqual({
			text: ":party:",
			spaceId: SPACE,
		});
		// Its retried picture (?r=), and an emoji the user's Spaces don't have, drawn from /emojis.
		expect(emojiOf({ src: `https://api.test/attachments/${ATTACHMENT}?r=1`, title: ":party:" }, emojis).spaceId).toBe(
			SPACE,
		);
		expect(emojiOf({ src: `https://api.test/emojis/${EMOJI}`, title: ":party:" }, emojis).spaceId).toBe(SPACE);
	});

	test("has no Space to open when the user isn't in it", () => {
		expect(emojiOf({ src: `https://api.test/emojis/${MESSAGE}`, title: ":emoji:" }, emojis)).toEqual({
			text: ":emoji:",
			spaceId: null,
		});
		expect(emojiOf({ src: "", title: ":x:" }, emojis).spaceId).toBeNull();
	});
});

describe("a sticker in a message", () => {
	test("is named, with its Space, when it's one of the user's Spaces'", () => {
		const stickers = { [SPACE]: [{ name: "wave", attachment_id: ATTACHMENT, space_id: SPACE }] };
		expect(stickerOf(ATTACHMENT, stickers)).toEqual({ name: "wave", spaceId: SPACE });
		expect(stickerOf(MESSAGE, stickers)).toBeNull();
	});
});

describe("a reply's quote and a command's line", () => {
	const room = { spaceId: SPACE, channelId: ROOM };

	test("jump to the message they name, as their click does", () => {
		const ref = { type: 0, message_id: MESSAGE, room_id: ROOM, space_id: SPACE, created_at: "2026-11-01T10:00:00Z" };
		expect(referenceLink({ referenced_message: ref }, room)).toEqual({
			spaceId: SPACE,
			roomId: ROOM,
			messageId: MESSAGE,
		});
		const used = { interaction_metadata: { ...COMMAND, interacted_message_id: MESSAGE } };
		expect(referenceLink(used, room)).toEqual({ spaceId: SPACE, roomId: ROOM, messageId: MESSAGE });
	});

	test("have nothing to jump to for a deleted message's quote, or a command's line without its message", () => {
		const gone = { type: 0, message_id: MESSAGE, room_id: ROOM, space_id: SPACE };
		expect(referenceLink({ referenced_message: gone }, room)).toBeNull();
		expect(referenceLink({ interaction_metadata: COMMAND }, room)).toBeNull();
		expect(referenceLink({}, room)).toBeNull();
	});
});

// An element as partAt reads it: what each selector finds around it, and its attributes. A real element's closest()
// runs the selector; here each selector partAt uses has its answer.
class Fake implements PartElement {
	constructor(
		private attrs: Record<string, string> = {},
		private around: Record<string, Fake> = {},
		private inside: Record<string, Fake | Fake[]> = {},
		private box = { left: 0, top: 0, right: 0, bottom: 0 },
	) {}
	closest(selector: string): Fake | null {
		return this.around[selector] ?? null;
	}
	getAttribute(name: string): string | null {
		return this.attrs[name] ?? null;
	}
	querySelector(selector: string): Fake | null {
		const found = this.inside[selector];
		return (Array.isArray(found) ? found[0] : found) ?? null;
	}
	querySelectorAll(selector: string): Fake[] {
		const found = this.inside[selector];
		return Array.isArray(found) ? found : found ? [found] : [];
	}
	getBoundingClientRect() {
		return this.box;
	}
}

const AT = { x: 15, y: 15 };

describe("the part of a message's text a right-click is on", () => {
	test("a member's mention, a room's, and a custom emoji", () => {
		const chip = new Fake({ "data-user-id": USER });
		expect(partAt(new Fake({}, { ".msg-mention[data-user-id]": chip }), AT)).toEqual({
			kind: "member",
			userId: USER,
			chip,
		});
		const room = new Fake({ "data-room-id": ROOM });
		expect(partAt(new Fake({}, { ".msg-room-mention[data-room-id]": room }), AT)).toEqual({
			kind: "room",
			roomId: ROOM,
		});
		const emoji = new Fake({ src: "https://api.test/x.png", title: ":party:" });
		expect(partAt(new Fake({}, { "img.custom-emoji": emoji }), AT)).toEqual({
			kind: "emoji",
			src: "https://api.test/x.png",
			title: ":party:",
		});
	});

	// An emoji takes no pointer (app.css): the right-click lands on the text around it.
	test("a custom emoji under the pointer, in the text the right-click landed on", () => {
		const box = (left: number) => ({ left, top: 10, right: left + 20, bottom: 30 });
		const first = new Fake({ src: "a", title: ":a:" }, {}, {}, box(0));
		const second = new Fake({ src: "b", title: ":b:" }, {}, {}, box(40));
		const text = new Fake({}, {}, { "img.custom-emoji": [first, second] });
		expect(partAt(text, { x: 45, y: 20 })).toEqual({ kind: "emoji", src: "b", title: ":b:" });
		expect(partAt(text, { x: 30, y: 20 })).toBeNull();
	});

	test("a code block, by the code its copy button carries", () => {
		const copy = new Fake({ "data-code": "let a = 1;" });
		const block = new Fake({}, {}, { ".msg-code-copy": copy });
		expect(partAt(new Fake({}, { "pre.msg-code-block": block }), AT)).toEqual({ kind: "code", code: "let a = 1;" });
	});

	test("one of Duvet's own links, by its chip's data", () => {
		const chip = new Fake({ "data-space": SPACE, "data-room": ROOM, "data-message": MESSAGE });
		expect(partAt(new Fake({}, { ".msg-duvet-link": chip }), AT)).toEqual({
			kind: "link",
			link: { message: { spaceId: SPACE, roomId: ROOM, messageId: MESSAGE } },
		});
		expect(chipLink(new Fake({ "data-conversation": ROOM, "data-message": MESSAGE }))).toEqual({
			message: { spaceId: "", roomId: "", messageId: MESSAGE, conversationId: ROOM },
		});
		expect(chipLink(new Fake({ "data-bot": USER }))).toEqual({ bot: USER });
		expect(chipLink(new Fake({ "data-invite": "abc" }))).toEqual({ code: "abc" });
		expect(chipLink(new Fake())).toBeNull();
	});

	test("nothing inside a link, nor an emoji inside a button, nor plain text", () => {
		const chip = new Fake({ "data-user-id": USER });
		expect(partAt(new Fake({}, { "a[href]": new Fake(), ".msg-mention[data-user-id]": chip }), AT)).toBeNull();
		const inButton = new Fake(
			{ src: "x", title: ":x:" },
			{ button: new Fake() },
			{},
			{ left: 0, top: 0, right: 30, bottom: 30 },
		);
		expect(partAt(new Fake({}, { "img.custom-emoji": inButton }), AT)).toBeNull();
		expect(partAt(new Fake({}, {}, { "img.custom-emoji": inButton }), AT)).toBeNull();
		expect(partAt(new Fake(), AT)).toBeNull();
	});
});

describe("a room a mention names", () => {
	const space: GatewaySpace = {
		id: SPACE,
		name: "Menus Club",
		description: null,
		banner: null,
		owner_id: USER,
		locale: null,
		member: { id: "member", space_id: SPACE, user_id: USER, alias: null, created_at: "", updated_at: "" },
		member_roles: {},
		room_overwrites: [],
		rooms: [
			{
				id: ROOM,
				space_id: SPACE,
				parent_id: null,
				type: 1,
				name: "general",
				description: null,
				position: 0,
				nsfw: false,
				created_at: "",
				updated_at: "",
			},
		],
		members: [],
		roles: [],
		users: [],
		created_at: "",
		updated_at: "",
	};

	test("is found with its Space while the user can view it (its owner views every room)", () => {
		expect(viewableRoom([space], ROOM)?.room.name).toBe("general");
		expect(viewableRoom([space], MESSAGE)).toBeNull();
	});

	test("has a menu only while it's there: a room gone since the message was drawn has none", () => {
		const mention = (roomId: string) =>
			new Fake({}, { ".msg-room-mention[data-room-id]": new Fake({ "data-room-id": roomId }) });
		expect(menuPart(mention(ROOM), AT, [space])).toEqual({ kind: "room", roomId: ROOM });
		expect(menuPart(mention(MESSAGE), AT, [space])).toBeNull();
		expect(menuPart(new Fake({}, { "pre.msg-code-block": new Fake() }), AT, [space])).toBeNull();
	});
});

describe("a voice tile's own items", () => {
	const now = { staged: false, connected: true, incomingVideo: true, watched: false };

	test("Focus, or Back to grid on the stage", () => {
		expect(tileMenu({ screen: false, own: false }, now)).toEqual({ focus: "focus", stream: null });
		expect(tileMenu({ screen: false, own: false }, { ...now, staged: true }).focus).toBe("grid");
	});

	test("Watch stream or Stop watching on someone else's screen, from the voice the user is in", () => {
		expect(tileMenu({ screen: true, own: false }, now).stream).toBe("watch");
		expect(tileMenu({ screen: true, own: false }, { ...now, watched: true }).stream).toBe("stop");
		expect(tileMenu({ screen: true, own: true }, now).stream).toBeNull();
		expect(tileMenu({ screen: true, own: false }, { ...now, connected: false }).stream).toBeNull();
		expect(tileMenu({ screen: true, own: false }, { ...now, incomingVideo: false }).stream).toBeNull();
	});
});
