import { describe, expect, mock, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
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
const { currentUser, gatewaySpaces, unreadChannels } = await import("$lib/stores.svelte");
const { sidebar } = await import("$lib/stores/sidebar.svelte");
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
				onNewChat: () => {},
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
				onNewChat: () => {},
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

// A Space's arrow and its menu's button show at rest, as its row is a fold and a menu whatever the pointer does: hidden
// until the pointer came, the … read as missing. Each stands in the column of the Spaces' head's button over it: the
// arrow under Collapse all, the … under Join or create. The head's buttons show at rest too.
test("a Space's arrow and menu button always show, in the columns of the head's Collapse all and Join or create", () => {
	const start = nav.indexOf('<Menu align="start" label={t("shell_space_menu")}>');
	const trigger = nav.slice(start, nav.indexOf('aria-label={t("shell_space_options"', start));
	expect(trigger).toContain(`class="{iconButtonClass('sm')} mr-1"`);
	expect(trigger).not.toContain("opacity-0");
	expect(nav).not.toMatch(/group-hover\/spaces?:|group-focus-within\/spaces?:/);
	// The head: 4 px in from the end, Join or create (26 px) and, 1 px before it, Collapse all (26 px). Its middle is
	// 44 px from the end, and so is the arrow's: the row's 38 px of padding and the arrow's 12.
	const head =
		/<div class="([^"]*)">\s*<h3[^>]*>\{t\("shell_spaces"\)\}<\/h3>\s*<div class="flex items-center gap-px">/.exec(
			nav,
		)?.[1];
	expect(head?.split(/\s+/)).toContain("pr-1");
	expect(nav).toMatch(/flex h-9 w-full items-center gap-\[7px\] rounded-\[10px\] pr-\[38px\] pl-1\.5/);
	const disclosure = readFileSync(join(import.meta.dir, "ui/Disclosure.svelte"), "utf8");
	expect(disclosure.match(/class="size-3 shrink-0 transition-transform/g)).toHaveLength(2);
	expect(disclosure).toContain('<div class="absolute inset-y-0 right-0 z-10 flex items-center {actionsClass}">');
});

// Folded, a Space's row says how many mentions its rooms hold; open, its rooms say it themselves, and the row's chip was
// one more count over the same news.
test("a Space's mention chip shows only while the Space is folded", () => {
	expect(nav).toMatch(/\{#if news\?\.mentions && !open\}\s*\{@render mentionChip\(news\.mentions\)\}/);
	expect(nav).not.toMatch(/\{#if news\?\.mentions\}\s*\{@render mentionChip/);
});

// Who may manage a room or a category has its settings under the pointer, at the row's end, where the row's marks
// are at rest. The keyboard has the row's menu, which holds the same, so the buttons take no stop in the tree.
test("a room's settings and a category's edit and new room show under the pointer, for who may manage them", () => {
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
	// What holds them takes no press either, until the pointer is on the row.
	expect(tree).toContain('actionsClass="pointer-events-none group-hover/head:pointer-events-auto"');
	expect(category.match(/aria-hidden="true"/g)).toHaveLength(2);
	expect(category).toContain("onclick={() => openChannelSettings(row.channel)}");
	// Its +: the create room dialog, with the category picked.
	expect(category).toContain('title={t("shell_room_create")}');
	expect(category).toContain("onclick={() => openCreateChannel(categoryId)}");
	expect(tree).toMatch(
		/export function openCreateChannel\(categoryId: string \| null = null\) \{\s*newChannelCategory = categoryId;/,
	);
});

// #771: the New group button (#767's name for New chat) took a row of its own over the search field. Create takes its
// place in the title line, an icon beside the All · Chats · Spaces switch, as the row's other icons are, and the search
// field moves up under it.
describe("Create", () => {
	const titleLine = nav.slice(
		nav.indexOf("<!-- The sidebar's half of the window's title line"),
		nav.indexOf("<!-- The search field (S-04)"),
	);

	test("is an icon button in the title line, before the filter, with its shortcut in its tooltip", () => {
		const actions = titleLine.slice(titleLine.indexOf('<div class="titlebar-actions'));
		const create = actions.slice(actions.indexOf('<Tooltip text={t("shell_create")}'), actions.indexOf("</Tooltip>"));
		expect(create).toContain('<Tooltip text={t("shell_create")} keys={createKeys}>');
		expect(create).toMatch(/<IconButton\s+\{\.\.\.props\}\s+label=\{t\("shell_create"\)\}/);
		expect(create).toContain('aria-haspopup="dialog"');
		expect(create).toContain('aria-keyshortcuts={createKeys ? (mac ? "Meta+N" : "Control+N") : undefined}');
		expect(create).toContain("<SquarePenIcon size={16} />");
		expect(actions.indexOf('t("shell_create")')).toBeLessThan(actions.indexOf("<SidebarFilterSwitch"));
		// Its press keeps the button, which has the focus back as the chooser closes.
		expect(create).toMatch(/onclick=\{\(e\) => \{\s*createOpener = e\.currentTarget;\s*createOpen = true;\s*\}\}/);
	});

	test("leaves nothing over the search field: New group's button is gone", () => {
		expect(nav).not.toContain("data-new-chat");
		expect(nav).not.toContain("shell_new_chat");
		const head = nav.slice(nav.indexOf("<!-- The search field (S-04)"), nav.indexOf("<!-- The Now section sits"));
		expect(head.match(/<button\b/g)).toHaveLength(1);
		expect(head).toContain("onclick={onOpenSwitcher}");
	});

	test("opens the chooser, which routes each choice into the dialog that makes it", () => {
		expect(nav).toContain("<CreateChooser bind:open={createOpen} bind:opener={createOpener} onPick={createWhat} />");
		expect(nav).toMatch(
			/function createWhat\(choice: CreateChoice\) \{\s*if \(choice === "chat"\) onNewChat\(\);\s*else if \(choice === "group"\) onNewGroup\(\);\s*else showAddSpace = true;\s*\}/,
		);
		// The Spaces' head keeps its + as a shortcut to the same Add a Space.
		expect(nav.match(/onclick=\{\(\) => \(showAddSpace = true\)\}/g)?.length).toBeGreaterThanOrEqual(2);
	});

	test("is drawn, named, and the shortcut's keys are the page's", () => {
		const { body } = render(SpaceNav, {
			props: {
				guilds: [],
				createKeys: "⌘N",
				onSpaceSelect: () => {},
				onRoomSelect: () => {},
				onFriendsSelect: () => {},
				onConversationSelect: () => {},
				onNewGroup: () => {},
				onNewChat: () => {},
				onOpenSwitcher: () => {},
				onFriend: () => {},
			},
		});
		expect(body).toMatch(/<button[^>]*aria-haspopup="dialog"[^>]*data-create="true"[^>]*aria-label="Create"/);
		expect(body).not.toContain("New chat");
		expect(body).not.toContain("New group");
		const page = readFileSync(join(import.meta.dir, "../../routes/app/+page.svelte"), "utf8");
		const spaceNav = page.slice(page.indexOf("<SpaceNav"), page.indexOf("/>", page.indexOf("<SpaceNav")));
		expect(spaceNav).toContain("createKeys={desktopApp ? keysFor(isMac, SHELL_KEYS.create) : undefined}");
		expect(spaceNav).toMatch(/\sbind:createOpen\s/);
	});
});

// The All · Chats · Spaces switch stays, in the sidebar's half of the title line, where Call history and New chat were,
// with Create beside it (#771). The line has little room: the picked option shows its words, the others their icon,
// named for a screen reader and by their tooltip. The dot for an unread side that isn't listed goes with it.
describe("the sidebar's filter", () => {
	const filter = readFileSync(join(import.meta.dir, "SidebarFilterSwitch.svelte"), "utf8");

	test("is in the title line, among its actions, before Hide sidebar", () => {
		const titleLine = nav.slice(
			nav.indexOf("<!-- The sidebar's half of the window's title line"),
			nav.indexOf("<!-- The search field (S-04)"),
		);
		const actions = titleLine.slice(titleLine.indexOf('<div class="titlebar-actions'));
		expect(actions).toMatch(
			/<SidebarFilterSwitch options=\{filterOptions\} bind:value=\{sidebar\.filter\} label=\{t\("shell_sidebar_filter"\)\} \/>/,
		);
		expect(actions.indexOf("<SidebarFilterSwitch")).toBeLessThan(actions.indexOf('t("shell_hide_sidebar")'));
		// Its room can shrink, so a narrow sidebar takes room from the picked option's words rather than the line.
		expect(actions).toMatch(/^<div class="titlebar-actions flex min-w-0 shrink /);
		expect(nav).not.toContain("<Segmented");
	});

	test("shows the picked option's words, and the others' icons, named", () => {
		expect(filter).toContain("aria-label={dot ? `${option.label}, ${dot}` : option.label}");
		expect(filter).toContain("title={option.title}");
		expect(filter).toMatch(
			/\{#if picked\}\s*<span class="min-w-0 truncate \{iconAlone \? 'hidden' : ''\}" bind:this=\{shown\}>\{option\.label\}<\/span>/,
		);
		expect(filter).toContain("<RadioGroup.Root");
	});

	// The picked option's words show whole or not at all (#791). Beside Create, the line leaves them 63 px at the
	// sidebar's default 288 (21 beside macOS's lights), short of Пространства, Keskustelut or Discussions, and next to
	// none in a narrow sidebar. Each time the line's width, the words or their font change, the switch lays the words
	// out as they'd show and holds them to their whole width (wordsFit, recipes.test.ts): cut, the picked option is its
	// icon alone, as wide as the others. A ResizeObserver runs before the frame is drawn, so no cut words are.
	test("shows the picked option's words whole, or its icon alone", () => {
		// The line is the container the switch reads the width of.
		expect(nav).toContain('<div class="@container flex h-[52px] shrink-0 items-center gap-px pr-2">');
		// What has the words tried again as it changes: their whole width and the line's, neither of which their
		// showing or hiding moves.
		expect(filter).toMatch(
			/<span class="invisible absolute right-0" aria-hidden="true" \{@attach tryWords\}>\s*<span class="block w-max" bind:this=\{whole\}>\{option\.label\}<\/span>\s*<span class="block w-\[100cqi\]"><\/span>\s*<\/span>/,
		);
		expect(filter).toContain("for (const ghost of ghosts.children) observer.observe(ghost);");
		// Tried shown, and kept so only when they keep their whole width.
		expect(filter).toMatch(
			/iconAlone = false;\s*flushSync\(\);\s*if \(shown && whole\) \{\s*iconAlone = !wordsFit\(whole\.getBoundingClientRect\(\)\.width, shown\.getBoundingClientRect\(\)\.width\);/,
		);
		expect(filter).toMatch(
			/\{picked && !iconAlone\s*\? 'min-w-0 gap-1\.5 pr-2\.5 pl-2'\s*: 'w-\[30px\] shrink-0 justify-center'\}/,
		);
		// One rule at every width: no query of the sidebar's width besides.
		expect(filter).not.toContain("@max-");
	});

	test("marks the side that isn't listed while something there is unread", () => {
		expect(nav).toContain('filter.value === "chats" && sidebar.filter === "spaces" && unreadChats');
		expect(nav).toContain('filter.value === "spaces" && sidebar.filter === "chats" && unreadRooms');
		// Its words are in the option's name (SidebarFilterSwitch.test.ts): a radio's children are presentational.
		expect(filter).toMatch(/\{#if dot\}\s*<span[^>]*aria-hidden="true"/);
	});
});

// The profile row is the last of the sidebar's foot, and stands beside the message box across the column's edge as
// its equal: the same line over each, the same room over and under, and the same 48 px. Under the message box's field
// the room is the strip that says who's typing (#769), 20 px whether or not anyone types, as the bar has no padding of
// its own there: the foot keeps 20 px under the row, so the field and the row stay level.
test("the profile row is the foot's last row, level with the message box", () => {
	const foot = nav.slice(nav.indexOf("<!-- The sidebar's bottom (S-07)"), nav.indexOf("</nav>"));
	const order = ["<VoiceNoteBar />", "<MediaControls />", "<ProfileRow />"].map((part) => foot.indexOf(part));
	expect(order.every((at) => at !== -1)).toBe(true);
	expect(order).toEqual([...order].sort((x, y) => x - y));
	expect(foot.trimEnd()).toMatch(/<ProfileRow \/>\s*<\/div>$/);
	const classes = (found: RegExpExecArray | null) => found?.[1]?.split(/\s+/) ?? [];
	const footBar = classes(/-->\s*<div class="([^"]*)">/.exec(foot));
	const chat = readFileSync(join(import.meta.dir, "Chat.svelte"), "utf8");
	const chatBar = classes(/bind:this=\{composerEl\}\s+class="([^"]*)"/.exec(chat));
	// The line over each is its top border (#800): the foot's pulled 1 px up over the rows, the bar's grown 1 px up.
	expect(footBar).toEqual(expect.arrayContaining(["border-t", "border-duvet-sb-edge", "-mt-px", "pt-2"]));
	expect(chatBar).toEqual(expect.arrayContaining(["border-t", "border-duvet-line", "pt-2"]));
	// Under the row, 20 px of padding; under the field, the bar's last row, the strip of 20 px, and no padding.
	expect(footBar).toContain("pb-5");
	expect(chatBar.filter((each) => /^(pb|py|p)-/.test(each))).toEqual([]);
	const bar = chat.slice(chat.indexOf("bind:this={composerEl}"), chat.indexOf("<!-- Over a message box"));
	expect(bar.trimEnd()).toMatch(/<TypingIndicator \{channelId\} \/>\s*<\/div>\s*<\/div>$/);
	const indicator = readFileSync(join(import.meta.dir, "TypingIndicator.svelte"), "utf8");
	expect(classes(/<div class="([^"]*)" data-typing-strip/.exec(indicator))).toContain("h-5");
});

// Hidden, the column stays mounted (and isn't drawn), and nothing stands in for it: its foot, always there, is what
// answers Settings' shortcut and the menu bar's Settings… (lib/window-commands.ts keeps one per channel), and its media
// controls mute the user who loses Speak, the sidebar hidden or not.
test("the column's foot, with the user's own profile row, is mounted whether the sidebar shows or not", () => {
	currentUser.set({
		id: "me",
		username: "ana",
		alias: "Ana",
		avatar: null,
		banner: null,
		email_verified: true,
		bio: null,
		flags: 0,
		badges: 0,
		is_bot: false,
		created_at: "",
		updated_at: "",
	});
	try {
		const { body } = render(SpaceNav, {
			props: {
				guilds: [],
				onSpaceSelect: () => {},
				onRoomSelect: () => {},
				onFriendsSelect: () => {},
				onConversationSelect: () => {},
				onNewGroup: () => {},
				onNewChat: () => {},
				onOpenSwitcher: () => {},
				onFriend: () => {},
			},
		});
		// The profile row's own controls: mute, deafen and Settings (#772).
		for (const label of ['aria-label="Mute"', 'aria-label="Deafen"', 'aria-label="Settings"']) {
			expect(body).toContain(label);
		}
	} finally {
		currentUser.set(null);
	}
	// Nothing leaves the foot out: the page mounts the column the same way docked or hidden.
	const page = readFileSync(join(import.meta.dir, "../../routes/app/+page.svelte"), "utf8");
	expect(nav).not.toContain("showUser");
	expect(page).not.toContain("showUser");
});

// The sidebar is there, or hidden by its toggle, the whole of it: hidden, nothing of it is drawn, with no edge left (no
// rail of icons, no gap). It no longer folds itself away and shows over the chat when the pointer comes (Settings'
// Auto-hide), nor comes out on hover: the title line's Show sidebar (⌃⌘S) brings it back.
test("the hidden sidebar leaves no edge, stays hidden under the pointer, and Settings has no Auto-hide", () => {
	const read = (path: string) => readFileSync(join(import.meta.dir, path), "utf8");
	const page = read("../../routes/app/+page.svelte");
	expect(page).toContain("const navDocked = $derived(layoutPrefs.showChannelsSidebar);");
	expect(page).not.toMatch(/onpointerenter|onpointerleave|revealNav|navRevealed|scheduleNavHide/);
	expect(page).toContain('<div class={navDocked ? "h-full w-full min-w-0" : "hidden"}>');
	expect(page).toContain("onShowSidebar={navDocked ? null : toggleSidebar}");
	// No edge: the first column is 0 px wide while the sidebar is hidden, and nothing stands in it.
	expect(page).toContain('style="grid-template-columns: {navDocked ? sidebarWidth : 0}px minmax(0, 1fr)"');
	expect(page).not.toMatch(/SpaceEdge|SIDEBAR_EDGE/);
	expect(existsSync(join(import.meta.dir, "SpaceEdge.svelte"))).toBe(false);
	const settings = read("settings/SettingsScreen.svelte");
	expect(settings).not.toMatch(/spacesColumn|settings_sidebar_|auto-hide/);
	expect(read("../layout-prefs.ts")).not.toMatch(/SpacesColumnMode|prefs\.spacesColumn/);
	expect(read("../../../messages/en.json")).not.toContain('"settings_sidebar_');
});

// Call history went from the title line to a row under Friends, once, under All and Chats. The Spaces filter leaves it
// out with the rest of the Chats.
test("Call history has its row under Friends, which the Spaces filter leaves out", () => {
	const rows = (filter: "all" | "chats" | "spaces") => {
		sidebar.filter = filter;
		const { body } = render(SpaceNav, {
			props: {
				guilds: [],
				onSpaceSelect: () => {},
				onRoomSelect: () => {},
				onFriendsSelect: () => {},
				onConversationSelect: () => {},
				onNewGroup: () => {},
				onNewChat: () => {},
				onOpenSwitcher: () => {},
				onFriend: () => {},
			},
		});
		return body.match(/data-call-history/g)?.length ?? 0;
	};
	try {
		expect(rows("all")).toBe(1);
		expect(rows("chats")).toBe(1);
		expect(rows("spaces")).toBe(0);
	} finally {
		sidebar.filter = "all";
	}
});
