import { afterAll, beforeAll, expect, jest, spyOn, test } from "bun:test";
import { get } from "svelte/store";
import { openGateway, type TestGateway } from "$lib/api/ws/test-gateway";
import { justCame } from "$lib/arrivals";
import { MessageType, type Message } from "$lib/types";

// The messages the gateway brings that fade up as their list draws them (#781, lib/arrivals.ts): one that comes into a
// list the app has, a room's or a conversation's, and not the event that confirms a send of this window's, which takes
// the place of its row, nor what a resumed session's replay brings, which came while the connection was down.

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

/** test-gateway.ts's socket, as the connection opens each. */
interface Socket {
	onopen: (() => void) | null;
	onmessage: ((event: { data: string }) => void) | null;
	onclose: (() => void) | null;
}
const current = (): Socket => Reflect.get(globalThis.WebSocket, "last");
// The gateway numbers its events across a session's sockets: a resume asks from the last one.
let seq = 0;
function receive(socket: Socket, type: string, data: unknown) {
	socket.onmessage?.({ data: JSON.stringify({ event: "payload", op: 1, d: { type, data }, s: ++seq }) });
}

const ME = "01920000-0000-7000-8000-00000000b0b0";
const ALICE = "01920000-0000-7000-8000-00000000a11c";
const ROOM = "01a15f8c-0000-7000-8000-000000000001";
const CONV = "01a15f8c-0000-7000-8000-000000000002";
const message = (n: number) => `01a15f8c-${String(n).padStart(4, "0")}-7000-8000-000000000000`;
const fromAlice = (n: number) => ({ id: message(n), room_id: ROOM, author_id: ALICE, content: `message ${n}` });
// A row of the room's list as the app has it.
const listed = (n: number, fields: Partial<Message> = {}): Message => ({
	id: message(n),
	content: `message ${n}`,
	type: MessageType.Text,
	author_id: ALICE,
	author_name: "alice",
	author_avatar_url: null,
	author_is_bot: false,
	created_at: "",
	updated_at: "",
	...fields,
});
const addToRoom = (row: Message) =>
	stores.channelMessages.update((all) => ({ ...all, [ROOM]: [...(all[ROOM] ?? []), row] }));

const fetchSpy = spyOn(globalThis, "fetch");
let gateway: TestGateway;
let socket: Socket;
let releaseRoom: () => void;
let releaseConv: () => void;

beforeAll(async () => {
	fetchSpy.mockImplementation((async (_input: string | URL | Request) => Response.json([])) as typeof fetch);
	localStorage.setItem("duvet_session_token", "access");
	gateway = await openGateway();
	socket = current();
	receive(socket, "READY", { user: { id: ME, username: "me" }, sessionToken: "session", guild_ids: [] });
	// The room's and the conversation's lists are on screen.
	releaseRoom = stores.channelMessages.keep(ROOM);
	releaseConv = stores.dmMessages.keep(CONV);
});

afterAll(() => {
	releaseRoom();
	releaseConv();
	gateway.close();
	fetchSpy.mockRestore();
});

test("a message that comes to a room or a conversation just came", () => {
	receive(socket, "MESSAGE_CREATE", fromAlice(1));
	receive(socket, "DM_MESSAGE_CREATE", {
		id: message(2),
		conversation_id: CONV,
		author_id: ALICE,
		content: "",
		seq: 1,
	});
	expect(justCame(message(1))).toBe(true);
	expect(justCame(message(2))).toBe(true);
});

test("a bot's message to the user alone too", () => {
	receive(socket, "MESSAGE_CREATE", { ...fromAlice(3), flags: 64 });
	expect(justCame(message(3))).toBe(true);
});

test("not the event that confirms a send of this window's: its row came as it was sent", () => {
	const nonce = "f1d2c3b4-0000-4000-8000-000000000000";
	addToRoom(listed(0, { id: nonce, nonce, author_id: ME, content: "mine" }));
	receive(socket, "MESSAGE_CREATE", { id: message(4), room_id: ROOM, author_id: ME, content: "mine", nonce });
	expect(get(stores.channelMessages)[ROOM]!.map((m) => m.id)).toContain(message(4));
	expect(justCame(message(4))).toBe(false);
});

test("not a message listed already, whose event's copy takes its place", () => {
	addToRoom(listed(5));
	receive(socket, "MESSAGE_CREATE", fromAlice(5));
	expect(justCame(message(5))).toBe(false);
});

test("not what a resumed session's replay brings; what comes after it, again", () => {
	jest.useFakeTimers();
	try {
		// The socket drops, and the next one asks to resume the session.
		socket.onclose?.();
		jest.advanceTimersByTime(3000);
		socket = current();
		socket.onopen?.();
		receive(socket, "MESSAGE_CREATE", fromAlice(6));
		receive(socket, "DM_MESSAGE_CREATE", {
			id: message(7),
			conversation_id: CONV,
			author_id: ALICE,
			content: "",
			seq: 2,
		});
		expect(get(stores.channelMessages)[ROOM]!.map((m) => m.id)).toContain(message(6));
		expect(justCame(message(6))).toBe(false);
		expect(justCame(message(7))).toBe(false);
		// The answer to the heartbeat the gateway queued behind the replay: the session resumed.
		socket.onmessage?.({ data: JSON.stringify({ event: "heartbeat_ack" }) });
		receive(socket, "MESSAGE_CREATE", fromAlice(8));
		expect(justCame(message(8))).toBe(true);
	} finally {
		jest.useRealTimers();
	}
});

test("a session that couldn't resume replays nothing: from its READY, what comes just came", () => {
	jest.useFakeTimers();
	try {
		socket.onclose?.();
		jest.advanceTimersByTime(3000);
		socket = current();
		socket.onopen?.();
		receive(socket, "READY", { user: { id: ME, username: "me" }, sessionToken: "session", guild_ids: [] });
		receive(socket, "MESSAGE_CREATE", fromAlice(9));
		expect(justCame(message(9))).toBe(true);
	} finally {
		jest.useRealTimers();
	}
});
