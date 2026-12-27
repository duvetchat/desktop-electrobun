import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { drawnBorder, drawnWidth, tags } from "./server-render";
import { PRESENCE_HOLLOW } from "./ui/recipes";

const { default: StatusDot } = await import("./StatusDot.svelte");
const card = readFileSync(join(import.meta.dir, "MemberProfileCard.svelte"), "utf8");

// The profile card's avatar dot is drawn as every status dot, online in the theme's colour, not in a grey of its own
// close to offline's (desktop#157, as the popover's in desktop#152).
test("the profile card's status dot is a StatusDot of the member's status, sized for its avatar", async () => {
	const dot = /<StatusDot\s[^>]*\/>/.exec(card)?.[0] ?? "";
	expect(dot).toContain("status={member.status}");
	expect(card).not.toMatch(/member\.status === ["']online["']/);
	// Sized as every dot on an 80 px avatar is (#773).
	expect(dot).toContain("avatar={80}");
	// What it draws for a member who is online.
	const [drawn] = await tags(StatusDot, {
		status: "online",
		avatar: 80,
		class: /\sclass="([^"]*)"/.exec(dot)?.[1] ?? "",
	});
	expect(drawn!.attributes.class!.split(/\s+/)).toEqual(
		expect.arrayContaining(["bg-duvet-alive", "rounded-full", "aspect-square", "border-transparent"]),
	);
	expect([drawnWidth(drawn), drawnBorder(drawn), drawn!.attributes.style]).toEqual([27, 4, undefined]);
});

// For a member connected only from the mobile app, a phone takes the dot's place, as wide and in the same gap (#82).
test("the profile card draws a phone for a member only on mobile", async () => {
	const dot = /<StatusDot\s[^>]*\/>/.exec(card)?.[0] ?? "";
	expect(dot).toContain("mobileOnly={member.mobile_only}");
	const [drawn] = await tags(StatusDot, {
		status: "online",
		mobileOnly: true,
		avatar: 80,
		class: /\sclass="([^"]*)"/.exec(dot)?.[1] ?? "",
	});
	expect(drawn!.attributes.class!.split(/\s+/)).toEqual(expect.arrayContaining(["aspect-[2/3]", "border-transparent"]));
	expect([drawnWidth(drawn), drawnBorder(drawn), drawn!.attributes.style]).toEqual([27, 4, undefined]);
});

// #773: the gap round the dot is the card's colour, as the ring round the avatar is: it's cut out of the avatar (#843),
// which the card's colour is behind. Offline is hollow, a ring of the second ink, as every offline dot is.
test("the gap round the profile card's dot is cut out of its avatar, and it's hollow while offline", async () => {
	// Its place, and what's cut out of the avatar there: at the avatar's own corner.
	expect(card).toContain('class="absolute right-0 bottom-0"');
	expect(card).toContain('style="clip-path: {presenceCut(80, { right: 0, bottom: 0 }, member.mobile_only)};"');
	expect(card).toMatch(/class="border-duvet-pop-ring bg-duvet-pop-ring absolute -top-12 /);
	const [drawn, ...rest] = await tags(StatusDot, { status: "offline", avatar: 80 });
	expect(drawn!.attributes.class!.split(/\s+/)).toEqual(
		expect.arrayContaining(["rounded-full", "border-transparent", PRESENCE_HOLLOW[80]]),
	);
	expect([drawnWidth(drawn), drawnBorder(drawn), rest]).toEqual([27, 4, []]);
});
