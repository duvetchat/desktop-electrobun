import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import type { Conversation } from "$lib/api/conversations";
import type { Outgoing } from "$lib/e2e/engine/engine";
import type { ShownChange } from "$lib/e2e/engine/contacts";
import type { SealedFile } from "$lib/e2e/engine/files";
import { CoreError } from "$lib/e2e/errors";
import { MessageType, type Attachment, type Message } from "$lib/types";

// What a forward sends to each chat (#375), with the encryption engine and its decrypted files standing aside: what's
// asked of them is kept, and the engine's own tests (lib/e2e) send for real, a forward from a DM to a group among them
// (e2e/forwards.test.ts). The API answers fetch as it does a room's message.
const encrypted: { message: Outgoing; signal?: AbortSignal }[] = [];
let engine: (message: Outgoing, signal?: AbortSignal) => Promise<unknown> = async () => ({ id: "sent" });
const discarded: string[] = [];
let wentAfterAll: Record<string, string> = {};
let changed: Record<string, { verified: boolean; change: string }> = {};
const confirmed: ShownChange[][] = [];
mock.module("$lib/e2e/engine.svelte", () => ({
	sendEncrypted: (message: Outgoing, upload?: { signal?: AbortSignal }) => {
		encrypted.push({ message, signal: upload?.signal });
		return engine(message, upload?.signal);
	},
	discardEncrypted: async (_conversation: string, nonce: string) => {
		discarded.push(nonce);
		return wentAfterAll[nonce] ?? null;
	},
	keyChangesIn: async () => changed,
	confirmKeyChanges: async (changes: ShownChange[]) => void confirmed.push(changes),
}));
const opened: string[] = [];
let opens: (id: string) => unknown = () => ({ status: "failed", error: "gone" });
mock.module("$lib/e2e/decrypted-files.svelte", () => ({
	decryptedFiles: {
		open: async (file: SealedFile, messageId: string) => {
			opened.push(`${messageId} ${file.id}`);
			return opens(file.id);
		},
	},
}));
// What the browser decodes of a voice note, which bun can't.
const WAVE = { waveform: new Uint8Array([1, 2, 3]), duration_ms: 1200 };
mock.module("$lib/audio/waveform", () => ({ voiceNoteFacts: async () => WAVE }));
const asked: string[] = [];
let answersYes = true;
mock.module("$lib/stores/confirm.svelte", () => ({
	confirmAction: async (question: string, _label: string, go: () => Promise<void>) => {
		asked.push(question);
		if (answersYes) await go();
	},
}));
const { forwardSender, letGoOfForwards } = await import("$lib/forward-send");
const { deliverAll, deliveryTo } = await import("$lib/forward");

const ME = "0190a3b2-0000-7000-8000-000000000001";
const ANA = "0190a3b2-0000-7000-8000-000000000002";
const ROOM = "0190a3b2-0000-7000-8000-0000000005a1";
const OTHER_ROOM = "0190a3b2-0000-7000-8000-0000000005a2";
const DM = "0190a3b2-0000-7000-8000-0000000005d1";
const GROUP = "0190a3b2-0000-7000-8000-0000000005d2";
const ORIGINAL = "0190a3b2-0000-7000-8000-00000000aaaa";
const FILE = "0190a3b2-0000-7000-8000-00000000f001";
const DATE = "2026-11-01T10:00:00Z";
const HELLO = new TextEncoder().encode("hello, file");

const message = (fields: Partial<Message> = {}): Message => ({
	id: ORIGINAL,
	content: `look, <@${ANA}>`,
	type: MessageType.Text,
	author_id: ANA,
	author_name: "Ana",
	author_avatar_url: null,
	author_is_bot: false,
	created_at: DATE,
	updated_at: DATE,
	...fields,
});
const attachment = (fields: Partial<Attachment> = {}): Attachment => ({
	id: FILE,
	message_id: null,
	filename: "notes.txt",
	content_type: "text/plain",
	size_bytes: HELLO.length,
	created_at: DATE,
	url: `/attachments/${FILE}?sig=1`,
	...fields,
});
const conversation = (id: string): Conversation => ({
	...{ id, type: 1, name: null, owner_id: ME, created_at: DATE, updated_at: DATE, deleted_at: null },
	members: [ME, ANA].map((user) => ({
		...{ id: `m-${user}`, conversation_id: id, user_id: user, created_at: DATE, updated_at: DATE },
		user: { id: user, username: user === ME ? "me" : "ana", alias: null, avatar: null, banner: null },
	})) as Conversation["members"],
});
const toRoom = (id = OTHER_ROOM) => deliveryTo({ kind: "room", id, name: "news", spaceName: "Alpha" });
const toChat = (id = DM) => deliveryTo({ kind: "conversation", id, name: "Ana", conversation: conversation(id) });
const never = () => new AbortController().signal;
const inRoom = (m: Message) => ({ message: m, spaceId: "space", channelId: ROOM });

/** The requests the client made: method, path and JSON body. */
const requests: { method: string; path: string; body: unknown }[] = [];
let answer: (path: string) => Response = () => Response.json({ id: "m" }, { status: 201 });
let fetched: ReturnType<typeof spyOn<typeof globalThis, "fetch">>;
let logged: ReturnType<typeof spyOn<typeof console, "error">>;
beforeEach(() => {
	for (const kept of [encrypted, discarded, confirmed, opened, asked, requests]) kept.length = 0;
	engine = async () => ({ id: "sent" });
	[wentAfterAll, changed, answersYes] = [{}, {}, true];
	answer = (path) =>
		path.startsWith("/attachments/") ? new Response(HELLO) : Response.json({ id: "m" }, { status: 201 });
	logged = spyOn(console, "error").mockImplementation(() => {});
	fetched = spyOn(globalThis, "fetch").mockImplementation((async (
		input: string | URL | Request,
		init?: RequestInit,
	) => {
		const request = new Request(input, init);
		const [path, text] = [new URL(request.url).pathname, await request.text()];
		requests.push({ method: request.method, path, body: text ? JSON.parse(text) : null });
		return answer(path);
	}) as typeof fetch);
});
afterEach(() => {
	fetched.mockRestore();
	logged.mockRestore();
});

describe("a forward to a room", () => {
	test("is the API's copy, by the message's room and ID; the note goes after it, a message of its own", async () => {
		const delivery = toRoom();
		await deliverAll([delivery], forwardSender(inRoom(message()), "  see this  "), never());
		expect(delivery.status).toBe("sent");
		expect(requests).toEqual([
			{
				method: "POST",
				path: `/api/rooms/${OTHER_ROOM}/messages`,
				body: { forward: { room_id: ROOM, message_id: ORIGINAL }, nonce: delivery.nonce },
			},
			{
				method: "POST",
				path: `/api/rooms/${OTHER_ROOM}/messages`,
				body: expect.objectContaining({ content: "see this", nonce: delivery.noteNonce }),
			},
		]);
		expect(encrypted).toEqual([]);
	});

	test("a note of spaces alone is none", async () => {
		await deliverAll([toRoom()], forwardSender(inRoom(message()), " \n "), never());
		expect(requests).toHaveLength(1);
	});

	test("one the API refuses says why, in the app's words, and the other chats get theirs", async () => {
		answer = (path) =>
			path.includes(OTHER_ROOM)
				? Response.json({ error: "forwarded message not found" }, { status: 404 })
				: Response.json({ id: "m" }, { status: 201 });
		const [refused, fine] = [toRoom(), toRoom("0190a3b2-0000-7000-8000-0000000005a3")];
		await deliverAll([refused, fine], forwardSender(inRoom(message()), ""), never());
		expect([refused.status, refused.error, fine.status]).toEqual(["failed", "Message not found", "sent"]);
	});

	test("one whose note alone failed says so", async () => {
		let posts = 0;
		answer = () => (++posts === 1 ? Response.json({ id: "m" }, { status: 201 }) : new Response("", { status: 500 }));
		const delivery = toRoom();
		await deliverAll([delivery], forwardSender(inRoom(message()), "see this"), never());
		expect([delivery.status, delivery.forwarded]).toEqual(["failed", true]);
		expect(delivery.error).toStartWith("Forwarded, but");
	});
});

describe("a forward to a conversation", () => {
	test("is an encrypted message of this device's, with the text and the files, which mentions nobody", async () => {
		const [dm, group] = [toChat(), toChat(GROUP)];
		const forwarded = message({ attachments: [attachment(), attachment({ id: "b", deleted: true })] });
		await deliverAll([dm, group], forwardSender(inRoom(forwarded), "see this"), never());
		expect([dm.status, group.status]).toEqual(["sent", "sent"]);
		// The room's file is downloaded once for both, and nothing is posted in the clear.
		expect(requests.map(({ method, path }) => `${method} ${path}`)).toEqual([`GET /attachments/${FILE}`]);
		const to = (id: string) => encrypted.filter((sent) => sent.message.conversation_id === id);
		for (const { target, nonce, noteNonce } of [dm, group]) {
			const [copy, note] = to(target.id).map((sent) => sent.message);
			expect(copy).toEqual({
				...{ conversation_id: target.id, nonce, text: `look, <@${ANA}>`, mentions_nobody: true },
				files: [{ file: expect.any(File), name: "notes.txt" }],
			});
			expect(await copy!.files![0]!.file.text()).toBe("hello, file");
			// The note is the user's own words: whom it names is told.
			expect(note).toEqual({ conversation_id: target.id, nonce: noteNonce, text: "see this" });
		}
	});

	test("a conversation's files are the ones this device decrypted, sealed anew for the other", async () => {
		const sealed = { id: FILE, key: "k", sha256: "s", name: "notes.txt", said: "text/plain", size: 11, url: "/x" };
		opens = () => ({ status: "ready", blob: new Blob([HELLO]), type: "text/plain" });
		const forwarded = message({ attachments: [attachment({ sealed, url: undefined })] });
		const delivery = toChat(GROUP);
		await deliverAll([delivery], forwardSender({ message: forwarded, spaceId: "", channelId: DM }, ""), never());
		expect(delivery.status).toBe("sent");
		expect(opened).toEqual([`${ORIGINAL} ${FILE}`]);
		expect(requests).toEqual([]);
		// Neither its key nor its ID go on: the engine draws the copy's own.
		expect(JSON.stringify(encrypted[0]!.message)).not.toContain('"k"');
		expect(await encrypted[0]!.message.files![0]!.file.text()).toBe("hello, file");
	});

	test("a sticker's goes as its sticker, which beside a text stays out: no reader is shown one there", async () => {
		const sticker = message({ content: null, sticker_attachment_id: "s" });
		await deliverAll([toChat()], forwardSender(inRoom(sticker), ""), never());
		expect(encrypted[0]!.message).toMatchObject({ sticker_attachment_id: "s" });
		expect(encrypted[0]!.message).not.toHaveProperty("text");
		await deliverAll([toChat()], forwardSender(inRoom({ ...sticker, content: "hi" }), ""), never());
		expect(encrypted[1]!.message).toMatchObject({ text: "hi" });
		expect(encrypted[1]!.message).not.toHaveProperty("sticker_attachment_id");
	});

	test("a voice note stays one: its file goes with its waveform and its length", async () => {
		const note = attachment({ filename: "voice-note.webm", content_type: "audio/webm" });
		const spoken = message({ content: null, type: MessageType.Voice, attachments: [note] });
		await deliverAll([toChat()], forwardSender(inRoom(spoken), ""), never());
		expect(encrypted[0]!.message.files).toEqual([{ file: expect.any(File), name: "voice-note.webm", ...WAVE }]);
	});

	test("a file that can't be read, or isn't whole, sends nothing, and the retry reads it again", async () => {
		for (const broken of [new Response("", { status: 404 }), new Response("hello")]) {
			encrypted.length = 0;
			let first = true;
			answer = () => {
				if (!first) return new Response(HELLO);
				first = false;
				return broken;
			};
			const delivery = toChat();
			const sender = forwardSender(inRoom(message({ attachments: [attachment()] })), "");
			await deliverAll([delivery], sender, never());
			expect(delivery.status).toBe("failed");
			expect(delivery.error).toContain("notes.txt");
			expect(encrypted).toEqual([]);
			await deliverAll([delivery], sender, never());
			expect([delivery.status, delivery.error]).toEqual(["sent", ""]);
			expect(encrypted).toHaveLength(1);
		}
	});

	test("one the engine keeps from going says why, as the chat does", async () => {
		engine = async () => {
			throw new CoreError("not_ready", "no group yet");
		};
		const delivery = toChat();
		await deliverAll([delivery], forwardSender(inRoom(message()), ""), never());
		expect(delivery.status).toBe("failed");
		const { t } = await import("$lib/i18n");
		expect(delivery.error).toBe(t("e2e_not_ready"));
	});

	test("a verified contact's changed key is asked about first: a no sends nothing", async () => {
		changed = { [ANA]: { verified: true, change: "c1" } };
		answersYes = false;
		const delivery = toChat();
		const sender = forwardSender(inRoom(message()), "");
		await deliverAll([delivery], sender, never());
		expect(asked).toHaveLength(1);
		expect(asked[0]).toContain("ana");
		expect([delivery.status, encrypted.length]).toEqual(["failed", 0]);
		answersYes = true;
		await deliverAll([delivery], sender, never());
		expect(confirmed).toEqual([[{ user: ANA, change: "c1" }]]);
		expect([delivery.status, encrypted.length]).toEqual(["sent", 1]);
	});

	test("a Cancel stops it, and one whose bytes were all up by then counts as sent", async () => {
		const stops = async (went: boolean) => {
			const stop = new AbortController();
			engine = (_message, signal) =>
				new Promise((_resolve, reject) => signal!.addEventListener("abort", () => reject(signal!.reason)));
			const delivery = toChat();
			if (went) wentAfterAll = { [delivery.nonce]: "id" };
			const all = deliverAll([delivery], forwardSender(inRoom(message()), ""), stop.signal);
			while (encrypted.length === 0) await Bun.sleep(1);
			stop.abort();
			await all;
			expect(discarded).toEqual([delivery.nonce]);
			[encrypted.length, discarded.length] = [0, 0];
			return delivery.status;
		};
		expect(await stops(false)).toBe("failed");
		expect(await stops(true)).toBe("sent");
	});
});

test("what didn't reach a conversation is let go of, so it doesn't go later on its own", async () => {
	const [sent, unsent, noted, room] = [toChat(), toChat(), toChat(), toRoom()];
	Object.assign(sent, { status: "sent", forwarded: true });
	Object.assign(unsent, { status: "failed" });
	Object.assign(noted, { status: "failed", forwarded: true });
	Object.assign(room, { status: "failed" });
	wentAfterAll = { [noted.noteNonce]: "id" };
	// The note's answer was lost, and it went: said to the user.
	expect(await letGoOfForwards([sent, unsent, noted, room])).toBe(1);
	expect(discarded).toEqual([unsent.nonce, noted.noteNonce]);
});
