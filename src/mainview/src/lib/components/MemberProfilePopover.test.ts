import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { drawnBorder, drawnHeight, drawnWidth, tags } from "./server-render";
import { PRESENCE_HOLLOW, buttonClass } from "./ui/recipes";

const { default: StatusDot } = await import("./StatusDot.svelte");
const popover = readFileSync(join(import.meta.dir, "MemberProfilePopover.svelte"), "utf8");

// The popover's avatar dot is drawn as every status dot, online in the theme's colour, not in a grey of its own close
// to offline's (desktop#152).
test("the profile popover's status dot is a StatusDot of the member's status, sized and ringed for its avatar", async () => {
	const dot = /<StatusDot\s[^>]*\/>/.exec(popover)?.[0] ?? "";
	expect(dot).toContain("status={member.status}");
	expect(popover).not.toMatch(/member\.status === ["']online["']/);
	// Sized and ringed as every dot on an 80 px avatar is (#773).
	expect(dot).toContain("avatar={80}");
	// What it draws for a member who is online.
	const [drawn] = await tags(StatusDot, {
		status: "online",
		avatar: 80,
		class: /\sclass="([^"]*)"/.exec(dot)?.[1] ?? "",
	});
	expect(drawn!.attributes.class!.split(/\s+/)).toEqual(
		expect.arrayContaining([
			"bg-duvet-alive",
			"rounded-full",
			"aspect-square",
			"border-current",
			"text-duvet-pop-ring",
		]),
	);
	expect([drawnWidth(drawn), drawnBorder(drawn), drawn!.attributes.style]).toEqual([27, 4, undefined]);
});

// A bot or an app is nobody to befriend: its card has no friend request action at all.
test("a bot's card has no friend request action, and sending one is refused", () => {
	expect(popover).toContain("!member.is_bot");
	expect(popover).toMatch(/\{#if \$currentUser && member\.id !== \$currentUser\.id && !member\.is_bot\}/);
	expect(popover).toMatch(/function handleSendFriendRequest\(userId: string\) \{\s*if \(member\.is_bot\) return;/);
});

// For a member connected only from the mobile app, a phone takes the dot's place, as wide and in the same ring (#82).
test("the profile popover draws a phone for a member only on mobile", async () => {
	const dot = /<StatusDot\s[^>]*\/>/.exec(popover)?.[0] ?? "";
	expect(dot).toContain("mobileOnly={member.mobile_only}");
	const [drawn] = await tags(StatusDot, {
		status: "online",
		mobileOnly: true,
		avatar: 80,
		class: /\sclass="([^"]*)"/.exec(dot)?.[1] ?? "",
	});
	expect(drawn!.attributes.class!.split(/\s+/)).toEqual(
		expect.arrayContaining(["aspect-[2/3]", "border-current", "bg-current", "text-duvet-pop-ring"]),
	);
	expect([drawnWidth(drawn), drawnBorder(drawn), drawn!.attributes.style]).toEqual([27, 4, undefined]);
});

// #319: bits-ui's Portal mounts what it holds as it's created, open or not, so every message's author and every member
// row mounted a closed profile under <body>. It mounts only while open, whether its owner opens it or its trigger does.
test("mounts its portal only while it's open, or while its card leaves", () => {
	expect(popover).toContain("let shown = $derived(open);");
	expect(popover).toMatch(/onOpenChange=\{\(o\) => \{\s*shown = o;/);
	expect(popover).toMatch(/\{#if shown \|\| card\}\s*<Popover\.Portal>/);
	expect(popover).toContain("bind:ref={card}");
});

// Send direct message, for whom a member's menu offers Message (canChatWith: a friend, or someone the user has a direct
// conversation with; never a bot or the user). Pressed, it closes the profile and opens their conversation as the
// menu's Message does (chatWith, which the app's page answers).
const sendMessage = /\{#if canMessage\}\s*(<button\b[^]*?<\/button>)\s*\{\/if\}/.exec(popover)?.[1] ?? "";

test("the profile offers Send direct message to whom the user can chat with", () => {
	expect(popover).toMatch(
		/const canMessage = \$derived\(\s*!!\$currentUser &&\s*canChatWith\(\s*\$currentUser\.id,\s*\{ id: member\.id, isBot: member\.is_bot \},\s*tiesOf\(member\.id, \$currentUser\.id, \{/,
	);
	expect(sendMessage).toContain('{t("people_profile_message")}');
	// Under their details, before what removes them.
	expect(popover.indexOf("{#if canMessage}")).toBeGreaterThan(popover.indexOf("{#if showPermissions}"));
	expect(popover.indexOf("{#if canMessage}")).toBeLessThan(popover.indexOf("{#if moderation}"));
});

test("Send direct message closes the profile and opens their direct conversation", () => {
	expect(sendMessage).toMatch(
		/onclick=\{\(\) => \{\s*const \{ id \} = member;\s*onOpenChange\(false\);\s*chatWith\(id\);\s*\}\}/,
	);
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

// A tall profile stays in the window: its details scroll in what the window leaves, less what's drawn under them,
// which the button adds to (its own height and the gap over it).
test("the details leave Send direct message its room in the window", () => {
	const left =
		/canMessage\s*\?\s*'max-h-\[max\(160px,calc\(100vh-(\d+)px\)\)\]'\s*:\s*'max-h-\[max\(160px,calc\(100vh-(\d+)px\)\)\]'/.exec(
			popover,
		);
	const classes = /class="\{buttonClass\('primary'\)\} ([^"]*)"/.exec(sendMessage)?.[1]?.split(/\s+/) ?? [];
	expect(classes).toContain("mt-3");
	const button = drawnHeight({ name: "button", attributes: { class: buttonClass("primary") } });
	expect(Number(left?.[1]) - Number(left?.[2])).toBe(button + 3 * 4);
});

// #773: the dot's ring is the card's colour, as the ring round the avatar is, not the page's darker one; and offline
// is hollow, a ring of the second ink round a hole of that colour, as every offline dot is.
test("the profile popover's dot is ringed in the card's colour, as its avatar is, and hollow while offline", async () => {
	const dot = /<StatusDot\s[^>]*\/>/.exec(popover)?.[0] ?? "";
	const ring = /\sclass="([^"]*)"/.exec(dot)?.[1] ?? "";
	expect(ring.split(/\s+/)).toContain("text-duvet-pop-ring");
	expect(popover).toMatch(/class="border-duvet-pop-ring bg-duvet-pop-ring absolute -top-12 /);
	const [drawn, ...rest] = await tags(StatusDot, { status: "offline", avatar: 80, class: ring });
	expect(drawn!.attributes.class!.split(/\s+/)).toEqual(
		expect.arrayContaining([
			"rounded-full",
			"border-current",
			"bg-current",
			PRESENCE_HOLLOW[80],
			"text-duvet-pop-ring",
		]),
	);
	expect([drawnWidth(drawn), drawnBorder(drawn), rest]).toEqual([27, 4, []]);
});
