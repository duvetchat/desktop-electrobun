import type { Channel, Tab } from "$lib/types";

/**
 * What the user pinned to the top of the sidebar's lists, saved on this device: a list of keys in the order they pinned
 * them, `space:<id>` for a Space and `conv:<id>` for a direct message or a group, as the mobile app names its own pins
 * (its `pinKey`). A room isn't pinned here.
 */
export const PINS_KEY = "duvet.nav.pinned.v2";

/** Where the pinned Spaces were saved while only a Space could be pinned (#416): a list of their bare IDs. It is read
 * while PINS_KEY holds nothing yet, so those pins carry over. */
export const OLD_PINNED_SPACES_KEY = "duvet.nav.pinned.v1";

const SPACE_PIN = "space:";
const CHAT_PIN = "conv:";

/** The IDs of the pinned Spaces and of the pinned chats (direct messages and groups), each in the order pinned. */
export type Pins = { spaces: string[]; chats: string[] };

/** What the Now section at the column's foot has folded or opened, which stays so until the user changes it. */
export const NOW_PREFS_KEY = "duvet.nav.now.v1";

/** Its voice rooms and its online friends folded to their headings, and every voice room listed past the busiest. */
export type NowPrefs = { roomsFolded: boolean; friendsFolded: boolean; allRooms: boolean };

export const defaultNowPrefs: NowPrefs = { roomsFolded: false, friendsFolded: false, allRooms: false };

/** The Now section's prefs a saved value holds, each one it lacks (or holds something else in) at its default. */
export function parseNowPrefs(raw: string | null): NowPrefs {
	const prefs = { ...defaultNowPrefs };
	if (!raw) return prefs;
	try {
		const parsed: unknown = JSON.parse(raw);
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return prefs;
		if ("roomsFolded" in parsed && typeof parsed.roomsFolded === "boolean") prefs.roomsFolded = parsed.roomsFolded;
		if ("friendsFolded" in parsed && typeof parsed.friendsFolded === "boolean")
			prefs.friendsFolded = parsed.friendsFolded;
		if ("allRooms" in parsed && typeof parsed.allRooms === "boolean") prefs.allRooms = parsed.allRooms;
		return prefs;
	} catch {
		return prefs;
	}
}

/** The pinned IDs, or the pins' keys, a saved list holds; anything else in it (or a value that isn't JSON) is dropped. */
export function parsePinned(raw: string | null): string[] {
	if (!raw) return [];
	try {
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		return [...new Set(parsed.filter((id): id is string => typeof id === "string"))];
	} catch {
		return [];
	}
}

/**
 * The pins a saved value holds (PINS_KEY); a key that names neither a Space nor a chat is dropped. With nothing saved
 * there yet (null), the pins are the Spaces saved under the old key.
 */
export function parsePins(raw: string | null, oldSpaces: string | null = null): Pins {
	if (raw === null) return { spaces: parsePinned(oldSpaces), chats: [] };
	const keys = parsePinned(raw);
	const idsOf = (prefix: string) =>
		keys.filter((key) => key.startsWith(prefix) && key.length > prefix.length).map((key) => key.slice(prefix.length));
	return { spaces: idsOf(SPACE_PIN), chats: idsOf(CHAT_PIN) };
}

/** The pins as they are saved: the Spaces' keys, then the chats'. */
export function pinKeys(pins: Pins): string[] {
	return [...pins.spaces.map((id) => SPACE_PIN + id), ...pins.chats.map((id) => CHAT_PIN + id)];
}

export type SpaceGroups = {
	pinned: string[];
	news: string[];
	quiet: string[];
};

/**
 * The spaces column's groups. A pinned space shows under Pinned, in the order it was pinned; any other one under With
 * news while it has an unread room or a mention, and under Quiet otherwise, both in the gateway's order. Each space
 * shows once, and the IDs of spaces the user is no longer in are left out.
 */
export function groupSpaces(spaceIds: string[], pinned: string[], hasNews: (spaceId: string) => boolean): SpaceGroups {
	const present = new Set(spaceIds);
	const pinnedIds = pinned.filter((id) => present.has(id));
	const rest = spaceIds.filter((id) => !pinnedIds.includes(id));
	return {
		pinned: pinnedIds,
		news: rest.filter((id) => hasNews(id)),
		quiet: rest.filter((id) => !hasNews(id)),
	};
}

/** A row of the spaces column's list: a Space, or the quiet Spaces' own row, which folds them and counts them. */
export type SpaceListRow = { kind: "space"; id: string } | { kind: "quiet"; count: number };

/**
 * The spaces column's list (#382): the pinned Spaces and those with news, then, while any Space is quiet, the quiet
 * Spaces' row, then the quiet Spaces it shows: all of them unfolded, or else only the open one (the Space the focused
 * pane is in), under the row, where it sits among them. The row has one place and one count whichever Space is open.
 */
export function spaceListRows(groups: SpaceGroups, quietOpen: boolean, openSpaceId: string | null): SpaceListRow[] {
	const space = (id: string): SpaceListRow => ({ kind: "space", id });
	const shownQuiet = quietOpen ? groups.quiet : groups.quiet.filter((id) => id === openSpaceId);
	const quietRow: SpaceListRow[] = groups.quiet.length > 0 ? [{ kind: "quiet", count: groups.quiet.length }] : [];
	return [...groups.pinned.map(space), ...groups.news.map(space), ...quietRow, ...shownQuiet.map(space)];
}

/**
 * The sidebar's chats in two groups (#416): the pinned ones, in the order they were pinned, which head the list, and
 * the rest in the list's own order (the latest message first). A pinned chat the user is no longer in is left out.
 */
export function groupChats<Chat extends { id: string }>(
	chats: readonly Chat[],
	pinned: readonly string[],
): { pinned: Chat[]; rest: Chat[] } {
	const byId = new Map(chats.map((chat) => [chat.id, chat]));
	return {
		pinned: pinned.map((id) => byId.get(id)).filter((chat): chat is Chat => chat !== undefined),
		rest: chats.filter((chat) => !pinned.includes(chat.id)),
	};
}

/**
 * How well a query matches a name, higher being better, or null when it doesn't: the name starting with it beats a
 * word of it starting with it, which beats the query anywhere in it, which beats its letters in order with gaps.
 * Case and accents don't count. An empty query matches everything equally.
 */
export function fuzzyScore(query: string, text: string): number | null {
	const q = fold(query.trim());
	if (!q) return 0;
	const t = fold(text);
	if (t === q) return 1000;
	if (t.startsWith(q)) return 800 - t.length;
	const at = t.indexOf(q);
	if (at > 0 && /[\s\-_./#@]/.test(t[at - 1]!)) return 600 - at;
	if (at > 0) return 400 - at;
	// Its letters in order: fewer gaps between them score higher.
	let ti = 0;
	let gaps = 0;
	for (const ch of q) {
		const found = t.indexOf(ch, ti);
		if (found === -1) return null;
		if (found !== ti) gaps++;
		ti = found + 1;
	}
	return 200 - gaps * 10 - t.length;
}

function fold(s: string): string {
	return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** The items that match a query, best first; ties keep their order. */
export function rankByQuery<T>(items: T[], query: string, textOf: (item: T) => string): T[] {
	return items
		.map((item, index) => ({ item, index, score: fuzzyScore(query, textOf(item)) }))
		.filter((r): r is { item: T; index: number; score: number } => r.score !== null)
		.sort((a, b) => b.score - a.score || a.index - b.index)
		.map((r) => r.item);
}

type RoomLike = { id: string; type: string; voiceUsers?: unknown[] };

export type SpaceNews = {
	/** The mentions of the user waiting in its rooms. */
	mentions: number;
	/** Whether any of its text rooms has messages the user hasn't read. */
	unread: boolean;
	/** The people in its voice rooms. */
	inVoice: number;
};

/** What a space's row shows about its rooms, the ones the user can see. */
export function spaceNews(
	rooms: RoomLike[],
	unreadRooms: Set<string>,
	mentionCounts: Record<string, number>,
): SpaceNews {
	let mentions = 0;
	let unread = false;
	let inVoice = 0;
	for (const room of rooms) {
		if (room.type === "text") {
			mentions += mentionCounts[room.id] ?? 0;
			if (unreadRooms.has(room.id) || mentionCounts[room.id]) unread = true;
		} else if (room.type === "voice") {
			inVoice += room.voiceUsers?.length ?? 0;
		}
	}
	return { mentions, unread, inVoice };
}

/** The rooms' unread marks, mentions and read positions once a space's are all read (spaceReadAll), and the acks that
 * tell the API so. */
export type SpaceRead = {
	acks: { roomId: string; messageId: string }[];
	unread: Set<string>;
	mentions: Record<string, number>;
	lastRead: Record<string, string>;
};

/**
 * A space's Mark all as read, as the mobile app's: each of its text rooms its row counts as news (spaceNews: unread, or
 * with mentions) loses its unread mark and its mentions, and is acked at the newest message known there (`newest`, ""
 * when none is), which becomes its read position, so its unread divider doesn't come back when it opens. One whose newest
 * message isn't known only loses its marks.
 */
export function spaceReadAll(
	rooms: RoomLike[],
	read: { unread: Set<string>; mentions: Record<string, number>; lastRead: Record<string, string> },
	newest: (roomId: string) => string,
): SpaceRead {
	const unread = new Set(read.unread);
	const mentions = { ...read.mentions };
	const lastRead = { ...read.lastRead };
	const acks: SpaceRead["acks"] = [];
	for (const room of rooms) {
		if (room.type !== "text" || (!unread.has(room.id) && !mentions[room.id])) continue;
		unread.delete(room.id);
		delete mentions[room.id];
		const messageId = newest(room.id);
		if (!messageId) continue;
		acks.push({ roomId: room.id, messageId });
		if (messageId > (lastRead[room.id] ?? "")) lastRead[room.id] = messageId;
	}
	return { acks, unread, mentions, lastRead };
}

/**
 * The focused pane's tabs, which the spaces column lists on top when the open chats are a vertical list, and the folded
 * edge shows: each with its tab's menu (#753), as the title bar's strip has it.
 */
export type OpenChats = {
	tabs: Tab[];
	activeChannelId: string | null;
	onActivate: (channelId: string) => void;
	onClose: (channelIds: string[]) => void;
	onReorder: (tabs: OpenChats["tabs"]) => void;
	/** Two of the pane's tabs side by side: the first stays, the second moves to a pane on its right. */
	onSplitWith: (keepId: string, moveId: string) => void;
	/** Opens the quick switcher to pick a chat to open beside. */
	onSplitWithChat: () => void;
	/** Puts a split back into one pane, its chats as tabs; null without a split. */
	onSeparate: (() => void) | null;
};

/** A Space's rooms as its column lists them: those in no category, then each category with its rooms, each by position
 * (a tie keeps the order given). A room whose category isn't among them shows nowhere, so it's left out. */
export type RoomColumn = { topLevel: Channel[]; categories: { category: Channel; rooms: Channel[] }[] };

const byPosition = (a: Channel, b: Channel) => a.position - b.position;

export function roomColumn(channels: Channel[]): RoomColumn {
	const rooms = channels.filter((c) => c.type !== "category");
	return {
		topLevel: rooms.filter((c) => !c.categoryId).sort(byPosition),
		categories: channels
			.filter((c) => c.type === "category")
			.sort(byPosition)
			.map((category) => ({ category, rooms: rooms.filter((c) => c.categoryId === category.id).sort(byPosition) })),
	};
}

/** A Space's first text room in its column's order (roomColumn), which a click on the Space opens when none of its tabs
 * is open; null when it has none. */
export function firstTextRoom(channels: Channel[]): Channel | null {
	const { topLevel, categories } = roomColumn(channels);
	return [...topLevel, ...categories.flatMap((c) => c.rooms)].find((c) => c.type === "text") ?? null;
}

/** Whether a click on the Space whose rooms the column has open folds them: only while the focused pane shows one of
 * its rooms (activeChannelId). With anything else there (a conversation, another Space's room, nothing), the click
 * takes the user to the Space instead (spaceLanding). */
export function clickFoldsSpace(channels: Channel[], activeChannelId: string | null): boolean {
	return !!activeChannelId && channels.some((c) => c.id === activeChannelId);
}
