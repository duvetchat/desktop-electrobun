// What this device's own database holds of a conversation's messages (PLAN-E2E-CLIENTES.md, «La vista de una
// conversación»): the core's rows by the API's IDs, its own messages still being sent, and which of the API's rows a
// conversation draws. The API lists a conversation's messages; their text and files come from here.
import type { CoreHost } from "../host";

/**
 * A message as the core shows it (its `messages`): `waiting` while its copy couldn't be opened, `pending` while it's this
 * device's own still being sent. Times are Unix milliseconds; a message without text (a sticker, a file alone) has none.
 */
export interface ShownMessage {
	conversation_id: string;
	message_id: string | null;
	/** This device's own message's nonce. */
	nonce?: string;
	seq: number | null;
	user_id: string;
	device_id: string;
	sent_at: number;
	edited_at: number | null;
	status: "ok" | "waiting" | "pending";
	text: string | null;
	attachments: unknown[];
	/** Who shared it with this device, when a shared history brought it. */
	shared_by: string | null;
	reply_to: string | null;
}

/** What the core holds of a row: undefined while it hasn't been asked, null when it doesn't hold it. */
export type Held = ShownMessage | null | undefined;

/**
 * What a view reads of one conversation's messages on this device: the row the core holds of each, the text the person
 * typed of their own just sent (until its row is there), and how far the engine applied the conversation's queue: none
 * (undefined) before it did this session, null while this device is out of its group. Never what the API writes.
 */
export interface MessageContent {
	held(id: string): Held;
	/** The text the person typed of their own message, by its ID: only for a row naming them its author (#575, N-M5). */
	typed(id: string, author: string): string | undefined;
	through(): number | null | undefined;
	/**
	 * The number from which this device has had a leaf in the conversation's group (its joined_seq): a row before it that
	 * the device doesn't hold was sent before this device came in, and no queue brings it here (#643). Null, or a reader
	 * without it, while it's unknown.
	 */
	joined?(): number | null;
}

/** The row the core holds of a message, to draw as it: one sent by the author the API names, opened. */
export function shownOf(content: MessageContent, id: string, author: string): ShownMessage | null {
	const row = content.held(id);
	return row?.status === "ok" && row.user_id === author ? row : null;
}

/** The most IDs one `messages` takes. */
const IDS_MOST = 200;

/** The core's rows of these messages of the conversation: none for one it doesn't hold, or one deleted. */
export async function shownMessages(host: CoreHost, conversationId: string, ids: string[]): Promise<ShownMessage[]> {
	const shown: ShownMessage[] = [];
	for (let at = 0; at < ids.length; at += IDS_MOST) {
		const { messages } = await host.handle<{ messages: ShownMessage[] }>({
			...{ cmd: "messages", conversation_id: conversationId, ids: ids.slice(at, at + IDS_MOST) },
		});
		shown.push(...messages);
	}
	return shown;
}

/** This device's own messages of the conversation still being sent, in the order they were made. */
export async function pendingRows(host: CoreHost, conversationId: string): Promise<ShownMessage[]> {
	// A page lists them first, the newest first.
	const { messages } = await host.handle<{ messages: ShownMessage[] }>({
		...{ cmd: "messages", conversation_id: conversationId, limit: 100 },
	});
	return messages.filter((message) => message.status === "pending").reverse();
}

/** Whether the device holds a row of the conversation older than this number: the list pages on to it (Ruling 15). */
export async function heldBefore(host: CoreHost, conversationId: string, seq: number): Promise<boolean> {
	const { messages } = await host.handle<{ messages: ShownMessage[] }>({
		...{ cmd: "messages", conversation_id: conversationId, before: seq, limit: 1 },
	});
	return messages.length > 0;
}

/** The server's notices, which a conversation draws by their own fields: a pin's (2), a call's (3), a share's (4). */
const NOTICE_TYPES = new Set([2, 3, 4]);

/**
 * Whether a conversation draws a row of the API's (#575): a message it numbered, a notice of the server's, or the
 * person's own being sent, whose typed text this client keeps. Any other is no message a member sent: it draws
 * nothing, whatever it carries.
 */
export const drawnRow = (row: Row, typed: (id: string, author: string) => string | undefined) =>
	row.seq !== undefined || NOTICE_TYPES.has(row.type ?? 0) || typed(row.id, row.author_id) !== undefined;

/** What drawnRow reads of a row. */
type Row = { id: string; author_id: string; seq?: number; type?: number };

/**
 * The API's rows of a page as a conversation's list takes them (#575, N-M4): none that's neither numbered nor a notice,
 * whatever ID it carries, as the live event's (connection.ts), so the typed text vouches only for the row this client
 * built, never for one of the API's that names it. What's left to load goes by the page as it came.
 */
export const pageRows = <T extends Row>(rows: T[]): T[] => rows.filter((row) => drawnRow(row, () => undefined));

/**
 * The rows a conversation draws (Ruling 15): none that's neither numbered nor a notice but the person's own being sent
 * (drawnRow); and an encrypted row from before the user joined it (its ID below their membership's) that this device
 * doesn't hold goes, and the one notice above the chat says why (`beforeJoining`). A notice of the server's, a row
 * since, and one the device holds (shared with it) stay. Without the membership, all those stay.
 */
export function drawnRows<T extends Row>(
	rows: T[],
	joinedAs: string | undefined,
	content: Pick<MessageContent, "held" | "typed">,
): { rows: T[]; beforeJoining: boolean } {
	const sent = rows.filter((row) => drawnRow(row, (id, author) => content.typed(id, author)));
	if (!joinedAs) return { rows: sent.length === rows.length ? rows : sent, beforeJoining: false };
	const drawn = sent.filter((row) => row.seq === undefined || row.id > joinedAs || !!content.held(row.id));
	if (drawn.length === rows.length) return { rows, beforeJoining: false };
	return { rows: drawn, beforeJoining: drawn.length < sent.length };
}
