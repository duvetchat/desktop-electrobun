import { describe, expect, test } from "bun:test";
import { drawnBorder, drawnWidth } from "../server-render";
import {
	buttonClass,
	cardIconButtonClass,
	FLOATING_CARD,
	FOCUS_RING,
	FOCUS_RING_INSET,
	iconButtonClass,
	iconTileClass,
	marqueeRun,
	MENU_PANEL,
	menuItemClass,
	monogram,
	monogramSize,
	OVERLINE,
	pillClass,
	PRESENCE_DOTS,
	PRESENCE_DOTS_ALONE,
	PRESENCE_HOLLOW,
	PRESENCE_HOLLOW_ALONE,
	PRESENCE_SIZES,
	PRESENCE_SIZES_ALONE,
	type PresenceAvatar,
	SCRIM,
	segmentIndex,
	segmentTitle,
	spaceIconRadius,
	wordsFit,
} from "./recipes";

const classes = (list: string) => list.split(/\s+/);

describe("a button", () => {
	test("is 34 px with 11 px corners, or 28 with 9 when small", () => {
		expect(classes(buttonClass("primary", "md"))).toEqual(expect.arrayContaining(["h-[34px]", "rounded-control"]));
		expect(classes(buttonClass("primary", "sm"))).toEqual(expect.arrayContaining(["h-7", "rounded-tile"]));
	});

	test("primary is cobalt with white on it, resting on its shadow and pressed in", () => {
		expect(classes(buttonClass("primary"))).toEqual(
			expect.arrayContaining([
				"bg-duvet-accent",
				"text-duvet-on-accent",
				"shadow-duvet-control",
				"active:shadow-duvet-press",
			]),
		);
	});

	test("secondary is the tinted fill with the accent's text, darkened evenly on hover", () => {
		expect(classes(buttonClass("secondary"))).toEqual(
			expect.arrayContaining([
				"bg-duvet-secondary-fill",
				"text-duvet-accent-text",
				"hover:shadow-[inset_0_0_0_100px_var(--duvet-hover)]",
			]),
		);
	});

	// White is unreadable on the danger color in dark: it takes its own ink, which turns over with it.
	test("danger writes in the danger fill's own ink, never white", () => {
		const danger = classes(buttonClass("danger"));
		expect(danger).toEqual(expect.arrayContaining(["bg-duvet-danger", "text-duvet-on-danger"]));
		expect(danger).not.toContain("text-fixed-white");
	});

	test("warn is the amber fill with the page's ink, so both themes keep their contrast", () => {
		const warn = classes(buttonClass("warn"));
		expect(warn).toEqual(expect.arrayContaining(["bg-duvet-warn", "text-duvet-bg", "shadow-duvet-control"]));
	});

	test("quiet has no fill until hovered", () => {
		const quiet = classes(buttonClass("quiet"));
		expect(quiet.filter((c) => c.startsWith("bg-"))).toEqual([]);
		expect(quiet).toEqual(expect.arrayContaining(["text-duvet-ink2", "hover:bg-duvet-hover"]));
	});

	test("every variant fades when disabled and drops its transition under reduced motion", () => {
		for (const variant of ["primary", "secondary", "danger", "warn", "quiet"] as const) {
			expect(classes(buttonClass(variant))).toEqual(
				expect.arrayContaining([
					"disabled:opacity-45",
					"disabled:pointer-events-none",
					"motion-reduce:transition-none",
				]),
			);
		}
	});
});

describe("an icon button", () => {
	test("is 30 px with 9 px corners, or 26 with 8 when small", () => {
		expect(classes(iconButtonClass("md"))).toEqual(expect.arrayContaining(["size-[30px]", "rounded-tile"]));
		expect(classes(iconButtonClass("sm"))).toEqual(expect.arrayContaining(["size-[26px]", "rounded-lg"]));
	});

	test("idles in the second ink, and takes the accent's tint and text when active", () => {
		expect(classes(iconButtonClass("md", false))).toEqual(
			expect.arrayContaining(["text-duvet-ink2", "hover:bg-duvet-hover", "hover:text-duvet-ink"]),
		);
		const active = classes(iconButtonClass("md", true));
		expect(active).toEqual(expect.arrayContaining(["bg-duvet-accent-tint", "text-duvet-accent-text"]));
		expect(active).not.toContain("text-duvet-ink2");
	});

	test("a removal turns its hover destructive instead", () => {
		const danger = classes(iconButtonClass("md", false, true));
		expect(danger).toEqual(expect.arrayContaining(["hover:bg-duvet-danger/15!", "hover:text-duvet-danger!"]));
		expect(danger).not.toContain("hover:bg-duvet-hover");
	});
});

// #808: what floats is the card, opaque, with nothing behind it blurred.
describe("the floating card", () => {
	test("is the card's fill with the float shadow, and its edge a border in the line's colour", () => {
		expect(classes(FLOATING_CARD)).toEqual(["bg-duvet-card", "border-duvet-line", "border", "shadow-duvet-float"]);
	});

	test("a menu's panel is the floating card, 224 to 320 wide, above popovers' layer", () => {
		expect(classes(MENU_PANEL)).toEqual(
			expect.arrayContaining([...classes(FLOATING_CARD), "min-w-56", "max-w-80", "rounded-panel", "z-[1000]"]),
		);
	});
});

describe("a scrim", () => {
	test("covers the page under an overlay: the scrim fill, fixed, at the dialogs' layer", () => {
		expect(classes(SCRIM)).toEqual(
			expect.arrayContaining(["bg-duvet-scrim", "fixed", "inset-0", "z-[900]", "animate-scrim-in"]),
		);
	});
});

describe("an overline", () => {
	test("is the small uppercase label: 10.5 px, semibold, spaced, in the second ink", () => {
		expect(classes(OVERLINE)).toEqual(
			expect.arrayContaining(["text-duvet-ink2", "text-[10.5px]", "font-semibold", "tracking-[0.06em]", "uppercase"]),
		);
	});
});

describe("an icon tile", () => {
	test("is 30 px with 9 px corners, or 26 small, or 34 large, on the secondary fill", () => {
		expect(classes(iconTileClass("md"))).toEqual(
			expect.arrayContaining(["size-[30px]", "rounded-tile", "bg-duvet-secondary-fill", "text-duvet-accent-text"]),
		);
		expect(classes(iconTileClass("sm"))).toEqual(expect.arrayContaining(["size-[26px]", "rounded-tile"]));
		expect(classes(iconTileClass("lg"))).toEqual(expect.arrayContaining(["size-[34px]", "rounded-tile"]));
		expect(classes(iconTileClass("md", "ink"))).toContain("text-duvet-ink2");
	});
});

describe("a card icon button", () => {
	test("is the raised card's 36 px square, over the rows' radius", () => {
		expect(classes(cardIconButtonClass())).toEqual(
			expect.arrayContaining([
				"bg-duvet-card",
				"shadow-duvet-raised",
				"size-9",
				"rounded-row",
				"hover:text-duvet-ink",
				...classes(FOCUS_RING),
			]),
		);
	});

	test("a removal takes the danger ink", () => {
		const danger = classes(cardIconButtonClass(true));
		expect(danger).toContain("hover:text-duvet-danger");
		expect(danger).not.toContain("hover:text-duvet-ink");
	});
});

describe("the focus mark", () => {
	test("is the accent's 2 px line, offset, with no browser outline", () => {
		expect(classes(FOCUS_RING)).toEqual(
			expect.arrayContaining([
				"focus-override",
				"focus-visible:outline-2",
				"focus-visible:outline-offset-2",
				"focus-visible:outline-duvet-accent",
			]),
		);
	});

	test("turns inside the element where a sidebar or tab row would clip it", () => {
		expect(classes(FOCUS_RING_INSET)).toEqual(
			expect.arrayContaining([
				"focus-override",
				"focus-visible:outline-2",
				"focus-visible:-outline-offset-2",
				"focus-visible:outline-duvet-accent",
			]),
		);
	});
});

describe("a pill", () => {
	test("rests raised on the pill fill", () => {
		expect(classes(pillClass(false))).toEqual(
			expect.arrayContaining(["bg-duvet-pill", "text-duvet-ink", "shadow-duvet-raised"]),
		);
	});

	// palette.test.ts: the chosen fill always comes with the chosen ink.
	test("picked, takes the chosen fill with the chosen ink, and no shadow", () => {
		const picked = classes(pillClass(true));
		expect(picked).toEqual(expect.arrayContaining(["bg-duvet-chosen", "text-duvet-chosen-ink"]));
		expect(picked.filter((c) => c.includes("shadow-duvet"))).toEqual([]);
	});
});

describe("a menu item", () => {
	test("takes the accent's tint under the pointer or the keys, and when its submenu is open", () => {
		expect(classes(menuItemClass())).toEqual(
			expect.arrayContaining([
				"data-highlighted:bg-duvet-accent-tint",
				"data-[state=open]:bg-duvet-accent-tint",
				"data-disabled:opacity-45",
				"text-duvet-ink",
			]),
		);
	});

	test("a dangerous one is written in the danger color", () => {
		const danger = classes(menuItemClass(true));
		expect(danger).toContain("text-duvet-danger");
		expect(danger).not.toContain("text-duvet-ink");
	});
});

describe("the sums", () => {
	// #773: a presence dot's width, its ring included, and its ring, by the avatar it sits on: the profile row's 36 px
	// avatar has a 16 px dot, and the members list's 35 px one a 14 px dot, as the chats list's 32 px one beside it does;
	// the rest as #786 made them (a third of the avatar, at least 8 px of colour), but a profile's 100 px one, whose 34 px
	// dot in a 4 px ring is its frame's (#844). With no avatar under it, it has no ring: 8 px in a line, 14 in the status
	// menu, and the frame's 27 in a profile's status pill.
	test("a presence dot's size and ring, by its avatar, and alone", () => {
		const drawn = (dot: string) => {
			const tag = { name: "span", attributes: { class: dot } };
			return [drawnWidth(tag), drawnBorder(tag)];
		};
		expect(Object.fromEntries(Object.entries(PRESENCE_DOTS).map(([avatar, dot]) => [avatar, drawn(dot)]))).toEqual({
			26: [12, 2],
			32: [14, 2],
			35: [14, 2],
			36: [16, 2],
			40: [13, 2],
			80: [27, 4],
			100: [34, 4],
		});
		expect(Object.fromEntries(Object.entries(PRESENCE_DOTS_ALONE).map(([place, dot]) => [place, drawn(dot)]))).toEqual({
			line: [8, NaN],
			menu: [14, NaN],
			pick: [27, NaN],
		});
		// The same in px, which the cuts go by (cut-outs.ts): what's cut out of an avatar is the size of the dot over it.
		const said = (sizes: Record<string, { width: number; ring: number }>) =>
			Object.fromEntries(Object.entries(sizes).map(([place, { width, ring }]) => [place, [width, ring || NaN]]));
		expect(said(PRESENCE_SIZES)).toEqual(
			Object.fromEntries(Object.entries(PRESENCE_DOTS).map(([avatar, dot]) => [avatar, drawn(dot)])),
		);
		expect(said(PRESENCE_SIZES_ALONE)).toEqual(
			Object.fromEntries(Object.entries(PRESENCE_DOTS_ALONE).map(([place, dot]) => [place, drawn(dot)])),
		);
	});

	// #773: offline's dot is hollow, its ring of the second ink a quarter of the dot's colour across, rounded: 2 px round
	// 8 or 9 px of colour, 3 round 10 or 12, 5 round a profile's 19; alone, with no ring of its own, a quarter of its width.
	test("an offline dot's hollow ring is a quarter of its colour", () => {
		const ring = (shadow: string) => Number(/^shadow-\[inset_0_0_0_(\d+)px_var\(--duvet-ink2\)\]$/.exec(shadow)?.[1]);
		const colour = (dot: string) => {
			const tag = { name: "span", attributes: { class: dot } };
			return drawnWidth(tag) - 2 * (drawnBorder(tag) || 0);
		};
		const avatars = Object.keys(PRESENCE_DOTS)
			.map(Number)
			.filter((size): size is PresenceAvatar => size in PRESENCE_DOTS);
		expect(avatars).toHaveLength(Object.keys(PRESENCE_HOLLOW).length);
		for (const avatar of avatars) {
			const quarter = Math.round(colour(PRESENCE_DOTS[avatar]) / 4);
			expect({ avatar, ring: ring(PRESENCE_HOLLOW[avatar]) }).toEqual({ avatar, ring: quarter });
		}
		const places = Object.keys(PRESENCE_DOTS_ALONE).filter(
			(place): place is keyof typeof PRESENCE_DOTS_ALONE => place in PRESENCE_DOTS_ALONE,
		);
		for (const place of places) {
			const quarter = Math.round(colour(PRESENCE_DOTS_ALONE[place]) / 4);
			expect({ place, ring: ring(PRESENCE_HOLLOW_ALONE[place]) }).toEqual({ place, ring: quarter });
		}
	});

	test("a Space icon's corners are 27% of its size", () => {
		expect([22, 24, 44, 72].map(spaceIconRadius)).toEqual([6, 6, 12, 19]);
	});

	test("a Space's letter is 46% of its icon", () => {
		expect([22, 44, 72].map(monogramSize)).toEqual([10, 20, 33]);
	});

	test("a Space's letter is its name's first character, in upper case", () => {
		expect(monogram("harbour lights")).toBe("H");
		expect(monogram("  Kiln & Clay")).toBe("K");
		expect(monogram("éclair")).toBe("É");
		// One character as a reader sees it, not half of one.
		expect(monogram("👩‍🚀 crew")).toBe("👩‍🚀");
		expect(monogram("")).toBe("");
	});

	test("a segmented control's thumb sits at its pick, at the start for a pick that isn't an option", () => {
		const options = ["all", "chats", "spaces"] as const;
		expect(segmentIndex(options, "all")).toBe(0);
		expect(segmentIndex(options, "spaces")).toBe(2);
		expect(segmentIndex<string>(options, "elsewhere")).toBe(0);
		expect(segmentIndex(options, undefined)).toBe(0);
	});

	// #562: at the sidebar's narrowest Spanish's Espacios is 55 px of words in a column that leaves them 37.
	test("a segmented control's label scrolls as far as it's clipped, and only when it is", () => {
		expect(marqueeRun(55, 37.7)).toEqual({ shift: 18, seconds: 2.5 });
		// Rounded apart by less than half a pixel, it fits.
		expect(marqueeRun(38.1, 37.7)).toEqual({ shift: 0, seconds: 0 });
		expect(marqueeRun(30, 37.7)).toEqual({ shift: 0, seconds: 0 });
		// Farther, at 30 px a second over the middle 60% of the run.
		expect(marqueeRun(127, 37)).toEqual({ shift: 90, seconds: 5 });
	});

	// #791: at the sidebar's default 288 px the title line leaves the filter's picked option 63 px of words: English's
	// Spaces take 44, Russian's Пространства 88.
	test("words fit a box as wide as they are, and not one a layout unit narrower", () => {
		expect(wordsFit(44, 63)).toBe(true);
		expect(wordsFit(88, 63)).toBe(false);
		expect(wordsFit(44.484375, 44.484375)).toBe(true);
		// A 128th of a pixel: one layout unit on a screen at 200%, which a line's ellipsis takes for an overflow.
		expect(wordsFit(44.484375, 44.484375 - 1 / 128)).toBe(false);
		// Sizes the browser reported rounded apart.
		expect(wordsFit(44.48439, 44.484375)).toBe(true);
	});

	test("a segmented control's clipped option gives its label whole in its tooltip, over its title", () => {
		const chats = { label: "Keskustelut", title: "Vain chatit" };
		expect(segmentTitle(chats, false)).toBe("Vain chatit");
		expect(segmentTitle(chats, true)).toBe("Keskustelut\nVain chatit");
		expect(segmentTitle({ label: "Kaikki" }, true)).toBe("Kaikki");
		expect(segmentTitle({ label: "Kaikki" }, false)).toBeUndefined();
	});
});
