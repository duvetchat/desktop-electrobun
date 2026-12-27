import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRawSnippet } from "svelte";
import { render } from "svelte/server";
import { tags } from "./server-render";
import { MessageType, type MemberOnSidebar, type Message } from "$lib/types";

// UserAvatar draws with facehash-sv, whose package names its entry for the "svelte" condition alone, which Bun doesn't read.
const facehash = await import(join(import.meta.dir, "../../../node_modules/facehash-sv/dist/index.js"));
mock.module("facehash-sv", () => facehash);
// The stores' .svelte.ts modules the list imports use $state, which only Svelte's compiler knows: the value itself here.
// And the page a message's Duvet links are read against (window.location).
Object.assign(globalThis, {
	$state: <T>(value: T) => value,
	window: globalThis,
	location: new URL("http://localhost:5173/app"),
});
const { default: MessageList } = await import("./MessageList.svelte");
const { currentUser } = await import("$lib/stores.svelte");

const source = (file: string) => readFileSync(join(import.meta.dir, file), "utf8");
const intro = createRawSnippet(() => ({ render: () => "<p>The start of #general.</p>" }));
const message: Message = {
	id: "0190a3b2-0000-7000-8000-00000000aaaa",
	content: "Welcome to Alpha.",
	type: 0,
	author_id: "0190a3b2-0000-7000-8000-000000000002",
	author_name: "Ana",
	author_avatar_url: null,
	author_is_bot: false,
	created_at: "2026-11-01T10:00:00Z",
	updated_at: "2026-11-01T10:00:00Z",
};
const retry = () => {};
type Props = { messages?: Message[]; isInitialLoading?: boolean; retryFirstPage?: (() => void) | null };
const props = (p: Props) => ({ messages: [], channelId: "room", intro, ...p });
const shown = (p: Props) => render(MessageList, { props: props(p) }).body;
const FAILED = "Couldn't load messages";

// A room's or a conversation's first page that failed (an error, or no answer in 20 s) left an empty list, which showed
// the chat's start as if it had no messages, until its next visit.
describe("a chat whose first page failed", () => {
	test("says so in its empty list, with Try again, rather than showing the chat's start", async () => {
		const html = shown({ retryFirstPage: retry });
		expect(html).toContain(FAILED);
		expect(html).not.toContain("The start of #general.");
		const buttons = (await tags(MessageList, props({ retryFirstPage: retry }))).filter((t) => t.name === "button");
		expect(buttons).toHaveLength(1);
		expect(html).toMatch(/<button[^>]*>\s*Try again\s*<\/button>/);
	});

	test("shows the skeleton again while Try again asks for the page", () => {
		const html = shown({ retryFirstPage: retry, isInitialLoading: true });
		expect(html).not.toContain(FAILED);
		expect(html).toContain("animate-pulse");
	});

	test("shows what came meanwhile (a message sent, or one that arrived) rather than the failure", () => {
		const html = shown({ retryFirstPage: retry, messages: [message] });
		expect(html).not.toContain(FAILED);
		expect(html).toContain("Welcome to Alpha.");
	});

	test("a first page that came back empty shows the chat's start, as before", () => {
		const html = shown({});
		expect(html).toContain("The start of #general.");
		expect(html).not.toContain(FAILED);
	});

	test("a room and a conversation mark it as their first page fails, and Try again asks for that page again", () => {
		const pane = source("PaneView.svelte");
		expect(pane).toMatch(
			/loadedChannels\.delete\(channelId\);\s*channelLoadFailed\[channelId\] = true;\s*channelInitialLoading\[channelId\] = false;/,
		);
		expect(pane).toContain(
			"retryFirstPage={node.activeChannelId && channelLoadFailed[node.activeChannelId] ? retryActiveRoom : null}",
		);
		expect(pane).toMatch(/function retryActiveRoom\(\) \{[^}]*loadFirstPage\(node\.activeChannelId\);/);
		const conversation = source("ConversationView.svelte");
		expect(conversation).toMatch(
			/loadMessages\(\)\.then\(\(loaded\) => \{\s*if \(gone\) return;\s*loadFailed = !loaded;/,
		);
		expect(conversation).toContain("retryFirstPage={loadFailed ? loadFirstPage : null}");
		expect(source("Chat.svelte")).toMatch(/<MessageList\b[\s\S]*?\{retryFirstPage\}[^/]*\/>/);
	});
});

// A group's call that ended before the user joined the group never rang them (#261): its notice, and a reply's quote of
// it, say who started it, without a red phone. A call after they joined, which they weren't in, they missed.
describe("a group's call notices", () => {
	const ME = "0190a3b2-0000-7000-8000-000000000001";
	const ANA = message.author_id;
	const BEA = "0190a3b2-0000-7000-8000-000000000003";
	const GROUP = "0190a3b2-0000-7000-8000-00000000c0c0";
	// Each member's membership ID, minted as they joined: the user joined between the two calls, after their account.
	const member = (id: string, memberId: string, username: string): MemberOnSidebar => ({
		id,
		member_id: memberId,
		username,
		raw_username: username,
		avatar_url: null,
		banner_url: null,
		status: "online",
		mobile_only: false,
		badges: 0,
		is_bot: false,
		is_owner: false,
		roles: [],
		bio: "",
		status_text: null,
		status_emoji: null,
	});
	const members = [
		member(ANA, "0190a3b0-0000-7000-8000-00000000000a", "Ana"),
		member(BEA, "0190a3b0-0000-7000-8000-00000000000b", "Bea"),
		member(ME, "0190a3c2-0000-7000-8000-0000000b0000", "me"),
	];
	const notice = (id: string, participants: string[]): Message => ({
		...message,
		id,
		content: null,
		type: MessageType.Call,
		call: { participants, started_at: "2026-11-01T10:00:00Z", ended_at: "2026-11-01T10:20:00Z" },
	});
	const before = notice("0190a3c1-0000-7000-8000-00000000ca11", [ANA, BEA]);
	const after = notice("0190a3c3-0000-7000-8000-00000000ca12", [ANA, BEA]);
	const reply: Message = {
		...message,
		id: "0190a3c4-0000-7000-8000-00000000bbbb",
		content: "Sorry I missed it",
		author_id: BEA,
		author_name: "Bea",
		referenced_message: {
			type: 0,
			message_id: before.id,
			room_id: null,
			space_id: null,
			content: null,
			author_id: ANA,
			author_name: "Ana",
			author_avatar: null,
			created_at: before.created_at,
		},
	};
	beforeEach(() =>
		currentUser.set({
			id: ME,
			username: "me",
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
		}),
	);
	afterEach(() => currentUser.set(null));

	// The list's text, and its phones: how many, and how many are red.
	async function reads(messages: Message[]) {
		const p = { messages, channelId: GROUP, spaceId: "", members, intro };
		const text = render(MessageList, { props: p }).body.replace(/<[^>]*>/g, "");
		const phones = (await tags(MessageList, p)).filter(
			(t) => t.name === "svg" && !!t.attributes.class?.includes("lucide-phone"),
		);
		const red = phones.filter((t) => t.attributes.class!.split(/\s+/).includes("text-duvet-danger"));
		return { text, phones: phones.length, red: red.length };
	}
	const BEFORE_SAYS = "Ana started a call that lasted 20 minutes.";

	test("one from before the user joined says who started it, without a red phone", async () => {
		expect(await reads([before])).toEqual({ text: expect.stringContaining(BEFORE_SAYS), phones: 1, red: 0 });
		expect((await reads([notice(before.id, [ANA])])).text).toContain("Ana started a call. No one answered.");
	});

	test("a reply's quote of it says the same", async () => {
		const quoted = await reads([before, reply]);
		expect(quoted.text.split(BEFORE_SAYS)).toHaveLength(3);
		expect(quoted).toMatchObject({ phones: 2, red: 0 });
	});

	test("one from after, which the user wasn't in, they missed", async () => {
		expect(await reads([after])).toEqual({
			text: expect.stringContaining("You missed a call from Ana that lasted 20 minutes."),
			phones: 1,
			red: 1,
		});
	});

	// A thread's dialog opens on a click, which a render on the server can't make: its root and its quotes read their
	// notices as the list does.
	test("a thread reads them as the list does", () => {
		for (const file of ["MessageList.svelte", "MessagePreview.svelte"]) {
			const calls = source(file).match(/callNotice\([^)]*\)/g) ?? [];
			expect(calls.length).toBeGreaterThan(0);
			for (const call of calls) expect(call).toEndWith(", joined)");
		}
	});
});

// #319: bits-ui's Portal mounts what it holds as it's created, open or not: every message row mounted its reaction
// picker's portal under <body>, with its popover's state, for a picker nobody opened. A row's mounts only while open.
test("a row's reaction picker mounts its portal only while it's open", () => {
	const list = readFileSync(join(import.meta.dir, "MessageList.svelte"), "utf8");
	// One hover bar for the user's messages and the others' (#357): one picker.
	const guarded = list.match(/\{#if reactingMessageId === message\.id\}\s*<Popover\.Portal>/g) ?? [];
	expect(guarded).toHaveLength(1);
	expect(list.match(/<Popover\.Portal>/g)).toHaveLength(1);
	// And so does its More menu's, and while it leaves (#822): left mounted, scrolling a long chat with the pointer over
	// it kept 75 MB of menus (#357).
	expect(list.match(/\{#if moreMenuShown === message\.id\}\s*<DropdownMenu\.Portal>/g)).toHaveLength(1);
	expect(list).toContain("const moreMenuShown = $derived(moreMenuFor ?? moreMenuHold?.dataset.message ?? null);");
	expect(list.match(/<DropdownMenu\.Portal>/g)).toHaveLength(1);
});

// #322: these lists kept their messages in $state, which Svelte 5 makes deep proxies (a signal for each property read,
// a proxy for each nested object), for lists only ever replaced whole.
test("pins, a thread's messages and search results are kept as they are, not as deep proxies", () => {
	// A room's pins as messages, a conversation's as the API lists them (their text read from the device as they draw).
	const pins = source("PinnedMessages.svelte");
	expect(pins).toContain("let roomPins = $state.raw<Message[]>([]);");
	expect(pins).toContain("let conversationPins = $state.raw<DirectMessage[]>([]);");
	const list = source("MessageList.svelte");
	expect(list).toContain("let threadMessages = $state.raw<Message[]>([]);");
	expect(list).toContain("let threadRootMessage = $state.raw<Message | null>(null);");
	expect(source("MessageSearch.svelte")).toContain("let results = $state.raw<Result[]>([]);");
});

// The re-review of task 16: a conversation's thread asks the device for its messages' rows and their quotes', as it
// draws (a quote whose message isn't in the chat's list would draw no text), and draws each through what it holds.
// #613: its rows are the API's answer as the list builds its own (lib/threads.ts' conversationThread), with the
// conversation's members, never the API's message as it came.
test("a conversation's thread asks for its quotes with its messages, as it draws", () => {
	const list = source("MessageList.svelte");
	expect(list).toMatch(
		/const quoted = threadRows\.flatMap\(\(m\) => m\.referenced_message\?\.message_id \?\? \[\]\);\s*want\(channelId, \[\.\.\.threadRows\.map\(\(m\) => m\.id\), \.\.\.quoted\]\);/,
	);
	expect(list).toContain("conversationThread(threadRows, inConversation, contentOf(channelId, $currentUser?.id))");
	expect(list).toContain("if (isConversation) threadRows = await getConversationMessageThread(channelId, message.id);");
});

// #324: the list's sort made two Dates per comparison, every time the list changed.
test("the list's sort reads each message's date once", () => {
	const list = readFileSync(join(import.meta.dir, "MessageList.svelte"), "utf8");
	expect(list).toContain(".map((m, i) => ({ m, i, at: Date.parse(m.created_at) }))");
	expect(list).toContain("return b.at - a.at;");
	expect(list).not.toContain("new Date(b.m.created_at)");
});

// #326: every row mounted its action toolbar, hidden until hovered: the reaction popover's state, six or seven buttons and
// their icons, for each message of the list.
describe("a row's action toolbar", () => {
	test("isn't mounted until its row is hovered", () => {
		const me = "0190a3b2-0000-7000-8000-000000000001";
		currentUser.set({
			id: me,
			username: "me",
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
		const mine = {
			...message,
			id: "0190a3b2-0000-7000-8000-00000000bbbb",
			author_id: me,
		};
		const html = shown({ messages: [message, mine] });
		currentUser.set(null);
		expect(html).toContain("Welcome to Alpha.");
		expect(html).not.toContain('aria-label="Reply"');
		expect(html).not.toContain('aria-label="Edit message"');
		expect(html).not.toContain('aria-label="Add reaction"');
	});

	test("shows on the row the pointer is on, followed from the list by one handler, and while its picker is open", () => {
		const list = source("MessageList.svelte");
		expect(list).toContain("onmouseover={hoverRow}");
		expect(list).toContain("hoveredMessageId = row?.dataset.messageId ?? null;");
		// Also while its More menu is open or leaving (#822), and on the row the keyboard's focus is in. One condition
		// (barShown), which each layout's row asks: bubbles and flat rows.
		expect(list).toMatch(
			/\{@const barShown =\s*\(hoveredMessageId === message\.id \|\|\s*focusedMessageId === message\.id \|\|\s*reactingMessageId === message\.id \|\|\s*moreMenuShown === message\.id\) &&\s*!isPending &&/,
		);
		expect(list.match(/\{:else if barShown\}\s*\{@render hoverBar\(/g)).toHaveLength(2);
		expect(list).not.toContain("hidden group-hover:flex");
		expect(list).not.toContain("group-hover/row:flex");
	});

	// #357: the keyboard reaches the bar too (lib/message-focus.ts), by one tab stop for the whole list.
	test("shows on the message the keyboard's focus is in, and the list has one tab stop", () => {
		const list = source("MessageList.svelte");
		for (const handler of ["onfocusin={focusRow}", "onfocusout={blurRow}"]) expect(list).toContain(handler);
		// The window (#865) reads the way a key goes first.
		expect(list).toMatch(/onkeydown=\{\(e\) => \{\s*headKey\(e\);\s*rowKeys\(e\);\s*\}\}/);
		// Every layout's row is the stop or is reached from it: a notice, a flat row, a bubble's row.
		expect(
			list.match(/data-message-id=\{message\.id\}\s*tabindex=\{tabStopId === message\.id \? 0 : -1\}/g),
		).toHaveLength(3);
		// A click's focus mounts nothing: only the keyboard's.
		expect(list).toContain('e.target.matches(":focus-visible")');
	});
});

// A conversation's history shared with a member (PLAN-E2E-CLIENTES.md, Task 30): the notice the API posts (type 4) says
// who shared how far back with whom, "you" to whom it went. It's a notice: nobody edits or pins it, and a reply to it
// mentions nobody (isNotice).
describe("a shared history's notice", () => {
	const ME = "0190a3b2-0000-7000-8000-000000000001";
	const BEA = "0190a3b2-0000-7000-8000-000000000003";
	const member = (id: string, username: string): MemberOnSidebar => ({
		...{ id, member_id: id, username, raw_username: username, avatar_url: null, banner_url: null, status: "online" },
		...{ mobile_only: false, badges: 0, is_bot: false, is_owner: false, roles: [], bio: "" },
		...{ status_text: null, status_emoji: null },
	});
	const members = [member(message.author_id, "Ana"), member(BEA, "Bea"), member(ME, "me")];
	const shared = (to: string, range: string): Message => ({
		...message,
		id: "0190a3c1-0000-7000-8000-00000000ab01",
		content: null,
		type: MessageType.HistoryShare,
		history_share: { to_user_id: to, range },
	});
	const drawn = (notice: Message) =>
		render(MessageList, { props: { ...props({ messages: [notice] }), members } }).body.replaceAll("&#39;", "'");
	beforeEach(() =>
		currentUser.set({
			...{ id: ME, username: "me", email_verified: true, alias: null, avatar: null, banner: null, bio: null },
			...{ flags: 0, badges: 0, is_bot: false, created_at: "", updated_at: "" },
		}),
	);
	afterEach(() => currentUser.set(null));

	test("says who shared how far back with whom, and «you» to the person it went to", async () => {
		const { notice, NOTICES } = await import("$lib/e2e/notices");
		expect(drawn(shared(BEA, "week"))).toContain(notice("shared", { a: "Ana", range: NOTICES.range_week, b: "Bea" }));
		expect(drawn(shared(ME, "all"))).toContain(notice("shared_with_you", { a: "Ana", range: NOTICES.range_all }));
	});

	// A row's hover bar and its menu mount only under the pointer or on a right click, which a server render never has:
	// what holds is the menu's branch for a notice, Delete alone, and the bar's edit, which takes a text a notice lacks.
	test("is a notice, whose menu has Delete alone, and whose row has no text to edit", async () => {
		const { isNotice } = await import("$lib/types");
		const notice = shared(BEA, "day");
		expect(isNotice(notice)).toBe(true);
		expect(notice.content).toBeNull();
		const list = source("MessageList.svelte").replaceAll("\r\n", "\n");
		const start = list.indexOf("{#snippet messageItems(message: Message)}");
		const menu = list.slice(start, list.indexOf("{/snippet}", start));
		const [forNotice, forOthers] = menu.split("{:else}");
		expect(forNotice).toContain("{#if isNotice(message)}");
		expect(forNotice).toContain('t("chat_delete_message")');
		expect(forNotice).not.toContain('t("chat_edit_message")');
		expect(forNotice).not.toContain('t("chat_pin")');
		expect(forOthers).toContain('t("chat_edit_message")');
		expect(forOthers).toContain('t("chat_pin")');
		expect(list).toContain('mine &&\n\t\t\t(message.content ?? "").trim() !== "" &&');
	});
});

// #357: bubbles on Apple's systems, flat rows elsewhere, each a setting; groups show their author once and their time
// once.
describe("the two layouts", () => {
	const ME = "0190a3b2-0000-7000-8000-000000000001";
	const ANA = message.author_id;
	const ROOM = "0190a3b2-0000-7000-8000-00000000c001";
	const DM = "0190a3b2-0000-7000-8000-00000000d001";
	const at = (minute: number) => new Date(2026, 10, 1, 10, minute).toISOString();
	const from = (id: string, author: string, name: string, minute: number, content: string): Message => ({
		...message,
		id: `0190a3b2-0000-7000-8000-0000000000${id}`,
		author_id: author,
		author_name: name,
		content,
		created_at: at(minute),
		updated_at: at(minute),
	});
	const talk = [
		from("01", ANA, "Ana", 0, "first of two"),
		from("02", ANA, "Ana", 1, "second of two"),
		from("03", ME, "me", 2, "my own words"),
		from("04", ANA, "Ana", 3, `look <@${ME}>`),
	];
	const list = (p: Record<string, unknown>) =>
		render(MessageList, { props: { messages: talk, channelId: ROOM, spaceId: "space", intro, ...p } }).body;
	const count = (html: string, text: string) => html.split(text).length - 1;

	// What these say is how each layout draws, not which one a system picks: bubbles are the default on Apple's systems
	// alone (lib/message-layout.ts), so they are chosen here and the platform's default put back after.
	beforeEach(async () => {
		currentUser.set({
			id: ME,
			username: "me",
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
		(await import("$lib/stores/message-layout.svelte")).messageLayout.value = "bubbles";
	});
	afterEach(async () => {
		currentUser.set(null);
		const { messageLayout } = await import("$lib/stores/message-layout.svelte");
		const { defaultMessageLayout } = await import("$lib/message-layout");
		messageLayout.value = defaultMessageLayout();
	});

	test("in bubbles, the user's own is in azure and the others' on the card", () => {
		const html = list({});
		expect(html).toMatch(/class="[^"]*\bmsg-own bg-duvet-azure\b[^"]*"[^>]*>(?:(?!<\/div>)[\s\S])*my own words/);
		expect(html).toMatch(/class="[^"]*\bbg-duvet-card\b[^"]*"[^>]*>(?:(?!<\/div>)[\s\S])*first of two/);
		expect(html).not.toContain("grid-cols-[52px_minmax(0,1fr)]");
	});

	test("a group names its author once, over its first bubble, and never the user", () => {
		const html = list({});
		// Ana's two messages a minute apart are one group; her third, after the user's, is another.
		expect(count(html, ">Ana</")).toBe(2);
		expect(html).not.toContain(">me</");
	});

	test("a mention of the user lights its bubble, and nobody else's", () => {
		const html = list({});
		expect(count(html, "animate-prism-arrive")).toBe(1);
		expect(html).toMatch(/animate-prism-arrive[\s\S]*?look /);
	});

	test("a direct conversation's bubbles name nobody; a group's do", async () => {
		const { conversations } = await import("$lib/stores.svelte");
		const conversation = (type: 1 | 2) => [
			{ id: DM, type, name: null, owner_id: ANA, created_at: "", updated_at: "", deleted_at: null, members: [] },
		];
		conversations.set(conversation(1));
		expect(list({ channelId: DM, spaceId: "" })).not.toContain(">Ana</");
		conversations.set(conversation(2));
		expect(count(list({ channelId: DM, spaceId: "" }), ">Ana</")).toBe(2);
		conversations.set([]);
	});

	test("flat rows are the other choice: every author named, the user too, and a mention washes its row", async () => {
		(await import("$lib/stores/message-layout.svelte")).messageLayout.value = "flat";
		const html = list({});
		expect(count(html, "grid-cols-[52px_minmax(0,1fr)]")).toBe(4);
		expect(count(html, ">Ana</")).toBe(2);
		expect(count(html, ">me</")).toBe(1);
		expect(html).not.toContain("bg-duvet-azure");
		expect(html).not.toContain("animate-prism-arrive");
		// desktop#780: the wash runs from the mention's violet on the left to nothing on the right, and no Prism light
		// glows in a radial gradient (an avatar's face and a spoiler's specks keep theirs).
		expect(count(html, "bg-[linear-gradient(90deg,var(--duvet-prism-gem),transparent)]")).toBe(1);
		expect(html).not.toMatch(/radial-gradient\([^"]*--duvet-prism-/);
	});

	test("flat rows fuse consecutive mentions into one wash block", async () => {
		(await import("$lib/stores/message-layout.svelte")).messageLayout.value = "flat";
		const mentions = [
			from("05", ANA, "Ana", 5, `one <@${ME}>`),
			from("06", "0190a3b2-0000-7000-8000-000000000003", "Bea", 6, `two <@${ME}>`),
		];
		const html = render(MessageList, { props: { messages: mentions, channelId: ROOM, spaceId: "space", intro } }).body;
		// The two rows carry the same horizontal wash as a mention on its own, and one border runs down their left: the
		// rows are square, so they meet as one block.
		expect(count(html, "bg-[linear-gradient(90deg,var(--duvet-prism-gem),transparent)]")).toBe(2);
		expect(html).not.toMatch(/radial-gradient\([^"]*--duvet-prism-/);
		expect(count(html, "border-l-duvet-mention-lit")).toBe(2);
		expect(html).not.toContain("rounded-t-xl");
		expect(html).not.toContain("rounded-b-xl");
	});

	// desktop#666: a flat row reaches the list's edges, its avatar and text where they were, as the row takes the list's
	// padding as its own; a mention of the reader has a 3 px border down its left, its padding 3 px less so its text
	// doesn't move. Bubbles keep the list's padding.
	test("flat rows reach the list's edges, a mention marked down its left, and bubbles keep the list's padding", async () => {
		const layout = (await import("$lib/stores/message-layout.svelte")).messageLayout;
		layout.value = "flat";
		const rows = list({});
		expect(count(rows, "-mx-[calc(var(--duvet-pad-x)-8px)]")).toBe(4);
		expect(count(rows, "px-(--duvet-pad-x)")).toBe(3);
		expect(count(rows, "border-l-duvet-mention-lit")).toBe(1);
		expect(count(rows, "pl-[calc(var(--duvet-pad-x)-3px)]")).toBe(1);
		layout.value = "bubbles";
		const bubbles = list({});
		expect(bubbles).not.toContain("-mx-[calc(var(--duvet-pad-x)-8px)]");
		expect(bubbles).not.toContain("border-l-duvet-mention-lit");
	});

	// desktop#660: a selection takes the DOM's order, and over rows laid out bottom to top it took the text
	// outside its ends. The rows run top to bottom, as they show: the chat's start above the oldest message, the unread
	// divider and a day's label over the message they head, and the newer messages below a jump's pages under the newest.
	test("the rows run in the DOM as they show, oldest first", () => {
		const html = list({ hasMoreMessages: false, hasMoreMessagesBelow: true, unreadAfterMessageId: talk[1]!.id });
		const order = [
			"The start of #general.",
			"data-day-separator",
			"first of two",
			"second of two",
			"data-unread-divider",
			"my own words",
			"look ",
			"data-sentinel-bottom",
		].map((text) => html.indexOf(text));
		expect(order).not.toContain(-1);
		expect(order).toEqual(order.toSorted((a, b) => a - b));
		// With older pages left, the sentinel that asks for them takes the start's place, above them all.
		const paged = list({});
		expect(paged.indexOf("data-sentinel-top")).toBeGreaterThan(-1);
		expect(paged.indexOf("data-sentinel-top")).toBeLessThan(paged.indexOf("first of two"));
	});

	test("a day's label sits between two hairlines in flat rows, and alone in bubbles", async () => {
		// The talk is all one day: one label, over its oldest message.
		expect(count(list({}), "data-day-separator")).toBe(1);
		expect(list({})).not.toContain("data-day-rule");
		(await import("$lib/stores/message-layout.svelte")).messageLayout.value = "flat";
		const html = list({});
		expect(count(html, "data-day-separator")).toBe(1);
		expect(count(html, "data-day-rule")).toBe(2);
	});

	test("the list reads the saved layout and the groups from their modules", () => {
		const component = source("MessageList.svelte");
		expect(component).toContain('const flat = $derived(messageLayout.value === "flat");');
		expect(component).toContain("const shapes = $derived(groupShapes(sortedMessages, unreadDividerIdx));");
	});
});

// #381: a message's hover bar and its menu's first row react at one click with the Unicode emoji used most lately, then
// their own three and five (quickReactions in lib/recent-emoji.ts), as the mobile app's quick reactions do. Each row is
// ranked as it mounts, so it doesn't reorder under the pointer. Adding a reaction there counts as a use of its emoji,
// as a pick in the picker does; taking one back doesn't.
test("the quick reactions lead with the emoji used lately, and adding one counts as a use", () => {
	const list = source("MessageList.svelte");
	expect(list).toContain("{#each quickReactions(QUICK_REACTIONS, recentEmoji()) as emoji (emoji)}");
	expect(list).toContain("{#each quickReactions(MENU_REACTIONS, recentEmoji()) as emoji (emoji)}");
	expect(list.match(/\(\) => quickReact\(message, emoji\)/g)).toHaveLength(2);
	expect(list).toMatch(
		/function quickReact\(message: Message, emoji: string\) \{\s*if \(\$currentUser && !reactedWith\(message, \$currentUser\.id, emoji\)\) emojiUsed\(emoji\);\s*handleReactionToggle\(message, emoji\);\s*\}/,
	);
	// A chip under the message adds the user's reaction to someone else's: no use, as on the mobile app.
	const chips = /onToggle=\{\(r\) => handleReactionToggle\(message, r\.emoji_name, r\.emoji_id\)\}/g;
	expect(list.match(chips)).toHaveLength(2);
});

// #375: Forward, in the hover bar and in the message's menu, on what canForward takes (lib/forward.test.ts) alone.
test("Forward is in a message's hover bar and its menu, after Reply, and opens the app's one dialog", () => {
	const list = source("MessageList.svelte").replaceAll("\r\n", "\n");
	const snippet = (name: string) => {
		const start = list.indexOf(`{#snippet ${name}(`);
		return list.slice(start, list.indexOf("\n{/snippet}", start));
	};
	expect(snippet("hoverBar")).toMatch(
		/<ReplyIcon size=\{15\} \/>\s*<\/IconButton>\s*\{#if canForward\(message\)\}\s*<IconButton label=\{t\("chat_forward"\)\}[^\n]*onclick=\{\(\) => forward\(message\)\}>/,
	);
	expect(snippet("messageItems")).toMatch(
		/t\("chat_reply"\)\}<\/MenuItem>\s*\{#if canForward\(message\)\}\s*<MenuItem icon=\{ForwardIcon\} onSelect=\{\(\) => forward\(message\)\}>\{t\("chat_forward"\)\}<\/MenuItem>/,
	);
	expect(list).toContain("const forward = (message: Message) => forwardRequest.set({ message, spaceId, channelId });");
	expect(source("../../routes/app/+page.svelte")).toContain("<ForwardDialog />");
});

// A message is edited where it is (#357): its own text becomes a box, with Save and Discard, instead of the chat's
// message box taking the text away from it.
describe("editing a message", () => {
	const list = source("MessageList.svelte");
	const editor = source("InlineMessageEditor.svelte");

	test("a double click or the Edit button turns its text into a box in its row", () => {
		expect(list).toContain("e.detail === 2");
		expect(list).toContain("<InlineMessageEditor");
		expect(list).toContain("onSave={(text) => onSaveEdit?.(message.id, text)}");
		expect(list).toContain("onCancel={() => (editingMessageId = null)}");
		expect(list).toMatch(/editable\(message, mine\)[\s\S]*?<IconButton\s+label=\{t\("chat_edit_message"\)\}/);
	});

	// #375: the API refuses an edit of a forward, whose words are another's. Up in an empty box and Ctrl+Shift+Up pass
	// over one too (Chat's getOwnMessages), and so does keyboard navigation's edit.
	test("a forward's isn't", () => {
		const body = (text: string, start: string) =>
			text.slice(text.indexOf(start), text.indexOf("\n\t}", text.indexOf(start)));
		expect(body(list.replaceAll("\r\n", "\n"), "function editable(")).toContain("!message.forwarded_from &&");
		const chat = source("Chat.svelte").replaceAll("\r\n", "\n");
		expect(body(chat, "function getOwnMessages(")).toContain("!m.forwarded_from &&");
	});

	test("the box saves or discards, and Esc, Enter or Ctrl/⌘ Enter leave it", () => {
		expect(editor).toContain('contenteditable={box.saving ? "false" : "true"}');
		expect(editor).toContain('{t("chat_edit_save")}');
		expect(editor).toContain('label={t("chat_edit_cancel")}');
		expect(editor).toContain('event.key === "Escape"');
		expect(editor).toContain("event.metaKey || event.ctrlKey");
		// #632: Enter alone saves once the suggestions, which take it while they show, are out of the way; Shift+Enter
		// is handled before, and starts a line.
		const keys = editor.slice(editor.indexOf("function onKeydown"), editor.indexOf("function handleInput"));
		expect(keys.indexOf('event.key === "Enter" && event.shiftKey')).toBeLessThan(
			keys.indexOf("if (suggestions.length > 0) {"),
		);
		expect(keys).toMatch(
			/suggestions\.length > 0\) \{[\s\S]*?applySuggestion\(picked\);\s*\}\s*return;\s*\}[\s\S]*?if \(event\.key === "Enter"\) \{\s*event\.preventDefault\(\);\s*void save\(\);/,
		);
	});

	// #578: while a save waits for the engine's word, the box takes nothing more (lib/edit-box.test.ts holds the rule).
	test("while its save waits, the box's text, Save, Discard and keys go through its EditBox, and are held", () => {
		expect(editor).toContain("const box = untrack(() => editBoxOf(chat, message, content));");
		expect(editor).toContain("if (editor) box.type(rawOf(editor));");
		expect(editor).toContain('contenteditable={box.saving ? "false" : "true"}');
		expect(editor).toMatch(
			/<IconButton\s+label=\{t\("chat_edit_cancel"\)\}[^>]*disabled=\{box\.saving\}\s+onclick=\{\(\) => box\.discard\(onCancel\)\}/,
		);
		expect(editor).toMatch(/<Button size="sm" disabled=\{box\.saving\} onclick=\{\(\) => void save\(\)\}>/);
		expect(editor).toMatch(/event\.key === "Escape"[^]*?box\.discard\(onCancel\);[^]*?void save\(\);/);
		expect(editor).toMatch(
			/async function save\(\) \{\s*read\(\);\s*closeSuggestions\(\);\s*await box\.save\(onSave\);/,
		);
		expect(editor).not.toMatch(/onclick=\{onCancel\}|onCancel\(\);/);
	});

	test("it draws the message's mentions, rooms and emoji, and saves the raw text they stand for", () => {
		expect(editor).toContain("richTextHtml(");
		expect(editor).toContain("rawOf(editor)");
		expect(editor).toContain("mentionMap[id]");
		expect(editor).toContain("$roomNames[id]");
		expect(editor).toContain("customEmojiMap[id]");
		expect(list).toMatch(/<InlineMessageEditor[\s\S]*?\{mentionMap\}[\s\S]*?\{customEmojiMap\}/);
	});

	test("it suggests the people, rooms and emoji the composer suggests", () => {
		expect(editor).toContain("emojiSuggestions");
		expect(editor).toContain('t("chat_mention_suggestions")');
		expect(editor).toContain('t("chat_room_suggestions")');
		expect(editor).toContain('t("chat_emoji_suggestions")');
		expect(editor).toContain('event.key === "ArrowDown"');
		expect(editor).toContain("applySuggestion");
		expect(list).toContain("mentionableRooms(space)");
	});

	test("the chat saves it there, not in the message box", () => {
		const chat = source("Chat.svelte");
		expect(chat).toContain("onSaveEdit={saveEdit}");
		expect(chat).not.toContain("bind:editContent");
		expect(chat).not.toContain("Editing your message");
	});
});

test("a message's More menu copies its text above its link", () => {
	const list = source("MessageList.svelte");
	const text = list.indexOf('>{t("chat_copy_text")}<');
	const link = list.indexOf('>{t("chat_copy_link")}<');
	expect(text).toBeGreaterThan(-1);
	expect(text).toBeLessThan(link);
	expect(list).toMatch(
		/function copyText\(message: Message\) \{\s*const text = messageText\(message\);\s*if \(text\) navigator\.clipboard\.writeText\(text\)\.catch\(console\.error\);\s*\}/,
	);
});

// A conversation's row the engine hasn't applied or read yet pulses: a screen reader hears what it is (#508).
test("a conversation's message not read yet is read out as loading, in the table's words", () => {
	const html = shown({ messages: [{ ...message, content: null, loading: true }] });
	expect(html).toMatch(/<span class="sr-only">Loading message<\/span>/);
});

// A message can carry text beside its sticker: the API takes both, as a bot may send them, and the mobile app draws both.
// Its text shows, then its sticker; only a sticker alone is all its row draws.
describe("a message's sticker", () => {
	const STICKER = /<div[^>]*role="img"[^>]*aria-label="Sticker"/;
	const SAID = "text sent with a sticker";

	test("alone, is all its row draws", () => {
		expect(shown({ messages: [{ ...message, content: "", default_sticker_id: "ghost/wave" }] })).toMatch(STICKER);
	});

	test("beside text, shows after the text", () => {
		const html = shown({ messages: [{ ...message, content: SAID, default_sticker_id: "ghost/headphones" }] });
		expect(html).toContain(SAID);
		expect(html.search(STICKER)).toBeGreaterThan(html.indexOf(SAID));
	});
});

// #781: a message that comes while its chat is on screen fades up into its place (lib/arrivals.ts says which, and
// app.css how: subtly).
describe("a message that comes", () => {
	test("fades up in its row, whatever its kind (a notice, a flat row, a bubble's), its day's label with it", () => {
		const list = source("MessageList.svelte");
		expect(list).toContain('{@const fadeIn = fading.has(message.id) ? "animate-message-in" : ""}');
		const rows = [...list.matchAll(/data-message-id=\{message\.id\}[\s\S]*?\n\t*>/g)].map((m) => m[0]);
		expect(rows).toHaveLength(3);
		for (const row of rows) expect(row).toMatch(/\{fadeIn\}"\s*>$/);
		expect(list).toMatch(/data-day-separator\s*class="[^"]*\{fadeIn\}"/);
	});

	test("is picked before the rows are drawn, only while the list's visit is settled", () => {
		const list = source("MessageList.svelte");
		expect(list).toMatch(
			/\$effect\.pre\(\(\) => \{\s*const settled = placedFor === channelId && scrollUnlocked && listShown && !newerBelow && !hasMoreMessagesBelow;\s*const fresh = fadeRows\(channelId, messages, settled\);/,
		);
		// A row whose fade ran as the list hid doesn't run it again as the list shows.
		expect(list).toMatch(/isAtBottom = false;\s*wasAtBottom = false;\s*fading\.clear\(\);/);
	});

	// The pending row of a send is a row of its own, whose ID is the send's nonce: the API's copy takes its place a frame
	// or two later as another row, which drew at once, so a fade begun on the pending row showed it for a moment at
	// nothing, then whole. The user's own sends show at once, as before #781.
	test("but not the user's own as they send it, from a room or a conversation, a voice note neither", () => {
		for (const name of ["Chat.svelte", "ConversationView.svelte"]) expect(source(name)).not.toContain("noteCame");
	});

	test("but nothing the list draws as it opens", () => {
		expect(shown({ messages: [message] })).not.toContain("animate-message-in");
	});
});

// #845: an author's custom status's emoji goes after their name and its tag, the whole status in its tooltip: as the
// chat's members have it, which USER_UPDATE keeps current, else as their message brought it.
describe("an author's custom status", () => {
	const ME = "0190a3b2-0000-7000-8000-000000000001";
	const ana = (status_text: string | null, status_emoji: string | null): MemberOnSidebar => ({
		...{ id: message.author_id, member_id: "member-ana", username: "Ana", raw_username: "ana", avatar_url: null },
		...{ banner_url: null, status: "online", mobile_only: false, badges: 0, is_bot: false, is_owner: false },
		...{ roles: [], bio: "", status_text, status_emoji },
	});
	const drawn = async (layout: "flat" | "bubbles", members: MemberOnSidebar[], sent: Message = message) => {
		(await import("$lib/stores/message-layout.svelte")).messageLayout.value = layout;
		return tags(MessageList, { ...props({ messages: [sent] }), spaceId: "space", members });
	};
	const emojis = (elements: { name: string; attributes: Record<string, string> }[]) =>
		elements.filter((t) => t.name === "img" && t.attributes.class?.includes("size-[1em]"));

	beforeEach(() => {
		currentUser.set({
			...{ id: ME, username: "me", email_verified: true, alias: null, avatar: null, banner: null, bio: null },
			...{ flags: 0, badges: 0, is_bot: false, created_at: "", updated_at: "" },
		});
	});
	afterEach(async () => {
		currentUser.set(null);
		const { messageLayout } = await import("$lib/stores/message-layout.svelte");
		messageLayout.value = (await import("$lib/message-layout")).defaultMessageLayout();
	});

	test("goes after the name in a flat row, before its time, and says the whole status in its tooltip", async () => {
		const elements = await drawn("flat", [ana("Away", "🌴")]);
		const emoji = elements.findIndex((t) => t.name === "img" && t.attributes.alt === "🌴");
		const time = elements.findIndex((t) => t.attributes.class?.includes("tabular-nums") && t.name === "span");
		const name = elements.findIndex(
			(t) => t.name === "button" && t.attributes["data-author-menu"] === message.author_id,
		);
		expect([name > -1, name < emoji, emoji < time]).toEqual([true, true, true]);
		expect(elements[emoji]?.attributes.title).toBe("🌴 Away");
		expect(elements[emoji]?.attributes.class?.split(" ")).toEqual(
			expect.arrayContaining(["size-[1em]", "self-center"]),
		);
	});

	test("goes after the name over a group's first bubble", async () => {
		const elements = await drawn("bubbles", [ana("Away", "🌴")]);
		expect(emojis(elements).map((t) => [t.attributes.alt, t.attributes.title])).toEqual([["🌴", "🌴 Away"]]);
	});

	test("is the member's when the chat has them, else the one the message brought, and none without either", async () => {
		const brought: Message = { ...message, author_status: { status_text: "Lunch", status_emoji: "🍕" } };
		const alt = async (members: MemberOnSidebar[], sent: Message) =>
			emojis(await drawn("flat", members, sent)).map((t) => t.attributes.alt);
		expect(await alt([ana("Away", "🌴")], brought)).toEqual(["🌴"]);
		expect(await alt([], brought)).toEqual(["🍕"]);
		expect(await alt([ana("Away", null)], brought)).toEqual([]);
		expect(await alt([], message)).toEqual([]);
	});
});

// #860: the jump to the newest message stacks with the rows' bars (the hover bar, a failed message's, a notice's delete
// button, the time under a bubble), which drew over it from the row behind it: it's above every one of them.
test("the jump to the newest message is drawn above the rows' bars", () => {
	const lines = source("MessageList.svelte").split("\n");
	const layer = (line: string) => Number(/\bz-(\d+)\b/.exec(line)?.[1]);
	const jump = lines.find((l) => l.includes("bottom-[calc(var(--composer-h,76px)+12px)]"))!;
	const bars = lines.filter(
		(l) => l !== jump && l.includes("{FLOATING_CARD}") && /\babsolute\b/.test(l) && /\bz-\d+\b/.test(l),
	);
	expect(bars.length).toBe(4);
	for (const bar of bars) expect(layer(jump)).toBeGreaterThan(layer(bar));
});

// #865: a chat's list mounted every message it loaded, however far its reader went from them. Once its reader rests, it
// keeps only those in view and 25 more the way they go (lib/message-window.ts), and the rest loads again as they come
// back to it.
describe("the window its reader rests on", () => {
	const list = source("MessageList.svelte");
	const rest = list.slice(
		list.indexOf("function rest(ahead?: number) {"),
		list.indexOf("// What makes the list rest again"),
	);

	test("the way the reader goes comes from what they do, never from the list moving by itself", () => {
		expect(list).toContain("onwheel={headWheel}");
		expect(list).toContain("ontouchmove={headTouch}");
		expect(list).toMatch(/onkeydown=\{\(e\) => \{\s*headKey\(e\);/);
		// The scrollbar: a press on the list's own box, then the scrolls it makes while it goes on.
		expect(list).toMatch(/if \(e\.target === scrollEl\) barTop = scrollEl\.scrollTop;/);
		expect(list).toMatch(/if \(barTop !== null && scrollEl\.scrollTop !== barTop\) \{/);
		// bits-ui's own press handler still runs.
		expect(list).toContain("(props.onpointerdown as ((e: PointerEvent) => void) | undefined)?.(e);");
	});

	test("rests a second after the last scroll or change, never while a page loads, an edit or a thread is open", () => {
		expect(list).toContain("restTimer = setTimeout(rest, WINDOW_REST_MS);");
		expect(rest).toContain("scrollEl.clientHeight === 0");
		expect(rest).toContain(
			"if (placedFor !== channelId || !scrollUnlocked || isInitialLoading || isLoadingMore || isLoadingMoreBelow) return;",
		);
		expect(rest).toContain("if (editingMessageId || threadModalOpen) return;");
		// Nor while text is selected in the list.
		expect(rest).toContain(
			"if (selection && !selection.isCollapsed && scrollEl.contains(selection.anchorNode)) return;",
		);
	});

	test("leaves the unread divider's count where it got to, until the divider moves", () => {
		expect(list).toMatch(
			/if \(unreadPeak\.after !== unreadAfterMessageId\) unreadPeak = \{ after: unreadAfterMessageId, count: 0 \};\s*unreadPeak\.count = Math\.max\(unreadPeak\.count, unreadDividerIdx \?\? 0\);/,
		);
	});

	// #871: a reader who scrolls on never rests, and every page they passed stayed.
	test("as a page lands, the rows behind the reader go, two frames on, all those ahead staying", () => {
		expect(rest).toContain(
			"const kept = windowRows(rows.length, first, last, heading, atBottom, (row) => mustStay(rows[row]!), ahead);",
		);
		expect(list).toMatch(
			/const loading = isLoadingMore \|\| isLoadingMoreBelow;\s*if \(pageOnItsWay && !loading\) requestAnimationFrame\(\(\) => requestAnimationFrame\(\(\) => rest\(Infinity\)\)\);\s*pageOnItsWay = loading;/,
		);
	});

	// #876: a click gives a message's row the focus, and the window kept it and every row between it and the reader.
	test("keeps the row the keyboard's focus is on, never one a click focused", () => {
		expect(list).toMatch(
			/function mustStay\(row: HTMLElement\) \{\s*const keyed = focusedMessageId === row\.dataset\.messageId && row\.contains\(document\.activeElement\);\s*if \(keyed \|\| row\.querySelector\("iframe"\)\) return true;/,
		);
		// focusedMessageId is the keyboard's: a click's focus doesn't set it.
		expect(list).toContain(
			'focusedMessageId = id && e.target instanceof Element && e.target.matches(":focus-visible") ? id : null;',
		);
	});

	// #884: what came below a reader at the bottom while the window was away went from the list, as their way stayed up.
	test("what comes to a reader at the bottom without taking them down to it turns them down", () => {
		expect(list).toMatch(
			/const action = arrived && arrivalAction\(.*\);\s*(\/\/ .*\s*)+if \(arrived && wasAtBottom && !newerBelow && action !== "bottom"\) heading = "down";/,
		);
	});

	test("never lets a message being sent or a bot's ephemeral message end it, and keeps the reader's place", () => {
		expect(rest).toContain("sortedMessages.flatMap((m) => (m.id === m.nonce || isEphemeral(m) ? [] : [m.id]))");
		expect(rest).toMatch(/onWindow\(ends\.from, ends\.to\);/);
		expect(rest).toMatch(
			/const moved = anchor\.getBoundingClientRect\(\)\.top - top;\s*if \(moved\) scrollEl\.scrollTop \+= moved;/,
		);
	});
});

// #885: a page hidden while messages came showed again with no divider. The list went to it a frame after the page showed,
// and the chat was acked before that frame; and the window (#865) had let go of the message before the divider.
describe("a divider placed later in the visit", () => {
	const list = source("MessageList.svelte");
	const later = list.slice(
		list.indexOf("// A divider placed later in the visit"),
		list.indexOf("// ── Auto-scroll / unread divider when new messages arrive"),
	);

	test("is gone to as a visit opens, nothing counting as read until then, and only on a page that shows", () => {
		expect(later).toContain("if (!$pageShown || placedFor !== channelId || !id || !unreadDividerIdx) return;");
		expect(later).toContain("if (scrolledUnreadIds.has(id) || !wasAtBottom) return;");
		expect(later).toMatch(/startVisit\(\);\s*placeVisit\(\);/);
		// The acks wait for isAtBottom.
		expect(list).toMatch(/function startVisit\(\) \{[^}]*isAtBottom = false;/);
	});

	test("finds the message before it still in the list, however many came while the page was hidden", () => {
		const stays = list.slice(list.indexOf("function mustStay("), list.indexOf("// Once the reader rests"));
		expect(stays).toContain("if (!get(pageShown) && row.dataset.messageId === unreadAfterMessageId) return true;");
	});

	// On screen without the focus, the list followed what came past the divider, and it all counted as read as the focus
	// came back.
	test("with the window away, holds the list at it while all under it fits, and leaves the rest below it, unread", () => {
		expect(later).toMatch(/startVisit\(\);\s*placeVisit\(\);\s*atLine = !get\(pageVisible\);/);
		// Back to it as the rows grow, and once more as the window is back; no more once what's under it doesn't fit.
		expect(later).toMatch(
			/function keptAtLine\(rows: HTMLElement\) \{\s*const observer = new ResizeObserver\(\(\) => \{\s*if \(atLine\) keepAtLine\(\);/,
		);
		expect(list).toContain("{@attach keptAtLine}");
		expect(later).toContain('target?.scrollIntoView({ behavior: "instant", block: "start" });');
		expect(later).toContain("atLine = isAtBottom && !get(pageVisible);");
		expect(list).toContain("if (visible && atLine) keepAtLine();");
		expect(list).toContain("atLine &&= isAtBottom;");
		// Not once the reader takes it up the list, nor in the next visit.
		expect(list).toMatch(/function head\(to: Heading\) \{\s*heading = to;\s*if \(to === "up"\) atLine = false;/);
		expect(list).toMatch(/function startVisit\(\) \{[^}]*atLine = false;/);
	});
});
