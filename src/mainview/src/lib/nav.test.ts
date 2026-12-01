import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	clickFoldsSpace,
	defaultNowPrefs,
	firstTextRoom,
	fuzzyScore,
	groupChats,
	groupSpaces,
	parseNowPrefs,
	parsePinned,
	parsePins,
	pinKeys,
	rankByQuery,
	roomColumn,
	spaceListRows,
	spaceNews,
	spaceReadAll,
	type SpaceListRow,
} from "$lib/nav";
import { defaultLayoutPrefs, parseLayoutPrefs } from "$lib/layout-prefs";
import { closeTabsIn, makeLeaf } from "$lib/pane";
import type { Channel, Tab } from "$lib/types";

describe("groupSpaces", () => {
	test("pinned first, in pin order, then news and quiet", () => {
		const news = new Set(["b", "d"]);
		const groups = groupSpaces(["a", "b", "c", "d", "e"], ["e", "a"], (id) => news.has(id));
		expect(groups.pinned).toEqual(["e", "a"]);
		expect(groups.news).toEqual(["b", "d"]);
		expect(groups.quiet).toEqual(["c"]);
	});

	// #57: the column has no folders of its own; a space that isn't pinned shows where the gateway's order puts it.
	test("the spaces that aren't pinned keep the gateway's order", () => {
		const news = new Set(["z", "a"]);
		const groups = groupSpaces(["z", "m", "a", "q", "b"], ["q"], (id) => news.has(id));
		expect(groups.news).toEqual(["z", "a"]);
		expect(groups.quiet).toEqual(["m", "b"]);
		expect(Object.keys(groups).sort()).toEqual(["news", "pinned", "quiet"]);
	});

	test("spaces the user left are left out", () => {
		const groups = groupSpaces(["a"], ["gone"], () => false);
		expect(groups.pinned).toEqual([]);
		expect(groups.quiet).toEqual(["a"]);
	});

	// The folders the old server rail saved, under duvet.guildFolders.v1, are no longer read by the column.
	test("the saved folders aren't read", () => {
		const read = (file: string) => readFileSync(join(import.meta.dir, file), "utf8");
		for (const file of ["nav.ts", "nav-prefs.svelte.ts", "components/SpaceNav.svelte", "components/SpaceEdge.svelte"]) {
			expect(read(file)).not.toContain("guildFolders");
			expect(read(file)).not.toMatch(/folders/i);
		}
	});
});

// #382: the quiet Spaces' row sat under the quiet Space shown while they were folded, under its whole tree, so it moved
// each time another Space was picked, and it counted the quiet Spaces but that one.
describe("the spaces column's list", () => {
	const groups = { pinned: ["p"], news: ["n1", "n2"], quiet: ["q1", "q2", "q3"] };
	const listed = (rows: SpaceListRow[]) => rows.map((r) => (r.kind === "space" ? r.id : `quiet row: ${r.count}`));
	const rowAt = (rows: SpaceListRow[]) => rows.findIndex((r) => r.kind === "quiet");

	test("folded, the quiet Spaces wait behind their row, after the pinned ones and those with news", () => {
		expect(listed(spaceListRows(groups, false, null))).toEqual(["p", "n1", "n2", "quiet row: 3"]);
		expect(listed(spaceListRows(groups, false, "n1"))).toEqual(["p", "n1", "n2", "quiet row: 3"]);
	});

	test("unfolded, they're all listed under their row, in their order", () => {
		expect(listed(spaceListRows(groups, true, null))).toEqual(["p", "n1", "n2", "quiet row: 3", "q1", "q2", "q3"]);
	});

	test("a quiet Space picked while they're folded shows under the row, which stays where it was and counts them all", () => {
		const before = spaceListRows(groups, false, "n1");
		const after = spaceListRows(groups, false, "q2");
		expect(listed(after)).toEqual(["p", "n1", "n2", "quiet row: 3", "q2"]);
		expect(rowAt(after)).toBe(rowAt(before));
	});

	test("folding hides every quiet Space but the open one, which stays under the row", () => {
		const unfolded = spaceListRows(groups, true, "q3");
		const folded = spaceListRows(groups, false, "q3");
		expect(listed(folded)).toEqual(["p", "n1", "n2", "quiet row: 3", "q3"]);
		// The row keeps its place and its count, folded or not, whichever Space is open.
		expect(rowAt(folded)).toBe(rowAt(unfolded));
		expect(folded[rowAt(folded)]).toEqual(unfolded[rowAt(unfolded)]!);
	});

	test("has no quiet row without quiet Spaces", () => {
		expect(listed(spaceListRows({ pinned: [], news: ["n1"], quiet: [] }, false, "n1"))).toEqual(["n1"]);
	});
});

// #416: a direct message or a group is pinned to the top of the chats, as a Space is to the top of the Spaces.
describe("the chats, with pins", () => {
	const chats = ["c1", "c2", "c3", "c4", "c5"].map((id) => ({ id }));
	const ids = (list: { id: string }[]) => list.map((chat) => chat.id);

	test("the pinned ones head the list in pin order, and the others keep the list's order", () => {
		const groups = groupChats(chats, ["c4", "c2"]);
		expect(ids(groups.pinned)).toEqual(["c4", "c2"]);
		expect(ids(groups.rest)).toEqual(["c1", "c3", "c5"]);
	});

	test("without pins the list is as it came", () => {
		expect(groupChats(chats, [])).toEqual({ pinned: [], rest: chats });
	});

	test("a pinned chat the user is no longer in is left out", () => {
		const groups = groupChats(chats, ["gone", "c5"]);
		expect(ids(groups.pinned)).toEqual(["c5"]);
		expect(ids(groups.rest)).toEqual(["c1", "c2", "c3", "c4"]);
	});
});

describe("saved values", () => {
	test("pinned IDs drop duplicates and anything that isn't one", () => {
		expect(parsePinned('["a", 1, "b", "a"]')).toEqual(["a", "b"]);
		expect(parsePinned("{")).toEqual([]);
		expect(parsePinned(null)).toEqual([]);
	});

	// The keys the mobile app pins a chat under (its pinKey: conv:<id>, room:<id>), with space:<id> for a Space. A room
	// isn't pinned on the desktop.
	test("the pins are the Spaces and the chats among the saved keys, each in pin order", () => {
		const saved = '["conv:c2", "space:s1", "conv:c1", "space:s2", "conv:c2"]';
		expect(parsePins(saved)).toEqual({ spaces: ["s1", "s2"], chats: ["c2", "c1"] });
	});

	test("a key of another kind, or without an ID, isn't a pin", () => {
		expect(parsePins('["room:r1", "s1", "space:", "conv:", 7, "conv:c1"]')).toEqual({ spaces: [], chats: ["c1"] });
		expect(parsePins("{")).toEqual({ spaces: [], chats: [] });
	});

	test("the pins are saved as their keys, and read back the same", () => {
		const pins = { spaces: ["s2", "s1"], chats: ["c1", "c3"] };
		expect(pinKeys(pins)).toEqual(["space:s2", "space:s1", "conv:c1", "conv:c3"]);
		expect(parsePins(JSON.stringify(pinKeys(pins)))).toEqual(pins);
	});

	test("the Spaces pinned before chats could be carry over, until pins are saved", () => {
		const old = '["s1", "s2"]';
		expect(parsePins(null, old)).toEqual({ spaces: ["s1", "s2"], chats: [] });
		// Once pins are saved, they are the pins: unpinning every Space doesn't bring the old ones back.
		expect(parsePins("[]", old)).toEqual({ spaces: [], chats: [] });
		expect(parsePins('["conv:c1"]', old)).toEqual({ spaces: [], chats: ["c1"] });
		expect(parsePins(null)).toEqual({ spaces: [], chats: [] });
	});

	test("the Now section's prefs keep their booleans, and anything else is at its default", () => {
		expect(parseNowPrefs('{"roomsFolded":true,"allRooms":true}')).toEqual({
			roomsFolded: true,
			friendsFolded: false,
			allRooms: true,
		});
		expect(parseNowPrefs('{"friendsFolded":"yes","roomsFolded":1}')).toEqual(defaultNowPrefs);
		expect(parseNowPrefs("[true]")).toEqual(defaultNowPrefs);
		expect(parseNowPrefs("{")).toEqual(defaultNowPrefs);
		expect(parseNowPrefs(null)).toEqual(defaultNowPrefs);
	});

	test("layout prefs from before the modes keep their panels and get the default modes", () => {
		expect(parseLayoutPrefs('{"showMembersSidebar":false,"showChannelsSidebar":true}')).toEqual({
			showChannelsSidebar: true,
			openChats: "tabs",
			keyboardNavigation: false,
			membersColumn: { rooms: true, groups: true },
		});
		expect(parseLayoutPrefs('{"keyboardNavigation":true}').keyboardNavigation).toBe(true);
		expect(parseLayoutPrefs('{"keyboardNavigation":"yes"}').keyboardNavigation).toBe(false);
		expect(parseLayoutPrefs('{"openChats":"vertical"}')).toMatchObject({ openChats: "vertical" });
		expect(parseLayoutPrefs('{"openChats":3}')).toMatchObject({ openChats: "tabs" });
		// The spaces column's mode is gone with its auto-hide: one saved as auto-hide is read past, and the column is
		// there, or hidden by the sidebar's toggle.
		const autoHidden = parseLayoutPrefs('{"spacesColumn":"auto-hide","showChannelsSidebar":true}');
		expect(autoHidden).toEqual(defaultLayoutPrefs);
		expect(Object.keys(autoHidden)).not.toContain("spacesColumn");
		expect(parseLayoutPrefs("[]")).toEqual(defaultLayoutPrefs);
	});

	// The members column is back beside the chat (#409), open per kind of chat. Builds before the redesign (#357) saved
	// it as one mode for every room (Auto, Shown or Hidden), and the switch before it: both are read past, and the column
	// is open, as it is by default.
	test("a members column saved before the redesign, as a mode or as the old switch, is read past", () => {
		for (const saved of [
			'{"membersColumn":"shown","showMembersSidebar":true}',
			'{"membersColumn":"hidden","showMembersSidebar":false}',
			'{"membersColumn":"auto","showMembersSidebar":true}',
			'{"membersColumn":"sometimes"}',
			'{"membersColumn":true}',
			'{"showMembersSidebar":false}',
		]) {
			const prefs = parseLayoutPrefs(saved);
			expect(prefs, saved).toEqual(defaultLayoutPrefs);
			expect(prefs.membersColumn, saved).toEqual({ rooms: true, groups: true });
			expect(Object.keys(prefs), saved).not.toContain("showMembersSidebar");
		}
		// What was saved beside it keeps its value.
		expect(parseLayoutPrefs('{"membersColumn":"hidden","showMembersSidebar":false,"openChats":"vertical"}')).toEqual({
			...defaultLayoutPrefs,
			openChats: "vertical",
		});
	});
});

describe("fuzzyScore", () => {
	test("a prefix beats a word start, which beats a substring, which beats scattered letters", () => {
		const prefix = fuzzyScore("gen", "general")!;
		const word = fuzzyScore("gen", "design-general")!;
		const inside = fuzzyScore("gen", "regency")!;
		const scattered = fuzzyScore("gnl", "general")!;
		expect(prefix).toBeGreaterThan(word);
		expect(word).toBeGreaterThan(inside);
		expect(inside).toBeGreaterThan(scattered);
	});

	test("case and accents don't count; letters out of order don't match", () => {
		expect(fuzzyScore("BOGOTA", "Bogotá Night Runners")).not.toBeNull();
		expect(fuzzyScore("lareneg", "general")).toBeNull();
	});

	test("ranking keeps the order of equal matches", () => {
		expect(rankByQuery(["b-general", "general", "a-general"], "general", (s) => s)).toEqual([
			"general",
			"b-general",
			"a-general",
		]);
	});
});

describe("spaceNews", () => {
	test("sums mentions, marks unread text rooms and counts people in voice", () => {
		const rooms = [
			{ id: "t1", type: "text" },
			{ id: "t2", type: "text" },
			{ id: "v1", type: "voice", voiceUsers: [{}, {}] },
			{ id: "c1", type: "category" },
		];
		expect(spaceNews(rooms, new Set(["t2"]), { t1: 2, c1: 9 })).toEqual({ mentions: 2, unread: true, inVoice: 2 });
		expect(spaceNews(rooms, new Set(), {})).toEqual({ mentions: 0, unread: false, inVoice: 2 });
	});
});

describe("spaceReadAll", () => {
	const rooms = [
		{ id: "t1", type: "text" },
		{ id: "t2", type: "text" },
		{ id: "t3", type: "text" },
		{ id: "v1", type: "voice", voiceUsers: [] },
		{ id: "c1", type: "category" },
	];
	const newest: Record<string, string> = { t1: "m19", t2: "m29", t3: "m39", v1: "m49" };

	test("each room the space's row counts as news is acked at its newest message, which becomes its read position", () => {
		const read = spaceReadAll(
			rooms,
			{ unread: new Set(["t1", "v1", "elsewhere"]), mentions: { t2: 3, dm: 1 }, lastRead: { t1: "m10", t3: "m30" } },
			(id) => newest[id] ?? "",
		);
		expect(read.acks).toEqual([
			{ roomId: "t1", messageId: "m19" },
			{ roomId: "t2", messageId: "m29" },
		]);
		// The space has no news left; another space's rooms and the conversations keep theirs, and a voice room is no news.
		expect(spaceNews(rooms, read.unread, read.mentions)).toEqual({ mentions: 0, unread: false, inVoice: 0 });
		expect(read.unread).toEqual(new Set(["v1", "elsewhere"]));
		expect(read.mentions).toEqual({ dm: 1 });
		// A room read already (t3) keeps its read position.
		expect(read.lastRead).toEqual({ t1: "m19", t2: "m29", t3: "m30" });
	});

	test("a room whose newest message isn't known only loses its marks, and what was there isn't changed in place", () => {
		const unread = new Set(["t1"]);
		const mentions = { t1: 2 };
		const lastRead = { t1: "m10" };
		const read = spaceReadAll(rooms, { unread, mentions, lastRead }, () => "");
		expect(read).toEqual({ acks: [], unread: new Set(), mentions: {}, lastRead: { t1: "m10" } });
		expect(unread).toEqual(new Set(["t1"]));
		expect(mentions).toEqual({ t1: 2 });
	});

	test("a space with no news is left as it is", () => {
		const read = spaceReadAll(
			rooms,
			{ unread: new Set(["elsewhere"]), mentions: {}, lastRead: {} },
			(id) => newest[id] ?? "",
		);
		expect(read.acks).toEqual([]);
		expect(read.unread).toEqual(new Set(["elsewhere"]));
	});
});

describe("closeTabsIn", () => {
	const tab = (id: string): Tab => ({ channelId: id, channelName: id, channelType: "text", spaceId: "s" });

	test("the tab after the closed active one takes its place, or else the one before", () => {
		const leaf = makeLeaf([tab("a"), tab("b"), tab("c")], "b");
		expect(closeTabsIn(leaf, ["b"]).activeChannelId).toBe("c");
		expect(closeTabsIn({ ...leaf, activeChannelId: "c" }, ["c"]).activeChannelId).toBe("b");
		expect(closeTabsIn(leaf, ["a"])).toEqual({ tabs: [tab("b"), tab("c")], activeChannelId: "b" });
		expect(closeTabsIn(leaf, ["a", "b", "c"])).toEqual({ tabs: [], activeChannelId: null });
	});
});

// A click on a Space opens its first text room in the column's order (DISENO-CLIC-EN-SPACE.md), which the column
// itself shows its rooms in.
const channel = (id: string, type: Channel["type"], position: number, categoryId?: string): Channel => ({
	id,
	name: id,
	type,
	position,
	categoryId,
});

describe("the rooms' column order", () => {
	test("rooms without a category first, then each category, each by position", () => {
		const column = roomColumn([
			channel("c2", "category", 1),
			channel("b", "text", 1, "c1"),
			channel("t2", "text", 2),
			channel("c1", "category", 0),
			channel("a", "voice", 0, "c1"),
			channel("t1", "text", 0),
			channel("d", "text", 0, "c2"),
		]);
		expect(column.topLevel.map((r) => r.id)).toEqual(["t1", "t2"]);
		expect(column.categories.map((c) => [c.category.id, c.rooms.map((r) => r.id)])).toEqual([
			["c1", ["a", "b"]],
			["c2", ["d"]],
		]);
	});

	test("a room whose category isn't listed is left out, as the column leaves it out", () => {
		const column = roomColumn([channel("x", "text", 0, "gone"), channel("t", "text", 1)]);
		expect(column.topLevel.map((r) => r.id)).toEqual(["t"]);
		expect(column.categories).toEqual([]);
	});
});

describe("firstTextRoom", () => {
	test("the first text room in the column's order, past voice rooms and categories", () => {
		const rooms = [
			channel("v", "voice", 0),
			channel("c1", "category", 0),
			channel("b", "text", 1, "c1"),
			channel("a", "voice", 0, "c1"),
		];
		expect(firstTextRoom(rooms)?.id).toBe("b");
	});

	test("a room without a category comes before a category's, whatever their positions", () => {
		const rooms = [channel("c1", "category", 0), channel("in", "text", 0, "c1"), channel("top", "text", 5)];
		expect(firstTextRoom(rooms)?.id).toBe("top");
	});

	test("none in a Space without text rooms, nor a room whose category isn't listed", () => {
		expect(firstTextRoom([channel("v", "voice", 0), channel("c1", "category", 0)])).toBeNull();
		expect(firstTextRoom([channel("x", "text", 0, "gone")])).toBeNull();
	});
});

describe("clickFoldsSpace", () => {
	const rooms = [channel("r1", "text", 0), channel("r2", "voice", 1)];

	test("a click on the open Space folds it while the focused pane shows one of its rooms", () => {
		expect(clickFoldsSpace(rooms, "r1")).toBe(true);
		expect(clickFoldsSpace(rooms, "r2")).toBe(true);
	});

	test("with a conversation, another Space's room or nothing there, it takes the user to the Space instead", () => {
		expect(clickFoldsSpace(rooms, "conversation-1")).toBe(false);
		expect(clickFoldsSpace(rooms, "other-space-room")).toBe(false);
		expect(clickFoldsSpace(rooms, null)).toBe(false);
	});
});
