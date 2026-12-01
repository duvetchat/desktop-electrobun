import { describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render } from "svelte/server";
// oxlint-disable-next-line import/no-unassigned-import -- it has Bun load .svelte files compiled for the server
import "./server-render";
import type { GatewayRoom, GatewaySpace, Guild } from "$lib/types";

// UserAvatar draws with facehash-sv, whose package names its entry for the "svelte" condition alone, which Bun doesn't read.
const facehash = await import(join(import.meta.dir, "../../../node_modules/facehash-sv/dist/index.js"));
void mock.module("facehash-sv", () => facehash);
// The stores' .svelte.ts modules use runes, which only Svelte's compiler knows: the value itself, and no effects.
Object.assign(globalThis, {
	$state: <T>(value: T) => value,
	$effect: Object.assign(() => {}, { root: () => () => {} }),
});
const { gatewaySpaces, unreadChannels } = await import("$lib/stores.svelte");
const { default: SpaceNav } = await import("./SpaceNav.svelte");

const nav = readFileSync(join(import.meta.dir, "SpaceNav.svelte"), "utf8");

// The Now section's cards (a call to join, a friend request) sit at the column's foot, right above its bottom block, and
// never float under a short list of rows: the rows' scroller grows into the room the column has left.
test("the rows' scroller grows, so the Now section sits at the column's foot", () => {
	const scroller =
		/<div class="([^"]*\boverflow-y-auto\b[^"]*)"[^>]*>\s*<div class="[^"]*" bind:offsetHeight=\{rowsHeight\}>/.exec(
			nav,
		)?.[1];
	expect(scroller?.split(/\s+/)).toContain("flex-1");
});

// #382: the quiet Spaces' row sat under the quiet Space shown while they were folded, under its whole tree, so it moved
// each time another Space was picked, and its count left that Space out. It's the quiet Spaces' own head now, in one
// place, and the open one shows under it (nav.test.ts has the list's rules, folded and unfolded).
describe("the quiet Spaces' row", () => {
	const room = (spaceId: string, id: string): GatewayRoom => ({
		id,
		space_id: spaceId,
		parent_id: null,
		type: 1,
		name: id,
		description: null,
		position: 0,
		nsfw: false,
		created_at: "",
		updated_at: "",
	});
	const space = (id: string, name: string): GatewaySpace => ({
		id,
		name,
		description: null,
		banner: null,
		owner_id: "me",
		locale: null,
		member_roles: {},
		room_overwrites: [],
		rooms: [room(id, `${id}-general`)],
		members: [],
		roles: [],
		users: [],
		created_at: "",
		updated_at: "",
	});
	const spaces = [space("a", "Alpha"), space("c", "Charlie"), space("d", "Delta"), space("e", "Echo")];
	gatewaySpaces.set(spaces);
	// Alpha has news; the others are quiet.
	unreadChannels.set(new Set(["a-general"]));
	const guilds: Guild[] = spaces.map((s) => ({
		id: s.id,
		name: s.name,
		icon_url: "",
		banner_url: "",
		channels: s.rooms.map((r) => ({ id: r.id, name: r.name, type: "text" as const, position: r.position })),
	}));
	const html = (selectedSpaceId: string | null, isFriendsActive = false) =>
		render(SpaceNav, {
			props: {
				guilds,
				selectedSpaceId,
				isFriendsActive,
				onSpaceSelect: () => {},
				onRoomSelect: () => {},
				onFriendsSelect: () => {},
				onConversationSelect: () => {},
				onNewGroup: () => {},
				onOpenSwitcher: () => {},
				onFriend: () => {},
			},
		}).body;
	const at = (body: string, text: string) => body.indexOf(text);

	test("sits after the Spaces with news, and folds the quiet ones away", () => {
		const body = html(null, true);
		expect(at(body, "Quiet · 3")).toBeGreaterThan(at(body, "Alpha"));
		for (const quiet of ["Charlie", "Delta", "Echo"]) expect(body).not.toContain(quiet);
		expect(body).toMatch(/<button[^>]*aria-expanded="false"[^>]*>(?:<!--[\s\S]*?-->|\s)*<span[^>]*>Quiet · 3<\/span>/);
	});

	test("shows the quiet Space picked while they're folded under it, and still counts them all", () => {
		const body = html("d");
		expect(at(body, "Quiet · 3")).toBeGreaterThan(at(body, "Alpha"));
		expect(at(body, "Delta")).toBeGreaterThan(at(body, "Quiet · 3"));
		expect(body).toContain("d-general");
		expect(body).not.toContain("Charlie");
		expect(body).not.toContain("Echo");
	});

	test("reads the same whichever Space is open", () => {
		for (const open of [null, "a", "c", "d"]) expect(html(open)).toContain("Quiet · 3");
	});
});

// Each category is a disclosure of its own, and the rooms it folds must live inside the panel it names: neither a
// separate list after it nor an empty group.
describe("a Space's categories", () => {
	const CATEGORY = "cat-1";
	const SPACE = "tree-space";
	const guild: Guild = {
		id: SPACE,
		name: "Tree",
		icon_url: "",
		banner_url: "",
		channels: [
			{ id: CATEGORY, name: "Project", type: "category", position: 0 },
			{ id: "general", name: "general", type: "text", position: 0, categoryId: CATEGORY },
		],
	};

	test("put their rooms inside the group their header controls", () => {
		const body = render(SpaceNav, {
			props: {
				guilds: [guild],
				selectedSpaceId: SPACE,
				onSpaceSelect: () => {},
				onRoomSelect: () => {},
				onFriendsSelect: () => {},
				onConversationSelect: () => {},
				onNewGroup: () => {},
				onOpenSwitcher: () => {},
				onFriend: () => {},
			},
		}).body;
		const panel = /aria-controls="(category-[^"]+-panel)"/.exec(body)?.[1];
		expect(typeof panel).toBe("string");
		const group = body.indexOf(`id="${panel}"`);
		expect(group).toBeGreaterThan(body.indexOf("Project"));
		expect(body.indexOf(">general<")).toBeGreaterThan(group);
	});
});

// The hierarchy reads as Space, then its categories, then their rooms. At rest a Space's row is its icon, its name
// and its news: its arrow and its menu's button show with the pointer or the focus on the row itself (not on the tree
// under it), and while its menu is open.
test("a Space's arrow and menu button show only with the pointer or the focus on its row", () => {
	const onRow = /const ON_ROW =\s*"([^"]+)";/.exec(nav)?.[1]?.split(" ");
	expect(onRow).toEqual([
		"opacity-0",
		"group-hover/head:opacity-100",
		"group-focus-within/head:opacity-100",
		"group-has-[[data-state=open]]/head:opacity-100",
	]);
	const start = nav.indexOf('<Menu align="start" label={t("shell_space_menu")}>');
	const trigger = nav.slice(start, nav.indexOf('aria-label={t("shell_space_options"', start));
	expect(trigger).toContain("{ON_ROW}");
	expect(nav).toContain("chevronClass={ON_ROW}");
	// The row is the group, so a pointer over a room of the Space doesn't show them.
	const disclosure = readFileSync(join(import.meta.dir, "ui/Disclosure.svelte"), "utf8");
	expect(disclosure).toContain('<div class="group/head relative flex items-center">');
	expect(disclosure.match(/\{chevronClass\}"/g)).toHaveLength(2);
});

// Who may manage a room or a category has its settings under the pointer, at the row's end, where the row's marks
// are at rest. The keyboard has the row's menu, which holds the same, so the buttons take no stop in the tree.
test("a room's settings and a category's edit show under the pointer, for who may manage them", () => {
	const tree = readFileSync(join(import.meta.dir, "ChannelsSidebar.svelte"), "utf8");
	const room = /\{#if canManage\}\s*<!--[^]*?-->\s*<span\s+class="([^"]*)"\s*>\s*<button([^]*?)<GearSixIcon/.exec(tree);
	expect(room?.[1]?.split(/\s+/)).toEqual(
		expect.arrayContaining([
			"pointer-events-none",
			"opacity-0",
			"group-hover/row:pointer-events-auto",
			"group-hover/row:opacity-100",
		]),
	);
	// The pointer's alone: no stop in the tree, no focus on a press, and not read out.
	expect(room?.[2]).toContain("tabindex={-1}");
	expect(room?.[2]).toContain('aria-hidden="true"');
	expect(room?.[2]).toContain("onmousedown={(e) => e.preventDefault()}");
	expect(room?.[2]).toContain("onclick={() => openChannelSettings(channel)}");
	const category = tree.slice(tree.indexOf("{#snippet actions()}"), tree.indexOf("{#snippet children()}"));
	expect(category).toContain("{#if canManageCategory}");
	for (const each of ["opacity-0", "group-hover/head:opacity-100"]) expect(category).toContain(each);
	// What holds it takes no press either, until the pointer is on the row.
	expect(tree).toContain('actionsClass="pointer-events-none group-hover/head:pointer-events-auto"');
	expect(category).toContain('aria-hidden="true"');
	expect(category).toContain("onclick={() => openChannelSettings(row.channel)}");
});

// The profile row is the last of the sidebar's foot, and stands beside the message box across the column's edge as
// its equal: the same line over each, the same room over and under (8 px and 14 px), and the same 48 px.
test("the profile row is the foot's last row, as tall as the message box's field and level with it", () => {
	const foot = nav.slice(nav.indexOf("<!-- The sidebar's bottom (S-07)"), nav.indexOf("</nav>"));
	const order = ["<VoiceNoteBar />", "<MediaControls />", "<ProfileRow />"].map((part) => foot.indexOf(part));
	expect(order.every((at) => at !== -1)).toBe(true);
	expect(order).toEqual([...order].sort((x, y) => x - y));
	expect(foot.trimEnd()).toMatch(/<ProfileRow \/>\s*<\/div>\s*\{\/if\}$/);
	// The All · Chats · Spaces switch is gone: the sidebar lists Chats and Spaces, both.
	expect(nav).not.toContain("Segmented");
	expect(nav).not.toContain("sidebar.filter");
	const classes = (found: RegExpExecArray | null) => found?.[1]?.split(/\s+/) ?? [];
	const footBar = classes(/\{#if showUser\}\s*<div class="([^"]*)"/.exec(foot));
	const chat = readFileSync(join(import.meta.dir, "Chat.svelte"), "utf8");
	const chatBar = classes(/bind:this=\{composerEl\}\s+class="([^"]*)"/.exec(chat));
	for (const bar of [footBar, chatBar]) {
		expect(bar).toEqual(expect.arrayContaining(["pt-2", "pb-3.5"]));
		expect(bar.some((each) => each.startsWith("shadow-[0_-1px_0_"))).toBe(true);
	}
	const row = readFileSync(join(import.meta.dir, "ProfileRow.svelte"), "utf8");
	expect(row).toMatch(/<StatusMenu\s+class="[^"]*\bh-12\b/);
	const box = readFileSync(join(import.meta.dir, "ChatInput.svelte"), "utf8");
	expect(box).toMatch(/class="bg-duvet-card pointer-events-auto flex min-h-12 /);
	// One line of the box: 16 px at 1.45 with 12.4 px over and under is 48 px, and so is a 34 px button with 7.
	expect(box).toMatch(/contenteditable="true"[^]*?\bpy-\[12\.4px\] text-\[16px\] leading-\[1\.45\]/);
	expect(box.match(/my-\[7px\] grid size-\[34px\]/g)).toHaveLength(8);
});

// The logo at the head of the title line says how many friends are online, and opens Friends. It sits in the title
// line, where a press drags the window unless what's pressed is one of the line's actions.
test("the title line's logo opens Friends, says how many are online, and doesn't drag the window", () => {
	const at = nav.indexOf("data-friends-online");
	const button = nav.slice(nav.lastIndexOf("<button", at), nav.indexOf(">", nav.indexOf("onclick=", at)));
	expect(button).toContain("titlebar-actions");
	expect(button).toContain("onclick={onFriendsSelect}");
	expect(button).toContain('aria-label={t("shell_friends_online", { count: onlineFriendCount })}');
	// macOS has no logo there: with no friend online, there's nothing to show or press.
	expect(nav.slice(0, at)).toContain('{#if shell.chrome !== "mac" || onlineFriendCount > 0}');
});
