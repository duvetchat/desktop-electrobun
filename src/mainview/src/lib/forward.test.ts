import { describe, expect, spyOn, test } from "bun:test";
import type { Conversation } from "$lib/api/conversations";
import {
	canForward,
	deliverAll,
	deliveryTo,
	forwardedFiles,
	forwardTargets,
	NotForwarded,
	originalAuthor,
	refusedPlaces,
	searchTargets,
	TARGETS_SHOWN,
	type Delivery,
	type ForwardSender,
	type ForwardTarget,
	type KnownPeople,
} from "$lib/forward";
import { knowMessage } from "$lib/jumps";
import { Permission } from "$lib/permissions";
import {
	MessageFlag,
	MessageType,
	type Attachment,
	type GatewayRoom,
	type GatewaySpace,
	type GatewayUser,
	type Message,
} from "$lib/types";

const ME = "0190a3b2-0000-7000-8000-000000000001";
const ANA = "0190a3b2-0000-7000-8000-000000000002";
const BEA = "0190a3b2-0000-7000-8000-000000000003";
const SPACE = "0190a3b2-0000-7000-8000-0000000005a0";
const ROOM = "0190a3b2-0000-7000-8000-0000000005a1";
const DM = "0190a3b2-0000-7000-8000-0000000005d1";
const DATE = "2026-11-01T10:00:00Z";

const message = (fields: Partial<Message> = {}): Message => ({
	id: "0190a3b2-0000-7000-8000-00000000aaaa",
	content: "hello",
	type: MessageType.Text,
	author_id: ANA,
	author_name: "Ana",
	author_avatar_url: null,
	author_is_bot: false,
	created_at: DATE,
	updated_at: DATE,
	...fields,
});
const file = (fields: Partial<Attachment> = {}): Attachment => ({
	id: "0190a3b2-0000-7000-8000-00000000f001",
	message_id: null,
	filename: "photo.png",
	content_type: "image/png",
	size_bytes: 10,
	created_at: DATE,
	...fields,
});
const embed = { type: "rich", title: "A page" };

describe("what can be forwarded", () => {
	test("a message with a text, a file, a sticker or an embed, a voice note too", () => {
		expect(canForward(message())).toBe(true);
		expect(canForward(message({ content: null, attachments: [file()] }))).toBe(true);
		expect(canForward(message({ content: null, sticker_attachment_id: "a" }))).toBe(true);
		expect(canForward(message({ content: null, embeds: [embed] }))).toBe(true);
		expect(canForward(message({ content: "", type: MessageType.Voice, attachments: [file()] }))).toBe(true);
	});

	test("nothing the API refuses: notices, components v2, and a message with nothing to copy", () => {
		expect(canForward(message({ type: MessageType.PinNotice }))).toBe(false);
		expect(canForward(message({ type: MessageType.Call }))).toBe(false);
		expect(canForward(message({ flags: MessageFlag.IsComponentsV2, components: [] }))).toBe(false);
		expect(canForward(message({ content: "  ", attachments: [], embeds: [] }))).toBe(false);
		// Its only file is gone from its sender's storage.
		expect(canForward(message({ content: null, attachments: [file({ deleted: true })] }))).toBe(false);
	});

	test("nor what isn't the chat's yet, or isn't whole here", () => {
		expect(canForward(message({ flags: MessageFlag.Ephemeral }))).toBe(false);
		expect(canForward(message({ flags: MessageFlag.Loading }))).toBe(false);
		expect(canForward(message({ id: "n", nonce: "n" }))).toBe(false);
		expect(canForward(message({ waiting: true }))).toBe(false);
		expect(canForward(message({ loading: true }))).toBe(false);
	});

	test("its files are those still there", () => {
		const kept = file();
		const files = [kept, file({ id: "b", deleted: true }), file({ id: "c", deleted_at: DATE })];
		expect(forwardedFiles({ attachments: files })).toEqual([kept]);
		expect(forwardedFiles({ attachments: null })).toEqual([]);
	});
});

const room = (id: string, name: string, fields: Partial<GatewayRoom> = {}): GatewayRoom => ({
	id,
	space_id: SPACE,
	parent_id: null,
	type: 1,
	name,
	description: null,
	position: 0,
	nsfw: false,
	created_at: DATE,
	updated_at: DATE,
	...fields,
});
const user = (id: string, username: string, alias: string | null = null): GatewayUser => ({
	id,
	username,
	alias,
	email_verified: true,
	avatar: null,
	banner: null,
	bio: null,
	flags: 0,
	badges: 0,
	is_bot: false,
	created_at: DATE,
	updated_at: DATE,
});
/** A Space of Ana's, whose @everyone has `permissions`, as the user, its member, gets it. */
const spaceOf = (rooms: GatewayRoom[], permissions: number, fields: Partial<GatewaySpace> = {}): GatewaySpace => ({
	id: SPACE,
	name: "Alpha",
	description: null,
	banner: null,
	owner_id: ANA,
	locale: null,
	member: { id: "m", space_id: SPACE, user_id: ME, alias: null, created_at: DATE, updated_at: DATE },
	member_roles: { [ME]: [SPACE] },
	room_overwrites: [],
	rooms,
	members: [],
	roles: [
		{
			id: SPACE,
			name: "@everyone",
			space_id: SPACE,
			color_from: null,
			color_via: null,
			color_to: null,
			flags: 0,
			permissions,
			hoisted: false,
			position: 0,
			created_at: DATE,
			updated_at: DATE,
		},
	],
	users: [],
	created_at: DATE,
	updated_at: DATE,
	...fields,
});
const conversation = (id: string, others: GatewayUser[], name: string | null = null): Conversation => ({
	id,
	type: name === null ? 1 : 2,
	name,
	owner_id: ME,
	created_at: DATE,
	updated_at: DATE,
	deleted_at: null,
	members: [user(ME, "me"), ...others].map((u) => ({
		id: `m-${u.id}`,
		conversation_id: id,
		user_id: u.id,
		created_at: DATE,
		updated_at: DATE,
		user: u,
	})),
});

const TALK = Permission.ViewChannels | Permission.SendMessages;
const fromRoom = { message: message(), spaceId: SPACE, channelId: ROOM };
const names = (targets: ForwardTarget[]) => targets.map((target) => target.name);

describe("where a message can go", () => {
	const dm = conversation(DM, [user(BEA, "bea", "Bea")]);
	const group = conversation("0190a3b2-0000-7000-8000-0000000005d2", [user(BEA, "bea"), user(ANA, "ana")], "Trip");
	const general = room(ROOM, "general");
	const news = room("0190a3b2-0000-7000-8000-0000000005a2", "news");

	test("the text rooms the user can send in, their DMs and their groups, the latest first", () => {
		const rooms = [general, room("v", "voice", { type: 2 }), room("c", "category", { type: 3 }), news];
		const spaces = [spaceOf(rooms, TALK)];
		// None with a known message: the conversations, then the rooms, as the lists have them.
		expect(names(forwardTargets(fromRoom, spaces, [dm, group], ME))).toEqual(["Bea", "Trip", "general", "news"]);
		knowMessage(news.id, "0190a3b2-0000-7000-8000-00000000bbbb");
		knowMessage(group.id, "0190a3b2-0000-7000-8000-00000000cccc");
		const targets = forwardTargets(fromRoom, spaces, [dm, group], ME);
		expect(names(targets)).toEqual(["Trip", "news", "Bea", "general"]);
		expect(targets[1]).toEqual({ kind: "room", id: news.id, name: "news", spaceName: "Alpha" });
		expect(targets[2]).toEqual({ kind: "conversation", id: DM, name: "Bea", conversation: dm });
	});

	test("not a room the user can read but not write in, nor one they can't view", () => {
		expect(forwardTargets(fromRoom, [spaceOf([general], Permission.ViewChannels)], [], ME)).toEqual([]);
		expect(forwardTargets(fromRoom, [spaceOf([general], Permission.SendMessages)], [], ME)).toEqual([]);
		const closed = {
			...{ id: "o", target_id: SPACE, target_type: 0, room_id: ROOM },
			...{ allow_flags: 0, deny_flags: Permission.SendMessages, created_at: DATE, updated_at: DATE },
		};
		const muted = spaceOf([general, news], TALK, { room_overwrites: [closed] });
		expect(names(forwardTargets(fromRoom, [muted], [], ME))).toEqual(["news"]);
	});

	test("a conversation's message goes to conversations alone", () => {
		const request = { message: message(), spaceId: "", channelId: DM };
		expect(refusedPlaces(request)).toBe("rooms");
		expect(names(forwardTargets(request, [spaceOf([general], TALK)], [dm], ME))).toEqual(["Bea"]);
	});

	test("one of embeds alone goes to rooms alone, as an encrypted message has no embeds", () => {
		const request = { ...fromRoom, message: message({ content: null, embeds: [embed] }) };
		expect(refusedPlaces(request)).toBe("conversations");
		expect(names(forwardTargets(request, [spaceOf([general], TALK)], [dm], ME))).toEqual(["general"]);
		expect(refusedPlaces(fromRoom)).toBeNull();
		// With a text beside them, the text goes.
		expect(refusedPlaces({ ...fromRoom, message: message({ embeds: [embed] }) })).toBeNull();
	});

	test("a search lists the names that match, the best first; without one, the latest, 50 at most", () => {
		const many: ForwardTarget[] = Array.from({ length: TARGETS_SHOWN + 10 }, (_, i) => ({
			...{ kind: "room", id: `r${i}`, name: `room ${i}`, spaceName: "Alpha" },
		}));
		expect(searchTargets(many, " ")).toEqual(many.slice(0, TARGETS_SHOWN));
		// One past those listed is found by its name.
		expect(searchTargets(many, "room 59")[0]?.id).toBe("r59");
		expect(searchTargets(many, "zzz")).toEqual([]);
	});
});

describe("whose message a forward is a copy of", () => {
	const from = { message_id: "original", room_id: ROOM, space_id: SPACE, author_id: ANA };
	const nobody: KnownPeople = { messages: {}, spaces: [], conversations: [], friends: [], me: null };

	test("as the original shows it where it's loaded, a webhook's too", () => {
		const loaded = { [ROOM]: [message({ id: "original", author_name: "GitHub" })] };
		expect(originalAuthor(from, { ...nobody, messages: loaded })).toBe("GitHub");
		expect(originalAuthor({ ...from, author_id: undefined }, { ...nobody, messages: loaded })).toBe("GitHub");
	});

	test("else the person's name in its Space, or wherever the app knows them from", () => {
		const member = {
			id: "a",
			space_id: SPACE,
			user_id: ANA,
			alias: "Ana of Alpha",
			created_at: DATE,
			updated_at: DATE,
		};
		const alpha = spaceOf([], TALK, { users: [user(ANA, "ana", "Ana")] });
		expect(originalAuthor(from, { ...nobody, spaces: [{ ...alpha, members: [member] }] })).toBe("Ana of Alpha");
		expect(originalAuthor(from, { ...nobody, spaces: [alpha] })).toBe("Ana");
		// The reader isn't in the original's Space.
		expect(originalAuthor(from, { ...nobody, spaces: [{ ...alpha, id: "other" }] })).toBe("Ana");
		expect(originalAuthor(from, { ...nobody, conversations: [conversation(DM, [user(ANA, "ana")])] })).toBe("ana");
		expect(originalAuthor({ ...from, author_id: ME }, { ...nobody, me: user(ME, "me", "Myself") })).toBe("Myself");
	});

	test("nobody's when the app knows no one by that ID, or the API gives none", () => {
		expect(originalAuthor(from, nobody)).toBeNull();
		expect(originalAuthor({ ...from, author_id: undefined }, { ...nobody, me: user(ME, "me") })).toBeNull();
	});
});

describe("a forward to several chats", () => {
	const chat = (id: string): ForwardTarget => ({ kind: "room", id, name: id, spaceName: "Alpha" });
	const never = new AbortController().signal;
	/** What went, as "forward a" and "note a", and a sender that fails where `fails` says. */
	function sending(fails: Set<string>, withNote = true) {
		const went: string[] = [];
		const nonces: Record<string, Set<string>> = {};
		const say = (what: string, nonce: string) => {
			(nonces[what] ??= new Set()).add(nonce);
			if (fails.has(what)) throw new Error(what);
			went.push(what);
		};
		const sender: ForwardSender = {
			forward: async ({ target, nonce }) => say(`forward ${target.id}`, nonce),
			note: withNote ? async ({ target, noteNonce }) => say(`note ${target.id}`, noteNonce) : null,
			words: (error) => (error instanceof Error ? error.message : ""),
			letGo: async () => false,
		};
		return { went, nonces, sender };
	}
	const stands = (deliveries: Delivery[]) => deliveries.map(({ target, status, error }) => [target.id, status, error]);

	test("each gets the message, then the note; without a note, the message alone", async () => {
		const { went, sender } = sending(new Set());
		const deliveries = [chat("a"), chat("b")].map(deliveryTo);
		await deliverAll(deliveries, sender, never);
		expect(went.filter((what) => what.endsWith("a"))).toEqual(["forward a", "note a"]);
		expect(went.filter((what) => what.endsWith("b"))).toEqual(["forward b", "note b"]);
		expect(stands(deliveries)).toEqual([
			["a", "sent", ""],
			["b", "sent", ""],
		]);
		const alone = sending(new Set(), false);
		await deliverAll([chat("a")].map(deliveryTo), alone.sender, never);
		expect(alone.went).toEqual(["forward a"]);
	});

	test("one that fails says why, and a retry sends only what's missing, with the nonces it had", async () => {
		const quiet = spyOn(console, "error").mockImplementation(() => {});
		const fails = new Set(["forward b", "note c"]);
		const { went, nonces, sender } = sending(fails);
		const deliveries = [chat("a"), chat("b"), chat("c")].map(deliveryTo);
		await deliverAll(deliveries, sender, never);
		expect(stands(deliveries)).toEqual([
			["a", "sent", ""],
			["b", "failed", "forward b"],
			["c", "failed", "note c"],
		]);
		// No note goes to a chat the message didn't reach.
		expect(went).not.toContain("note b");
		fails.clear();
		went.length = 0;
		await deliverAll(deliveries, sender, never);
		expect(went.toSorted()).toEqual(["forward b", "note b", "note c"]);
		expect(stands(deliveries).every(([, status, error]) => status === "sent" && error === "")).toBe(true);
		for (const used of Object.values(nonces)) expect(used.size).toBe(1);
		expect(new Set(Object.values(nonces).flatMap((used) => [...used])).size).toBe(6);
		quiet.mockRestore();
	});

	test("three go at a time, and a Cancel stops those that haven't gone", async () => {
		const quiet = spyOn(console, "error").mockImplementation(() => {});
		const stop = new AbortController();
		const going: (() => void)[] = [];
		const sender: ForwardSender = {
			forward: () => new Promise<void>((resolve) => going.push(resolve)),
			note: null,
			words: () => "stopped",
			letGo: async () => false,
		};
		const deliveries = ["a", "b", "c", "d", "e"].map((id) => deliveryTo(chat(id)));
		const all = deliverAll(deliveries, sender, stop.signal);
		await Bun.sleep(0);
		expect(deliveries.map(({ status }) => status)).toEqual(["sending", "sending", "sending", "waiting", "waiting"]);
		going[0]!();
		await Bun.sleep(0);
		expect(deliveries[3]!.status).toBe("sending");
		stop.abort();
		for (const go of going) go();
		await all;
		expect(stands(deliveries)).toEqual([
			["a", "sent", ""],
			["b", "sent", ""],
			["c", "sent", ""],
			["d", "sent", ""],
			["e", "failed", "stopped"],
		]);
		// The user's Cancel is no failure to log.
		expect(quiet).not.toHaveBeenCalled();
		quiet.mockRestore();
	});

	test("what's logged of a failure is its cause, never the words on it, which can name a decrypted file", async () => {
		const logged = spyOn(console, "error").mockImplementation(() => {});
		const cause = new Error("404");
		const errors: unknown[] = [new NotForwarded("“secret.txt” couldn't be downloaded", { cause }), new Error("500")];
		const sender: ForwardSender = {
			forward: () => Promise.reject(errors.shift()),
			note: null,
			words: (error) => (error instanceof Error ? error.message : ""),
			letGo: async () => false,
		};
		const [named, plain] = [deliveryTo(chat("a")), deliveryTo(chat("b"))];
		await deliverAll([named, plain], sender, never);
		expect(named.error).toBe("“secret.txt” couldn't be downloaded");
		const line = "[forward] A message wasn't forwarded:";
		expect(logged.mock.calls).toEqual([
			[line, cause],
			[line, new Error("500")],
		]);
		logged.mockRestore();
	});
});
