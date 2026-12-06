import { describe, expect, mock, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { render } from "svelte/server";
import { drawnHeight, tags } from "./server-render";
import { GROUP_HEADING, MEMBER_ROW, MEMBER_ROW_GAP } from "$lib/members";
import type { GatewayRole, GatewaySpace, GatewayUser, MemberOnSidebar } from "$lib/types";

// UserAvatar draws with facehash-sv, whose package names its entry for the "svelte" condition alone, which Bun doesn't read.
const facehash = await import(join(import.meta.dir, "../../../node_modules/facehash-sv/dist/index.js"));
void mock.module("facehash-sv", () => facehash);
// The stores' .svelte.ts modules the list imports use $state, which only Svelte's compiler knows: the value itself here.
Object.assign(globalThis, { $state: <T>(value: T) => value });
const { default: MemberList, spaceMembers } = await import("./MemberList.svelte");

const source = (file: string) => readFileSync(join(import.meta.dir, file), "utf8");

// #205 took the user's own typing off their row of the members column, where Chat kept it with the others' notices,
// and with it from everywhere. Their own row now shows it again from a store of its own (ownTyping), the one place it
// shows. What a browser checked against a running app, kept here.
test("the members column shows the others' typing as the rows and tabs do, and the user's own on their own row", () => {
	const list = source("MemberList.svelte");
	expect(list).toContain("const typers = $derived(channelId ? ($typingNow[channelId] ?? []) : []);");
	expect(list).toContain("const ownRecording = $derived(channelId ? $ownTyping[channelId] : undefined);");
	expect(list).toMatch(
		/function isTyping\(userId: string\): boolean \{\s*if \(userId === \$currentUser\?\.id\) return ownRecording !== undefined;\s*return typers\.some\(\(u\) => u\.user_id === userId\);/,
	);
	expect(list).not.toContain("$typingUsers");
	// Chat notes the user's own typing apart from the others' notices, which the rows, the tabs and its line read.
	const chat = source("Chat.svelte");
	expect(chat).toContain("noteOwnTyping(channelId, recording);");
	expect(chat).not.toContain("typingUsers.update");
});

// Every file under a folder, its subfolders' too.
function filesUnder(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
		entry.isDirectory() ? filesUnder(join(dir, entry.name)) : [join(dir, entry.name)],
	);
}

test("nothing but the members column reads the user's own typing", () => {
	const src = join(import.meta.dir, "..", "..");
	const readers = filesUnder(src)
		.filter((file) => /\.(svelte|ts)$/.test(file) && !file.endsWith(".test.ts"))
		.filter((file) => readFileSync(file, "utf8").includes("ownTyping"))
		.map((file) => relative(src, file).split(sep).join("/"))
		.sort();
	expect(readers).toEqual(["lib/components/MemberList.svelte", "lib/stores.svelte.ts"]);
});

// #327: the members list mounted every row loaded, a whole Space's once scrolled through, each with its avatar, banner
// and popover. It mounts the rows in view, with spacers that keep the list's height, so its scroll and its pages below
// stay as they were.
describe("a long members list", () => {
	const person = (n: number): MemberOnSidebar => ({
		id: `user-${String(n).padStart(4, "0")}`,
		member_id: `member-${n}`,
		username: `user${String(n).padStart(4, "0")}`,
		raw_username: `user${n}`,
		avatar_url: null,
		banner_url: null,
		status: "online",
		mobile_only: false,
		badges: 0,
		is_bot: false,
		is_owner: false,
		bio: "",
		status_text: null,
		status_emoji: null,
		roles: [],
	});

	test("mounts the rows in view, and keeps the list's height with spacers", async () => {
		const members = Array.from({ length: 500 }, (_, i) => person(i));
		const props = { members, spaceId: "space" };
		const html = render(MemberList, { props }).body;
		const rows = new Set(html.match(/user0\d{3}/g) ?? []);
		expect(rows.size).toBeGreaterThan(10);
		expect(rows.size).toBeLessThan(80);
		expect(html).toContain("Online — 500");
		// The rows below the view are a spacer of their height.
		const elements = await tags(MemberList, props);
		const spacers = elements.filter((t) => /^height: \d+px/.test(t.attributes.style ?? ""));
		expect(spacers.map((t) => t.attributes.style)).toEqual([`height: ${(500 - rows.size) * MEMBER_ROW}px`]);
		// Which rows are in view and the spacers' heights go by MEMBER_ROW and GROUP_HEADING, so a row with the gap below
		// it, and a heading, are drawn at those heights. With rows of 48 px counted at 56, the rows below the top spacer
		// moved 8 px down each time one left the view (#429); a gap left out of the count would move them 1 px (#770).
		expect(drawnHeight(elements.find((t) => "data-popover-trigger" in t.attributes)) + MEMBER_ROW_GAP).toBe(MEMBER_ROW);
		expect(drawnHeight(elements.find((t) => t.attributes.class?.includes("sticky")))).toBe(GROUP_HEADING);
	});

	// #770: members' rows touched, and two banners one after the other read as one block. A row is 44 px now, with a
	// 1 px gap below it, drawn by the element around the row, outside the banner: a whole px, as half of one draws
	// unevenly from one display's scale to another's.
	test("draws each row 44 px tall, with a 1 px gap below it", async () => {
		const banner = (n: number) => ({ ...person(n), banner_url: `https://api.test/attachments/banner-${n}` });
		const elements = await tags(MemberList, { members: [banner(1), banner(2)], spaceId: "space" });
		const rows = elements.filter((t) => "data-popover-trigger" in t.attributes);
		expect(rows.map(drawnHeight)).toEqual([44, 44]);
		expect(rows.map((row) => elements[elements.indexOf(row) - 1]?.attributes.class)).toEqual(["pb-px", "pb-px"]);
		expect(MEMBER_ROW_GAP).toBe(1);
	});

	test("follows its scroller, the element around it that scrolls, and lets go of it", () => {
		const list = source("MemberList.svelte");
		expect(list).toContain('scroller.addEventListener("scroll", measure, { passive: true });');
		expect(list).toContain('scroller.removeEventListener("scroll", measure);');
		expect(list).toContain("new ResizeObserver(measure)");
	});
});

// #327: spaceMembers, which the members column and the faces in a pane's bar read, looked each member's user and each
// of their roles up with find: quadratic in the members loaded, at every presence.
test("a Space's members are built without a scan per member", () => {
	const noFind = <T>(items: T[]): T[] =>
		Object.assign(items, {
			find() {
				throw new Error("find");
			},
		});
	const user = (n: number): GatewayUser => ({
		id: `user-${n}`,
		username: `user${n}`,
		email_verified: true,
		alias: null,
		avatar: null,
		banner: null,
		bio: null,
		flags: 0,
		badges: 0,
		is_bot: false,
		created_at: "",
		updated_at: "",
	});
	const role = (id: string, position: number): GatewayRole => ({
		id,
		space_id: "space",
		name: id,
		color_from: null,
		color_via: null,
		color_to: null,
		flags: 0,
		permissions: 0,
		created_at: "",
		updated_at: "",
		hoisted: false,
		position,
	});
	const space: GatewaySpace = {
		id: "space",
		name: "Space",
		description: null,
		banner: null,
		owner_id: "user-1",
		locale: null,
		member_roles: { "user-2": ["space", "mods", "admins"] },
		room_overwrites: [],
		rooms: [],
		members: [1, 2, 3].map((n) => ({
			id: `member-${n}`,
			space_id: "space",
			user_id: `user-${n}`,
			alias: null,
			created_at: "",
			updated_at: "",
		})),
		roles: noFind([role("space", 0), role("mods", 1), role("admins", 2)]),
		users: noFind([1, 2].map(user)),
		created_at: "",
		updated_at: "",
	};
	const members = spaceMembers(space);
	// A member whose user isn't loaded is left out, as before.
	expect(members.map((m) => [m.id, m.member_id, m.is_owner])).toEqual([
		["user-1", "member-1", true],
		["user-2", "member-2", false],
	]);
	expect(members[1]!.roles.map((r) => r.id)).toEqual(["admins", "mods", "space"]);
});

// #845: a member's custom status's emoji goes after their name and its tags, the whole status in its tooltip, and the
// line under the name keeps the status's text alone.
describe("a member's custom status", () => {
	const ID = "0192d3e0-0000-7000-8000-0000000000f1";
	const owner = (status: Pick<MemberOnSidebar, "status_text" | "status_emoji">): MemberOnSidebar => ({
		...{ id: ID, member_id: "member-f1", username: "Fern", raw_username: "fern", avatar_url: null, banner_url: null },
		...{ status: "online", mobile_only: false, badges: 0, is_bot: true, is_owner: true, roles: [], bio: "" },
		...status,
	});
	const drawn = (status: Pick<MemberOnSidebar, "status_text" | "status_emoji">) =>
		tags(MemberList, { members: [owner(status)], spaceId: "space" });
	const isLine = (tag: { attributes: Record<string, string> }) =>
		tag.attributes.class === "text-duvet-ink2 truncate text-[11.5px] leading-4";

	test("has its emoji after the name, the BOT tag and the crown, and its text alone on the line under it", async () => {
		const elements = await drawn({ status_text: "Away", status_emoji: "🌴" });
		const at = (found: (tag: (typeof elements)[number]) => boolean) => elements.findIndex(found);
		const bot = at((t) => t.name === "span" && !!t.attributes.class?.includes("rounded-[5px]"));
		const crown = at((t) => !!t.attributes.class?.includes("text-duvet-crown"));
		const emoji = at((t) => t.name === "img" && t.attributes.alt === "🌴");
		const line = at(isLine);
		expect(bot).toBeGreaterThan(-1);
		expect([bot < crown, crown < emoji, emoji < line]).toEqual([true, true, true]);
		expect(elements[emoji]?.attributes.title).toBe("🌴 Away");
		expect(elements[emoji]?.attributes.class).toContain("size-[1em]");
		// The emoji shows once, after the name: none on the line under it.
		expect(elements.filter((t) => t.name === "img" && t.attributes.alt === "🌴")).toHaveLength(1);
		const html = render(MemberList, { props: { members: [owner({ status_text: "Away", status_emoji: "🌴" })] } }).body;
		expect(html.replace(/<!--.*?-->/g, "")).toContain('text-[11.5px] leading-4">Away</span>');
	});

	test("an emoji alone leaves the line under the name to what they're doing", async () => {
		const { userActivities } = await import("$lib/stores.svelte");
		userActivities.set({ [ID]: [{ name: "Chess" }] });
		const status = { status_text: null, status_emoji: "🌴" };
		const elements = await drawn(status);
		expect(elements.find((t) => t.name === "img" && t.attributes.alt === "🌴")?.attributes.title).toBe("🌴");
		expect(elements.filter(isLine).map((t) => t.name)).toEqual(["p"]);
		expect(render(MemberList, { props: { members: [owner(status)] } }).body).toContain(">Chess</p>");
		userActivities.set({});
	});

	test("of an offline member dims with the BOT tag and the crown", async () => {
		const elements = await tags(MemberList, {
			members: [{ ...owner({ status_text: null, status_emoji: "🌴" }), status: "offline" }],
			spaceId: "space",
		});
		const emoji = elements.find((t) => t.name === "img" && t.attributes.alt === "🌴");
		expect(emoji?.attributes.class?.split(" ")).toContain("opacity-60");
	});
});
