import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { drawnBorder, drawnWidth, tags } from "./server-render";
import { PRESENCE_HOLLOW } from "./ui/recipes";

const { default: StatusDot } = await import("./StatusDot.svelte");
const popover = readFileSync(join(import.meta.dir, "MemberProfilePopover.svelte"), "utf8");
// The avatar's status dots: the user's own, in the button that opens their statuses, then anyone else's.
const avatarDots = [...popover.matchAll(/<StatusDot\s[^>]*\/>/g)]
	.map((m) => m[0])
	.filter((dot) => dot.includes("avatar="));
const theirDot = avatarDots[1] ?? "";

// The popover's avatar dot is drawn as every status dot, online in the theme's colour, not in a grey of its own close
// to offline's (desktop#152).
test("the profile popover's status dot is a StatusDot of the member's status, sized for its avatar", async () => {
	expect(avatarDots).toHaveLength(2);
	for (const dot of avatarDots) {
		expect(dot).toContain("status={member.status}");
		// Sized as every dot on a 100 px avatar is: the frame's 26 px of colour in a 4 px gap (#844).
		expect(dot).toContain("avatar={100}");
	}
	expect(popover).not.toMatch(/member\.status === ["']online["']/);
	// What it draws for a member who is online.
	const [drawn] = await tags(StatusDot, {
		status: "online",
		avatar: 100,
		class: /\sclass="([^"]*)"/.exec(theirDot)?.[1] ?? "",
	});
	expect(drawn!.attributes.class!.split(/\s+/)).toEqual(
		expect.arrayContaining(["bg-duvet-alive", "rounded-full", "aspect-square", "border-transparent"]),
	);
	expect([drawnWidth(drawn), drawnBorder(drawn), drawn!.attributes.style]).toEqual([34, 4, undefined]);
});

// A bot or an app is nobody to befriend: its card has no friend request action at all. Nor has the user's own, where
// Edit profile takes the round buttons' place.
test("a bot's card has no friend request action, and sending one is refused", () => {
	expect(popover).toMatch(/\{#if own\}[^]*?\{:else\}[^]*?\{#if \$currentUser && !member\.is_bot\}/);
	expect(popover).toMatch(/function handleSendFriendRequest\(userId: string\) \{\s*if \(member\.is_bot\) return;/);
});

// For a member connected only from the mobile app, a phone takes the dot's place, as wide and in the same gap (#82).
test("the profile popover draws a phone for a member only on mobile", async () => {
	for (const dot of avatarDots) expect(dot).toContain("mobileOnly={member.mobile_only}");
	const [drawn] = await tags(StatusDot, {
		status: "online",
		mobileOnly: true,
		avatar: 100,
		class: /\sclass="([^"]*)"/.exec(theirDot)?.[1] ?? "",
	});
	expect(drawn!.attributes.class!.split(/\s+/)).toEqual(expect.arrayContaining(["aspect-[2/3]", "border-transparent"]));
	expect([drawnWidth(drawn), drawnBorder(drawn), drawn!.attributes.style]).toEqual([34, 4, undefined]);
});

// #319: bits-ui's Portal mounts what it holds as it's created, open or not, so every message's author and every member
// row mounted a closed profile under <body>. It mounts only while open, whether its owner opens it or its trigger does.
test("mounts its portal only while it's open, or while its card leaves", () => {
	expect(popover).toContain("let shown = $derived(open);");
	expect(popover).toMatch(/onOpenChange=\{\(o\) => \{\s*shown = o;/);
	expect(popover).toMatch(/\{#if shown \|\| card\}\s*<Popover\.Portal>/);
	expect(popover).toContain("bind:ref={card}");
});

// Message, for whom a member's menu offers it (canChatWith: a friend, or someone the user has a direct conversation
// with; never a bot or the user): a round button over the banner's top right (#844). Pressed, it closes the profile and
// opens their conversation as the menu's Message does (chatWith, which the app's page answers).
const sendMessage = /\{#if canMessage\}\s*(<button\b[^]*?<\/button>)\s*\{\/if\}/.exec(popover)?.[1] ?? "";

test("the profile offers Message to whom the user can chat with", () => {
	expect(popover).toMatch(
		/const canMessage = \$derived\(\s*!!\$currentUser &&\s*canChatWith\(\s*\$currentUser\.id,\s*\{ id: member\.id, isBot: member\.is_bot \},\s*tiesOf\(member\.id, \$currentUser\.id, \{/,
	);
	expect(sendMessage).toContain("class={ROUND}");
	expect(sendMessage).toContain('title={t("people_profile_message")}');
	expect(sendMessage).toContain('aria-label={t("people_profile_message")}');
	// After the friend request's button, among the round buttons over the banner, before the avatar.
	expect(popover.indexOf("{#if canMessage}")).toBeGreaterThan(popover.indexOf("{#if $currentUser && !member.is_bot}"));
	expect(popover.indexOf("{#if canMessage}")).toBeLessThan(popover.indexOf("<UserAvatar"));
});

test("Message closes the profile and opens their direct conversation", () => {
	expect(sendMessage).toMatch(
		/onclick=\{\(\) => \{\s*const \{ id \} = member;\s*onOpenChange\(false\);\s*chatWith\(id\);\s*\}\}/,
	);
});

// #844: a profile doesn't list a member's permissions in the room any more.
test("the profile lists no permissions", () => {
	for (const gone of ["showPermissions", "people_profile_view_permissions", "people_profile_permissions"])
		expect(popover).not.toContain(gone);
});

// What opens the card for one person (a message's author, a mention, someone in a voice room) lets go of them as it
// closes, and member (and what's derived from it) goes with them: Send direct message read member.id after closing,
// which threw there, and opened nothing. Whatever a button does once the card closes, it read before.
test("no button reads the member after it closes the card", () => {
	const handlers = [...popover.matchAll(/onclick=\{\(\) => \{([^]*?)\}\}/g)].map((m) => m[1]!);
	const closing = handlers.filter((body) => body.includes("onOpenChange(false);"));
	expect(closing.length).toBeGreaterThanOrEqual(3);
	for (const body of closing) {
		expect(body.slice(body.indexOf("onOpenChange(false);"))).not.toMatch(/\b(?:member|moderation|canMessage)\b/);
	}
});

// A tall profile stays in the window (#844): what's under the name scrolls in what the window leaves, less what's drawn
// round it: the window's 10 px on each side, the banner, the name and @username, the margins, and Kick and Ban.
test("what's under the name leaves the rest of the card its room in the window", () => {
	const left = Number(/max-h-\[max\(160px,calc\(100vh-(\d+)px\)\)\]/.exec(popover)?.[1]);
	for (const drawn of [
		"collisionPadding={10}",
		"h-[132px]",
		"pt-[63px]",
		"text-[24px] leading-[1.2]",
		"mt-0.5 text-[15px] leading-[1.21]",
		"mt-[22px]",
		"pb-[26px]",
		"border-duvet-line mt-3 flex flex-col gap-0.5 border-t pt-2",
	])
		expect(popover).toContain(drawn);
	// Kick and Ban: its margin, border and padding, then two menu items (min-h-8) and the gap between them.
	const kickAndBan = 12 + 1 + 8 + 2 * 32 + 2;
	const around = 2 * 10 + 132 + 63 + 24 * 1.2 + 2 + 15 * 1.21 + 22 + 26 + kickAndBan;
	expect(left).toBeGreaterThanOrEqual(Math.ceil(around));
	expect(left - Math.ceil(around)).toBeLessThan(4);
});

// #773: the gap round the dot is the card's colour, as the ring round the avatar is: it's cut out of the avatar (#843),
// which the card's colour is behind. Offline is hollow, a ring of the second ink, as every offline dot is.
test("the gap round the profile popover's dot is cut out of its avatar, and it's hollow while offline", async () => {
	// Its place, and what's cut out of the avatar there: 4 px in from its right edge, 7 px past its bottom.
	expect(theirDot).toContain('class="absolute right-1 -bottom-[7px]"');
	expect(popover).toMatch(/<button\s+class="absolute right-1 -bottom-\[7px\] rounded-full"/);
	expect(popover).toContain("cut={presenceCut(100, { right: -4, bottom: 7 }, member.mobile_only)}");
	expect(popover).toMatch(/class="border-duvet-pop-ring bg-duvet-pop-ring absolute -top-\[55px\] /);
	const [drawn, ...rest] = await tags(StatusDot, { status: "offline", avatar: 100 });
	expect(drawn!.attributes.class!.split(/\s+/)).toEqual(
		expect.arrayContaining(["rounded-full", "border-transparent", PRESENCE_HOLLOW[100]]),
	);
	expect([drawnWidth(drawn), drawnBorder(drawn), rest]).toEqual([34, 4, []]);
});

// #844: the custom status is a thought over the avatar, only while there is one: one line, cut at its end, whole in its
// tooltip. On the user's own profile it opens what edits it, as the status menu's Edit custom status does.
const thought =
	/\{#if member\.status_text \|\| member\.status_emoji\}([^]*?)\{\/if\}\s*\{#if picking\}/.exec(popover)?.[1] ?? "";

test("the custom status is a thought over the avatar, whole in its tooltip", () => {
	expect(thought).toContain("{@const label = customStatusLabel(member, $everyEmoji)}");
	expect(thought).toMatch(/<CustomStatus\s[^>]*\btruncate\b/);
	expect(thought.match(/title=\{label\}/g)).toHaveLength(2);
	expect(thought).toContain("{#each THOUGHT as piece}");
});

test("the user's own thought opens what edits their custom status", () => {
	expect(thought).toMatch(
		/\{#if own\}\s*<button\b[^]*?onclick=\{\(\) => \{\s*onOpenChange\(false\);\s*customStatusRequest\.set\(true\);\s*\}\}/,
	);
});

// #844: the user's own status dot opens the statuses they can choose, over the avatar, each a radio that saves its
// choice (chooseMyStatus, as the status menu does).
test("the user's own status dot opens the statuses to choose from", () => {
	expect(popover).toMatch(/aria-expanded=\{picking\}\s*onclick=\{\(\) => \(picking = !picking\)\}/);
	const pill = /\{#if picking\}([^]*?)\{\/if\}/.exec(popover)?.[1] ?? "";
	expect(pill).toContain('role="radiogroup"');
	// Its four statuses (#775), 27 px each, 6 px apart, between 7 px and 10 px of padding and its 1 px border: the
	// frame's 145 px.
	expect(pill).toContain("gap-1.5 rounded-full border pr-[10px] pl-[7px]");
	expect(2 * 1 + 7 + 4 * 27 + 3 * 6 + 10).toBe(145);
	expect(pill).toContain("{#each STATUS_CHOICES as choice (choice.status)}");
	expect(pill).toMatch(/role="radio"\s*aria-checked=\{choice\.status === chosen\}/);
	expect(pill).toContain("onclick={() => pick(choice.status)}");
	// Each dot alone: do not disturb's bar is cut out of it, so it's the pill's colour, as the frame draws it.
	expect(pill).toContain('<StatusDot status={userStatusToString(choice.status)} alone="pick" />');
	expect(popover).toMatch(/async function pick\(status: ChosenStatus\) \{[^]*?chooseMyStatus\(status\)/);
});
