import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { statusDotClass } from "$lib/status";
import { drawnBorder, drawnWidth, tags, type Tag } from "./server-render";
import {
	PRESENCE_DOTS,
	PRESENCE_DOTS_ALONE,
	PRESENCE_HOLLOW,
	PRESENCE_HOLLOW_ALONE,
	type PresenceAvatar,
} from "./ui/recipes";

const { default: StatusDot } = await import("./StatusDot.svelte");
const { default: Avatar } = await import("./ui/Avatar.svelte");

const classes = (tag: Tag) => tag.attributes.class!.split(/\s+/);
// As the members column places and rings it, on its 35 px avatar.
const placed = "text-duvet-bg absolute -right-0.5 -bottom-0.5";

// #773: an avatar's dot has the size and the ring every avatar of that size gives it (PRESENCE_DOTS): the members
// list's is 14 px across, its 2 px ring a border inside, 10 px of colour.
test("draws a round dot in the status's colour, sized and ringed for its avatar in the class's text colour", async () => {
	const [dot, ...rest] = await tags(StatusDot, { status: "online", avatar: 35, class: placed });
	expect(dot!.name).toBe("span");
	expect(rest).toEqual([]);
	expect(classes(dot!)).toEqual(
		expect.arrayContaining([
			"aspect-square",
			"rounded-full",
			statusDotClass("online"),
			"border-current",
			"bg-clip-padding",
			...placed.split(" "),
		]),
	);
	expect([drawnWidth(dot), drawnBorder(dot)]).toEqual([14, 2]);
});

test("a larger avatar's dot is larger, its ring too", async () => {
	const [dot] = await tags(StatusDot, { status: "online", avatar: 80, class: placed });
	expect([drawnWidth(dot), drawnBorder(dot)]).toEqual([27, 4]);
});

// Beside a status's name, with no avatar to cut a ring out of: a DM's header's, and the status menu's (#773).
test("alone, it has no ring: 8 px in a line, 14 px in the status menu", async () => {
	const [dot, ...rest] = await tags(StatusDot, { status: "online" });
	expect([drawnWidth(dot), drawnBorder(dot)]).toEqual([8, NaN]);
	expect(rest).toEqual([]);
	const [menu] = await tags(StatusDot, { status: "online", alone: "menu" });
	expect([drawnWidth(menu), drawnBorder(menu)]).toEqual([14, NaN]);
});

// #773: as the profile row's dot has it, so shape tells do not disturb from online wherever a dot is.
test("puts the do-not-disturb bar across the dot, in the colour of what's behind it", async () => {
	for (const avatar of [35, undefined] as const) {
		const [dot, bar, ...rest] = await tags(StatusDot, { status: "dnd", avatar, class: placed });
		expect(classes(dot!)).toEqual(
			expect.arrayContaining(["rounded-full", "items-center", "justify-center", statusDotClass("dnd")]),
		);
		expect(classes(bar!)).toEqual(expect.arrayContaining(["h-0.5", "w-[52%]", "bg-current"]));
		expect(rest).toEqual([]);
	}
});

// Away draws its moon instead (#775: "away is a moon cut by what's behind it", below).
test("draws no bar for online or offline", async () => {
	for (const status of ["online", "offline"] as const) {
		const [, ...rest] = await tags(StatusDot, { status, avatar: 35, class: placed });
		expect(rest).toEqual([]);
	}
});

// #773: offline is hollow wherever a dot is, a filled grey dot reading as a status of its own: its ring on an avatar,
// then the second ink, a quarter of its colour across, round a hole of what's behind it (its class's text colour).
test("offline is a hollow ring of the second ink round a hole of what's behind it", async () => {
	for (const [props, hollow] of [
		[{ avatar: 35, class: placed }, PRESENCE_HOLLOW[35]],
		[{ avatar: 80, class: "text-duvet-pop-ring" }, PRESENCE_HOLLOW[80]],
		[{ alone: "menu", class: "text-duvet-pop-ring" }, PRESENCE_HOLLOW_ALONE.menu],
	] as const) {
		const [dot, ...rest] = await tags(StatusDot, { status: "offline", ...props });
		expect(classes(dot!)).toEqual(
			expect.arrayContaining(["aspect-square", "rounded-full", "border-current", "bg-current", hollow]),
		);
		expect(classes(dot!)).not.toContain(statusDotClass("offline"));
		expect(rest).toEqual([]);
	}
	// The same width as any dot of its place: [14, 2] on the members list's avatar, 14 with no ring alone.
	const [onAvatar] = await tags(StatusDot, { status: "offline", avatar: 35, class: placed });
	const [alone] = await tags(StatusDot, { status: "offline", alone: "menu" });
	expect([drawnWidth(onAvatar), drawnBorder(onAvatar), drawnWidth(alone), drawnBorder(alone)]).toEqual([
		14,
		2,
		14,
		NaN,
	]);
});

// Someone connected only from the mobile app shows as a phone instead (#82), as the mobile app draws it (mobile#177):
// as wide as the dot and half as tall again, ringed as the dot is, in the status's colour, its screen in the ring's.
test("draws a phone in the dot's place for someone only on mobile", async () => {
	const [phone, body, screen, ...rest] = await tags(StatusDot, {
		status: "online",
		mobileOnly: true,
		avatar: 35,
		class: placed,
	});
	expect(classes(phone!)).toEqual(
		expect.arrayContaining(["aspect-[2/3]", "border-current", "bg-current", ...placed.split(" ")]),
	);
	expect([drawnWidth(phone), drawnBorder(phone)]).toEqual([14, 2]);
	expect(classes(phone!)).not.toContain(statusDotClass("online"));
	// The phone in the status's colour, with a deeper edge below its screen than above.
	expect(classes(body!)).toEqual(expect.arrayContaining([statusDotClass("online"), "pt-[20%]", "pb-[45%]"]));
	// Its screen in the ring's colour, with nothing on it while online.
	expect(classes(screen!)).toContain("bg-current");
	expect(rest).toEqual([]);
});

test("puts the do-not-disturb bar across the phone's screen, so shape tells it from online", async () => {
	const [, body, screen, bar, ...rest] = await tags(StatusDot, {
		status: "dnd",
		mobileOnly: true,
		avatar: 35,
		class: placed,
	});
	expect(classes(body!)).toContain(statusDotClass("dnd"));
	expect(classes(screen!)).toContain("bg-current");
	expect(classes(bar!)).toEqual(expect.arrayContaining([statusDotClass("dnd"), "h-0.5"]));
	expect(rest).toEqual([]);
});

test("draws the dot, not the phone, unless told the user is only on mobile", async () => {
	const [dot, bar, ...rest] = await tags(StatusDot, { status: "dnd", mobileOnly: false, avatar: 35, class: placed });
	expect(classes(dot!)).toEqual(expect.arrayContaining(["rounded-full", statusDotClass("dnd")]));
	expect(classes(dot!)).not.toContain("aspect-[2/3]");
	expect(classes(bar!)).toContain("h-0.5");
	expect(rest).toEqual([]);
});

// Every file under a folder, its subfolders' too.
function filesUnder(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
		entry.isDirectory() ? filesUnder(join(dir, entry.name)) : [join(dir, entry.name)],
	);
}

// #773: a dot sized at each call site drifted from the others (the members column's was 6 px of colour, the profile
// row's 11). None gives one a width, a ring or a style of its own: one on an avatar says the avatar's size, and the
// rest stand alone, each taking its size from the table (PRESENCE_DOTS, PRESENCE_DOTS_ALONE).
test("every status dot takes its size from the table, by its avatar or as a dot alone", () => {
	const src = join(import.meta.dir, "..", "..");
	const dots = filesUnder(src)
		.filter((file) => file.endsWith(".svelte"))
		.flatMap((file) => {
			const source = readFileSync(file, "utf8");
			return [...source.matchAll(/<StatusDot\b[^>]*\/>/g)].map((dot) => ({
				file: relative(src, file).split(sep).join("/"),
				dot: dot[0],
				// The tag before it, which holds it when it's a button's.
				holder: source.slice(source.lastIndexOf("<", (dot.index ?? 0) - 1), dot.index),
			}));
		});
	expect(dots.length).toBeGreaterThanOrEqual(7);
	for (const { file, dot, holder } of dots) {
		// On an avatar it's placed over it, by itself or by the button that holds it (a profile's own dot, #844).
		const onAvatar =
			/\babsolute\b/.test(dot) ||
			/^<button\b[^]*?\bclass="[^"]*\babsolute\b/.test(holder) ||
			file === "lib/components/ui/Avatar.svelte";
		expect({ file, sized: /\bavatar=\{/.test(dot) }).toEqual({ file, sized: onAvatar });
		expect({ file, dot }).not.toEqual({ file, dot: expect.stringMatching(/\s(?:w|size|border)-(?:\d|\[)|\sstyle=/) });
	}
});

// #773: a dot's size is the table's classes, never a style on the element, as the dots had (`width: 12px; border-width:
// 2px`). No dot has a style, whatever it stands for, nor has what Avatar holds it in, but for its colour: the colour of
// what's behind the avatar, any CSS colour its caller gives.
test("no dot has its size in a style, nor has what Avatar holds it in", async () => {
	const avatars = Object.keys(PRESENCE_DOTS)
		.map(Number)
		.filter((size): size is PresenceAvatar => size in PRESENCE_DOTS);
	const alone = Object.keys(PRESENCE_DOTS_ALONE).filter(
		(place): place is keyof typeof PRESENCE_DOTS_ALONE => place in PRESENCE_DOTS_ALONE,
	);
	for (const status of ["online", "idle", "dnd", "offline"] as const)
		for (const mobileOnly of [false, true]) {
			for (const props of [...avatars.map((avatar) => ({ avatar })), ...alone.map((place) => ({ alone: place }))]) {
				const drawn = await tags(StatusDot, { status, mobileOnly, ...props });
				expect(drawn.length).toBeGreaterThan(0);
				for (const tag of drawn) expect({ props, style: tag.attributes.style }).toEqual({ props, style: undefined });
			}
			for (const size of avatars) {
				// After the avatar's frame and its clip: what holds the presence, then the presence.
				const [holder, ...presence] = (await tags(Avatar, { size, status, mobileOnly })).slice(2);
				expect({ size, style: holder?.attributes.style }).toEqual({ size, style: "color: var(--duvet-bg);" });
				expect(presence.length).toBeGreaterThan(0);
				for (const tag of presence) expect({ size, style: tag.attributes.style }).toEqual({ size, style: undefined });
			}
		}
});

// #775: away is a moon, the dot with a circle of what's behind it over it from 44% of its width, as the status pill's
// frame draws it: on an avatar, where its ring is that colour too, and alone.
test("away is a moon cut by what's behind it", async () => {
	for (const props of [{ avatar: 100 as const }, { alone: "pick" as const }]) {
		const [dot, cut, ...rest] = await tags(StatusDot, { status: "idle", ...props, class: "text-duvet-pill" });
		expect(dot!.attributes.class!.split(/\s+/)).toEqual(
			expect.arrayContaining(["bg-duvet-warn", "rounded-full", "overflow-hidden", "text-duvet-pill"]),
		);
		expect(cut!.attributes.class!.split(/\s+/)).toEqual(
			expect.arrayContaining(["size-full", "translate-x-[44%]", "rounded-full", "bg-current"]),
		);
		expect(rest).toEqual([]);
	}
	// Online keeps no clip and no cut.
	const online = await tags(StatusDot, { status: "online", alone: "pick" });
	expect(online).toHaveLength(1);
	expect(online[0]!.attributes.class).not.toContain("overflow-hidden");
});
