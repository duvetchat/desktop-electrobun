import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { statusDotClass } from "$lib/status";
import { tags, type Tag } from "./server-render";

const { default: StatusDot } = await import("./StatusDot.svelte");

const classes = (tag: Tag) => tag.attributes.class!.split(/\s+/);
const styles = (tag: Tag) =>
	Object.fromEntries(
		(tag.attributes.style ?? "")
			.split(";")
			.map((declaration) => declaration.split(":").map((part) => part.trim()))
			.filter(([name]) => name),
	);
// As the members column places and rings it, on its 35 px avatar.
const placed = "text-duvet-bg absolute -right-0.5 -bottom-0.5";

// #773: an avatar's dot has the size and the ring every avatar of that size gives it (presenceSize, presenceRing), so
// the members column's is the profile row's: 12 px across, its 2 px ring a border inside, 8 px of colour.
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
	expect(styles(dot!)).toMatchObject({ width: "12px", "border-width": "2px" });
});

test("a larger avatar's dot is larger, its ring too", async () => {
	const [dot] = await tags(StatusDot, { status: "online", avatar: 80, class: placed });
	expect(styles(dot!)).toMatchObject({ width: "27px", "border-width": "4px" });
});

// Beside a status's name (the status menu, a DM's header), with no avatar to cut a ring out of.
test("alone, it is the 8 px dot, with no ring", async () => {
	const [dot, ...rest] = await tags(StatusDot, { status: "online" });
	expect(styles(dot!)).toMatchObject({ width: "8px", "border-width": "0px" });
	expect(rest).toEqual([]);
});

// #773: as the profile row's dot has it, so shape tells do not disturb from online wherever a dot is.
test("puts the do-not-disturb bar across the dot, in the colour of what's behind it", async () => {
	for (const avatar of [35, undefined]) {
		const [dot, bar, ...rest] = await tags(StatusDot, { status: "dnd", avatar, class: placed });
		expect(classes(dot!)).toEqual(
			expect.arrayContaining(["rounded-full", "items-center", "justify-center", statusDotClass("dnd")]),
		);
		expect(classes(bar!)).toEqual(expect.arrayContaining(["h-0.5", "w-[52%]", "bg-current"]));
		expect(rest).toEqual([]);
	}
});

test("draws no bar for online, idle or offline", async () => {
	for (const status of ["online", "idle", "offline"] as const) {
		const [, ...rest] = await tags(StatusDot, { status, avatar: 35, class: placed });
		expect(rest).toEqual([]);
	}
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
	expect(styles(phone!)).toMatchObject({ width: "12px", "border-width": "2px" });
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
// row's 11). None gives one a width or a ring of its own: one on an avatar says the avatar's size, and the rest are the
// dot that stands alone.
test("every status dot takes its size from its avatar, or is the dot that stands alone", () => {
	const src = join(import.meta.dir, "..", "..");
	const dots = filesUnder(src)
		.filter((file) => file.endsWith(".svelte"))
		.flatMap((file) =>
			[...readFileSync(file, "utf8").matchAll(/<StatusDot\b[^>]*\/>/g)].map((dot) => ({
				file: relative(src, file).split(sep).join("/"),
				dot: dot[0],
			})),
		);
	expect(dots.length).toBeGreaterThanOrEqual(8);
	for (const { file, dot } of dots) {
		const onAvatar = /\babsolute\b/.test(dot) || file === "lib/components/ui/Avatar.svelte";
		expect({ file, sized: /\bavatar=\{/.test(dot) }).toEqual({ file, sized: onAvatar });
		expect({ file, dot }).not.toEqual({ file, dot: expect.stringMatching(/\s(?:w|size|border)-(?:\d|\[)/) });
	}
});
