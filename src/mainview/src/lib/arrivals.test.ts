import { describe, expect, test } from "bun:test";
import {
	arrival,
	arrivalAction,
	JUST_CAME_MS,
	justCame,
	listEnd,
	noteCame,
	rowFades,
	withSentMessage,
} from "$lib/arrivals";
import { MessageType, type Message } from "$lib/types";

// The API's IDs are UUIDv7, in time order; a message being sent has its nonce, a random UUID, for an ID.
const id = (n: number) => `01a15f8c-${String(n).padStart(4, "0")}-7000-8000-000000000000`;
const message = (n: number, author = "alice"): Message => ({
	id: id(n),
	content: `message ${n}`,
	type: MessageType.Text,
	author_id: author,
	author_name: author,
	author_avatar_url: null,
	author_is_bot: false,
	created_at: "",
	updated_at: "",
});
const sending = (nonce: string, author = "me"): Message => ({ ...message(0, author), id: nonce, nonce });
// Messages 1 to n, as a room's first page lists them: the newest first.
const page = (from: number, to: number, author?: (n: number) => string) =>
	Array.from({ length: to - from + 1 }, (_, i) => message(to - i, author?.(to - i)));
const arrived = (before: Message[], after: Message[]) => arrival(listEnd(before), listEnd(after));

describe("arrival", () => {
	test("a message from someone else, added at the end", () => {
		const list = page(31, 130);
		const theirs = message(131, "bob");
		expect(arrived(list, [...list, theirs])).toEqual({ message: theirs, sent: false });
	});

	test("a message the user sends from this window", () => {
		const list = page(31, 130);
		const mine = sending("f1d2c3b4-0000-4000-8000-000000000000");
		expect(arrived(list, [...list, mine])).toEqual({ message: mine, sent: true });
	});

	test("a message from someone else while one of the user's is being sent", () => {
		const list = [...page(31, 130), sending("f1d2c3b4-0000-4000-8000-000000000000")];
		const theirs = message(131, "bob");
		expect(arrived(list, [...list, theirs])).toEqual({ message: theirs, sent: false });
	});

	test("the user's message from another device isn't one this window sends", () => {
		const list = page(31, 130);
		const mine = { ...message(131, "me"), nonce: "0c1d2e3f-0000-4000-8000-000000000000" };
		expect(arrived(list, [...list, mine])).toEqual({ message: mine, sent: false });
	});

	test("nor is the user's pin notice", () => {
		const list = page(31, 130);
		const notice = { ...message(131, "me"), type: MessageType.PinNotice, content: "" };
		expect(arrived(list, [...list, notice])).toEqual({ message: notice, sent: false });
	});

	test("not the confirmation of a message being sent, which takes its place", () => {
		const list = page(31, 130);
		const nonce = "f1d2c3b4-0000-4000-8000-000000000000";
		const confirmed = { ...message(131, "me"), nonce };
		expect(arrived([...list, sending(nonce)], [...list, confirmed])).toBeNull();
	});

	test("not older messages, which a room adds after the ones it has", () => {
		// Message 1, the last one of the older page, is the user's: it must not pass for one they sent.
		const list = page(31, 130);
		const older = page(1, 30, (n) => (n === 1 ? "me" : "alice"));
		expect(arrived(list, [...list, ...older])).toBeNull();
	});

	test("not older messages, which a conversation adds before the ones it has", () => {
		const list = [...page(31, 130), message(131, "me")];
		expect(arrived(list, [...page(1, 30), ...list])).toBeNull();
	});

	test("not older messages while a message that failed to send is still listed", () => {
		const list = [...page(31, 130), sending("f1d2c3b4-0000-4000-8000-000000000000")];
		expect(arrived(list, [...list, ...page(1, 30)])).toBeNull();
	});

	test("not the first messages of a list", () => {
		expect(arrived([], page(31, 130))).toBeNull();
	});
});

describe("arrivalAction", () => {
	const list = page(31, 130);
	// What the list does for a message added to it, for a user reading further up or following its bottom.
	const action = (added: Message, following: boolean) => {
		const came = arrived(list, [...list, added]);
		return came && arrivalAction(came, "me", following);
	};
	const fromAnotherDevice = { ...message(131, "me"), nonce: "0c1d2e3f-0000-4000-8000-000000000000" };
	const pinNotice = { ...message(131, "me"), type: MessageType.PinNotice, content: "" };

	test("a message this window sends takes the list down to it, from wherever the user reads", () => {
		const mine = sending("f1d2c3b4-0000-4000-8000-000000000000");
		expect(action(mine, false)).toBe("bottom");
		expect(action(mine, true)).toBe("bottom");
	});

	test("the user's pin notice doesn't move them from further up", () => {
		expect(action(pinNotice, false)).toBeNull();
	});

	test("nor does their message from another device", () => {
		expect(action(fromAnotherDevice, false)).toBeNull();
	});

	test("someone else's message gets the unread divider further up", () => {
		expect(action(message(131, "bob"), false)).toBe("unread");
	});

	test("a list that follows its bottom stays there for any message", () => {
		expect(action(message(131, "bob"), true)).toBe("bottom");
		expect(action(pinNotice, true)).toBe("bottom");
		expect(action(fromAnotherDevice, true)).toBe("bottom");
	});

	// A call notice, by the call's caller. When the user saw the call, DM_MESSAGE_CREATE moved their read position in the
	// conversation to it, as the API does.
	const callNotice = { ...message(131, "bob"), type: MessageType.Call, content: null };
	const callCame = () => arrived(list, [...list, callNotice])!;

	test("a call notice of a call the user saw, read for them already, doesn't get the divider", () => {
		expect(arrivalAction(callCame(), "me", false, false, callNotice.id)).toBeNull();
	});

	test("one of a call they missed does, as someone else's message", () => {
		expect(arrivalAction(callCame(), "me", false, false, id(130))).toBe("unread");
		expect(arrivalAction(callCame(), "me", false)).toBe("unread");
	});

	test("a list that follows its bottom goes down to either", () => {
		expect(arrivalAction(callCame(), "me", true, false, callNotice.id)).toBe("bottom");
		expect(arrivalAction(callCame(), "me", true, false, id(130))).toBe("bottom");
	});

	// After a jump, the list shows the messages around it, and newer ones load below as the reader scrolls down.
	test("a page that loads below a jump leaves the reader where they are, at its bottom too, with no divider", () => {
		const jump = page(31, 130);
		const below = arrived(jump, [...jump, ...page(131, 230, () => "bob")])!;
		expect(arrivalAction(below, "me", true, true)).toBeNull();
		expect(arrivalAction(below, "me", false, true)).toBeNull();
	});

	test("a message this window sends there takes the reader to the present, not to the bottom of the jump's pages", () => {
		const mine = sending("f1d2c3b4-0000-4000-8000-000000000000");
		const came = arrived(list, [...list, mine])!;
		expect(arrivalAction(came, "me", false, true)).toBe("present");
		expect(arrivalAction(came, "me", true, true)).toBe("present");
	});
});

describe("withSentMessage", () => {
	const nonce = "f1d2c3b4-0000-4000-8000-000000000000";
	// The API's answer to the send: the message with its own ID, and the nonce it was sent with.
	const answer: Message = { ...message(131, "me"), nonce };

	test("the API's copy takes the place of the message being sent", () => {
		const list = [...page(129, 130), sending(nonce)];
		expect(withSentMessage(list, nonce, answer)).toEqual([...page(129, 130), answer]);
	});

	test("another copy of it, listed meanwhile, goes", () => {
		const list = [...page(129, 130), answer, sending(nonce)];
		expect(withSentMessage(list, nonce, answer)).toEqual([...page(129, 130), answer]);
	});

	test("once the gateway's event has replaced the message being sent, the list stays as it is", () => {
		const list = [...page(129, 130), answer];
		expect(withSentMessage(list, nonce, answer)).toBe(list);
	});
});

// A message that comes while its chat is on screen fades up into its place (#781), and nothing else a list draws does.
describe("justCame", () => {
	test("a message noted as it came counts as just come for a moment, then no longer", () => {
		noteCame(id(201), 5_000);
		expect(justCame(id(201), 5_000)).toBe(true);
		expect(justCame(id(201), 5_000 + JUST_CAME_MS)).toBe(true);
		expect(justCame(id(201), 5_000 + JUST_CAME_MS + 1)).toBe(false);
	});

	test("one never noted (a page's, a replay's, a send's confirmation) hasn't", () => {
		expect(justCame(id(202))).toBe(false);
	});

	test("noting one forgets those noted too long ago", () => {
		noteCame(id(203), 10_000);
		noteCame(id(204), 10_000 + JUST_CAME_MS + 1);
		// Read as if it were still then: what came long before was let go.
		expect(justCame(id(203), 10_000)).toBe(false);
		expect(justCame(id(204), 10_000 + JUST_CAME_MS + 1)).toBe(true);
	});
});

describe("rowFades", () => {
	const nonce = "f1d2c3b4-0000-4000-8000-000000000000";
	// What just came, as the test says: the gateway's new messages and the user's sends, by ID.
	let came: Set<string>;
	let fades: ReturnType<typeof rowFades>;
	// A room's list, placed and on screen, with its newest page drawn.
	const list = page(31, 130);
	function opened() {
		came = new Set();
		fades = rowFades((messageId) => came.has(messageId));
		fades("room", list, false);
		fades("room", list, true);
	}

	test("someone's message that comes fades as the list draws it, once", () => {
		opened();
		const theirs = message(131, "bob");
		came.add(theirs.id);
		expect(fades("room", [...list, theirs], true)).toEqual([theirs.id]);
		// Its list draws it again for a reaction, an edit, its card: it stays.
		expect(fades("room", [...list, { ...theirs, content: "edited" }], true)).toEqual([]);
	});

	test("the user's own as they send it, and not its confirmation, which takes its row's place with a new ID", () => {
		opened();
		came.add(nonce);
		expect(fades("room", [...list, sending(nonce)], true)).toEqual([nonce]);
		const confirmed = { ...message(131, "me"), nonce };
		expect(fades("room", [...list, confirmed], true)).toEqual([]);
	});

	test("two that come together both fade", () => {
		opened();
		const two = [message(131, "bob"), message(132, "carol")];
		for (const m of two) came.add(m.id);
		expect(fades("room", [...list, ...two], true)).toEqual(two.map((m) => m.id));
	});

	test("nothing as the list opens on a chat, what just came there too", () => {
		came = new Set([id(130)]);
		fades = rowFades((messageId) => came.has(messageId));
		expect(fades("room", list, true)).toEqual([]);
		// Another chat's: the list opens on it.
		const other = page(1, 20);
		came.add(id(20));
		expect(fades("other", other, true)).toEqual([]);
	});

	test("not a page of history above, below a jump's pages or for the present, which never came", () => {
		opened();
		expect(fades("room", [...page(1, 30), ...list], true)).toEqual([]);
		expect(fades("room", [...page(1, 30), ...list, ...page(131, 140)], true)).toEqual([]);
	});

	test("nothing while the list isn't settled, and what came meanwhile stays as it is drawn once it is", () => {
		opened();
		const theirs = message(131, "bob");
		came.add(theirs.id);
		// Hidden (another view in front), shown again before its visit is placed, or below a jump's pages.
		expect(fades("room", [...list, theirs], false)).toEqual([]);
		expect(fades("room", [...list, theirs], true)).toEqual([]);
	});

	test("one that faded doesn't fade again as it comes back a moment later", () => {
		opened();
		const theirs = message(131, "bob");
		came.add(theirs.id);
		expect(fades("room", [...list, theirs], true)).toEqual([theirs.id]);
		// A jump's pages leave it out, and the present's bring it back.
		expect(fades("room", page(1, 100), true)).toEqual([]);
		expect(fades("room", [...list, theirs], true)).toEqual([]);
	});

	test("each list follows its own rows: a chat in two panes fades a message in both", () => {
		opened();
		const second = rowFades((messageId) => came.has(messageId));
		second("room", list, true);
		const theirs = message(131, "bob");
		came.add(theirs.id);
		expect(fades("room", [...list, theirs], true)).toEqual([theirs.id]);
		expect(second("room", [...list, theirs], true)).toEqual([theirs.id]);
	});
});
