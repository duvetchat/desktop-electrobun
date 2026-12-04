import type { Message } from "$lib/types";

/** A message list's newest end: how many messages it has, its newest confirmed one, and those being sent. */
export interface ListEnd {
	count: number;
	newest: Message | null;
	sending: number;
	// The last message being sent: the newest of them, as each is added at the end of the list.
	lastSending: Message | null;
}

export function listEnd(messages: Message[]): ListEnd {
	const end: ListEnd = { count: messages.length, newest: null, sending: 0, lastSending: null };
	for (const m of messages) {
		// A message being sent has its nonce for an ID: a random UUID, not in time order as the API's are.
		if (m.id === m.nonce) {
			end.sending++;
			end.lastSending = m;
		} else if (!end.newest || m.id > end.newest.id) {
			end.newest = m;
		}
	}
	return end;
}

/** A message that came to a list's newest end; sent when this window is sending it. */
export interface Arrival {
	message: Message;
	sent: boolean;
}

/**
 * What came to a list's newest end between two of its ends, if anything did: a message this window sends, or
 * else a confirmed one newer than the newest before. A list also grows when scrolling up loads older
 * messages, and those come to its oldest end, wherever the list puts them.
 */
export function arrival(before: ListEnd, after: ListEnd): Arrival | null {
	if (before.count === 0 || after.count <= before.count) return null;
	if (after.sending > before.sending && after.lastSending) return { message: after.lastSending, sent: true };
	if (after.newest && (!before.newest || after.newest.id > before.newest.id)) {
		return { message: after.newest, sent: false };
	}
	return null;
}

export type ArrivalAction = "bottom" | "present" | "unread" | null;

/**
 * What a list does for a message that came: it goes down to it ("bottom") when this window sent it, or when the
 * list follows its bottom (the user is there, looking). Otherwise it stays where the user reads, and someone
 * else's message gets the unread divider ("unread"). The user's own messages that come some other way (their
 * pin notices, what they send from another device) are no news to them, and leave them be.
 *
 * After a jump, while newer messages are still to load below (newerBelow), the list's bottom isn't the room's: what
 * comes there is a page of history the reader scrolls into, which neither takes them to its end nor gets the divider.
 * A message this window sends from there takes the reader to the present ("present"): the list loads the newest
 * messages and goes down to it, rather than to the bottom of the jump's pages.
 *
 * Nor does a message at or before the user's read position (readUpTo), which they have read already: a conversation's
 * call notice of a call they saw, which the API leaves read for them.
 */
export function arrivalAction(
	arrived: Arrival,
	me: string | undefined,
	following: boolean,
	newerBelow = false,
	readUpTo?: string,
): ArrivalAction {
	if (arrived.sent) return newerBelow ? "present" : "bottom";
	if (newerBelow) return null;
	if (following) return "bottom";
	if (readUpTo !== undefined && arrived.message.id <= readUpTo) return null;
	return arrived.message.author_id === me ? null : "unread";
}

/**
 * A room's or a conversation's messages once the API answered a send of this window's: its copy of the message takes
 * the place of the one being sent, whose ID is the send's nonce, and drops any other copy. The list is as it was when
 * the one being sent is gone, which the gateway's event replaced already.
 */
export function withSentMessage<T extends { id: string }>(messages: T[], nonce: string, sent: T): T[] {
	if (!messages.some((m) => m.id === nonce)) return messages;
	return messages.filter((m) => m.id !== sent.id).map((m) => (m.id === nonce ? sent : m));
}

// ── The fade of what comes (#781) ────────────────────────────────────────────
// A message that comes while its chat is on screen fades up into its place (app.css's message-in): someone's, from the
// gateway, and the user's own as they send it. Nothing else a list draws does: the messages a chat opens on, a page of
// history above or below, a jump's, what a resumed session's replay brings, an edit, a reaction, an embed's card.

/** How long a message counts as just come: long enough for every list on screen to draw it, and over long before a
 * list draws it again as history (a jump's pages, a page loaded above). */
export const JUST_CAME_MS = 1000;

const cameAt = new Map<string, number>();

/**
 * Notes a message that just came, by its ID: a gateway event's new message, as it goes into its list (never a resumed
 * session's replay, nor the event that confirms a send of this window's), or the row of the user's own message as they
 * send it (its nonce). Its confirmation then takes its place in the list without coming again.
 */
export function noteCame(id: string, now = Date.now()): void {
	for (const [noted, at] of cameAt) if (now - at > JUST_CAME_MS) cameAt.delete(noted);
	cameAt.set(id, now);
}

/** Whether a message just came (noteCame). */
export function justCame(id: string, now = Date.now()): boolean {
	const at = cameAt.get(id);
	return at !== undefined && now - at <= JUST_CAME_MS;
}

/**
 * The rows of one message list that fade up as it draws them: those of messages that just came (justCame), new to the
 * list since it last drew, each once. Called with each change of the list's messages, before they are drawn, with the
 * chat they are of and whether the list is settled: its visit placed (MessageList's placeVisit), on screen, and at the
 * chat's newest messages rather than a jump's pages. Nothing fades as the list opens on a chat, nor while it isn't
 * settled (shown again, hidden, or below a jump's pages, where what comes is a page of history): it draws what it has
 * at once.
 *
 * A row drawn already doesn't fade again: not as its list draws it again (an edit, a reaction), nor as it comes back a
 * moment later (a jump's pages left it out, and the present's brought it back). Each list follows its own rows: a chat
 * shown in two panes fades a message in both.
 */
export function rowFades(came: (id: string) => boolean = justCame) {
	let chat: string | null = null;
	let drawn = new Set<string>();
	// The rows this list faded, while they still count as just come: after that, came() holds them back by itself.
	let faded = new Set<string>();
	return (at: string, messages: readonly { id: string }[], settled: boolean): string[] => {
		const opened = at !== chat;
		if (opened) {
			chat = at;
			faded = new Set();
		}
		for (const id of faded) if (!came(id)) faded.delete(id);
		const fading =
			settled && !opened
				? messages.flatMap(({ id }) => (!drawn.has(id) && !faded.has(id) && came(id) ? [id] : []))
				: [];
		for (const id of fading) faded.add(id);
		drawn = new Set(messages.map(({ id }) => id));
		return fading;
	};
}
