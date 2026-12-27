import { describe, expect, test } from "bun:test";
import { createRawSnippet } from "svelte";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { statusDotClass } from "$lib/status";
import { drawnBorder, drawnWidth, tags, type Tag } from "../server-render";
import { buttonClass, iconButtonClass, pillClass, PRESENCE_SIZES } from "./recipes";
import { presenceCut, screenCut, statusCut } from "./cut-outs";

// What each primitive of the design system (#357) draws, as the server renders it. What they do once open (keys,
// placement, focus, what closes them) is bits-ui's own, checked in a browser on the foundation's gallery page.
const load = async (name: string) => (await import(`./${name}.svelte`)).default;
const [Avatar, Button, ContextMenu, Dialog, IconButton, Kbd, Menu, Pill, Popover, Segmented, Sheet] = await Promise.all(
	[
		"Avatar",
		"Button",
		"ContextMenu",
		"Dialog",
		"IconButton",
		"Kbd",
		"Menu",
		"Pill",
		"Popover",
		"Segmented",
		"Sheet",
	].map(load),
);
const [SpaceIcon, Toggle, Tooltip] = await Promise.all(["SpaceIcon", "Toggle", "Tooltip"].map(load));

const text = (label: string) => createRawSnippet(() => ({ render: () => `<span data-label>${label}</span>` }));
// What opens a floating primitive: a button that takes the props it is handed, as a caller's would.
const opener = createRawSnippet<[Record<string, unknown>]>((props) => ({
	render: () =>
		`<button data-opener ${Object.entries(props())
			.filter(([, value]) => typeof value === "string" || typeof value === "boolean")
			.map(([name, value]) => `${name}="${String(value)}"`)
			.join(" ")}>Open</button>`,
}));
const classes = (tag: Tag) => (tag.attributes.class ?? "").split(/\s+/);
const styles = (tag: Tag) =>
	Object.fromEntries(
		(tag.attributes.style ?? "")
			.split(";")
			.map((declaration) => declaration.split(":").map((part) => part.trim()))
			.filter(([name]) => name),
	);

describe("Button", () => {
	test("is a button in its variant's and size's classes, with what the caller adds", async () => {
		const [button, label] = await tags(Button, {
			variant: "secondary",
			size: "sm",
			class: "w-full",
			children: text("Copy link"),
		});
		expect(button!.name).toBe("button");
		expect(button!.attributes.type).toBe("button");
		expect(classes(button!)).toEqual(expect.arrayContaining([...buttonClass("secondary", "sm").split(" "), "w-full"]));
		expect(label!.attributes["data-label"]).toBeDefined();
	});

	test("is primary and 34 px unless told otherwise", async () => {
		const [button] = await tags(Button, { children: text("Send") });
		expect(classes(button!)).toEqual(expect.arrayContaining(buttonClass("primary", "md").split(" ")));
	});

	test("with an href, is a link", async () => {
		const [link] = await tags(Button, { href: "https://duvet.chat", children: text("Open") });
		expect(link!.name).toBe("a");
		expect(link!.attributes.href).toBe("https://duvet.chat");
	});

	test("disabled, says so", async () => {
		const [button] = await tags(Button, { disabled: true, children: text("Send") });
		expect(button!.attributes.disabled).toBeDefined();
	});
});

describe("IconButton", () => {
	test("is named for a screen reader by its label", async () => {
		const [button, ...rest] = await tags(IconButton, { label: "Pinned messages", children: text("") });
		expect(button!.name).toBe("button");
		expect(button!.attributes["aria-label"]).toBe("Pinned messages");
		expect(classes(button!)).toEqual(expect.arrayContaining(iconButtonClass("md", false).split(" ")));
		// Its icon, and no badge.
		expect(rest).toHaveLength(1);
	});

	test("active and small, draws so", async () => {
		const [button] = await tags(IconButton, { label: "Members", size: "sm", active: true, children: text("") });
		expect(classes(button!)).toEqual(expect.arrayContaining(iconButtonClass("sm", true).split(" ")));
	});

	test("with a badge, has the accent's dot on its corner, hidden from a screen reader", async () => {
		const [, , badge] = await tags(IconButton, { label: "Notifications", badge: true, children: text("") });
		expect(classes(badge!)).toEqual(expect.arrayContaining(["bg-duvet-accent", "rounded-full", "size-[7px]"]));
		expect(badge!.attributes["aria-hidden"]).toBe("true");
	});
});

describe("Kbd", () => {
	test("a key cap is a kbd, 18 px tall on the key fill", async () => {
		const [kbd] = await tags(Kbd, { children: text("⌘K") });
		expect(kbd!.name).toBe("kbd");
		expect(classes(kbd!)).toEqual(
			expect.arrayContaining(["bg-duvet-kbd", "text-duvet-ink2", "h-[18px]", "rounded-[5px]"]),
		);
	});
});

describe("Pill", () => {
	test("is a toggle button that says whether it's picked", async () => {
		const [on] = await tags(Pill, { pressed: true, children: text("Images") });
		expect(on!.name).toBe("button");
		expect(on!.attributes["aria-pressed"]).toBe("true");
		expect(classes(on!)).toEqual(expect.arrayContaining(pillClass(true).split(" ")));
		const [off] = await tags(Pill, { children: text("Links") });
		expect(off!.attributes["aria-pressed"]).toBe("false");
		expect(classes(off!)).toEqual(expect.arrayContaining(pillClass(false).split(" ")));
	});

	test("static, is a label and no button", async () => {
		const [pill] = await tags(Pill, { static: true, pressed: true, children: text("Crew") });
		expect(pill!.name).toBe("span");
		expect(pill!.attributes["aria-pressed"]).toBeUndefined();
		expect(classes(pill!)).toEqual(expect.arrayContaining(pillClass(true).split(" ")));
	});
});

describe("Toggle", () => {
	test("is a switch, named, that says whether it's on", async () => {
		const [on, knob] = await tags(Toggle, { checked: true, label: "Noise suppression" });
		expect(on!.attributes.role).toBe("switch");
		expect(on!.attributes["aria-checked"]).toBe("true");
		expect(on!.attributes["aria-label"]).toBe("Noise suppression");
		expect(classes(on!)).toEqual(
			expect.arrayContaining(["bg-duvet-toggle-off", "data-[state=checked]:bg-duvet-accent", "h-6", "w-10"]),
		);
		// The knob slides 16 px on the overshoot, and not at all under reduced motion.
		expect(classes(knob!)).toEqual(
			expect.arrayContaining([
				"bg-fixed-white",
				"size-[18px]",
				"data-[state=checked]:translate-x-4",
				"ease-overshoot",
				"duration-[250ms]",
				"motion-reduce:transition-none",
			]),
		);
		const [off] = await tags(Toggle, { label: "Faces in voice" });
		expect(off!.attributes["aria-checked"]).toBe("false");
	});

	test("disabled, says so", async () => {
		const [toggle] = await tags(Toggle, { checked: true, disabled: true, label: "Locked" });
		expect(toggle!.attributes.disabled).toBeDefined();
	});
});

describe("Segmented", () => {
	const options = [
		{ value: "all", label: "All" },
		{ value: "chats", label: "Chats" },
		{ value: "spaces", label: "Spaces" },
	];

	test("is a named radio group with a radio per option, the pick checked", async () => {
		const found = await tags(Segmented, { options, value: "chats", label: "Show in the sidebar" });
		const [group] = found;
		expect(group!.attributes.role).toBe("radiogroup");
		expect(group!.attributes["aria-label"]).toBe("Show in the sidebar");
		const radios = found.filter((tag) => tag.attributes.role === "radio");
		expect(radios.map((radio) => radio.attributes["aria-checked"])).toEqual(["false", "true", "false"]);
	});

	test("tells its thumb how many options there are and which is picked", async () => {
		const [group, thumb] = await tags(Segmented, { options, value: "spaces", label: "Show in the sidebar" });
		expect(styles(group!)).toMatchObject({ "--n": "3", "--i": "2" });
		expect(thumb!.attributes["aria-hidden"]).toBe("true");
		// A third of the track wide, moved by its own width per place, on the spring.
		expect(classes(thumb!)).toEqual(
			expect.arrayContaining([
				"w-[calc((100%-6px)/var(--n))]",
				"translate-x-[calc(var(--i)*100%)]",
				"ease-spring",
				"duration-[250ms]",
				"motion-reduce:transition-none",
				"bg-duvet-seg-thumb",
			]),
		);
	});

	test("keeps each option's icon whole in a tight column, its words giving way (#426)", async () => {
		const icon = (await import("@lucide/svelte/icons/layout-grid")).default;
		const found = await tags(Segmented, {
			options: options.map((option) => ({ ...option, icon })),
			value: "all",
			label: "Show in the sidebar",
		});
		// The option's row would take the width it lacks from the one item that can shrink, the icon: at the sidebar's
		// narrowest a column is 68.7 px, and Spaces' icon was drawn 0 px wide.
		const icons = found.filter((tag) => tag.name === "svg");
		expect(icons).toHaveLength(3);
		for (const svg of icons) expect(classes(svg)).toContain("shrink-0");
		const radios = found.filter((tag) => tag.attributes.role === "radio");
		for (const radio of radios) expect(classes(radio)).toEqual(expect.arrayContaining(["justify-center", "px-0.5"]));
		// Past its 2 px, its padding is a spacer either side, 10 px as before, that gives way before the words do.
		const spacers = found.filter((tag) => classes(tag).includes("shrink-[1000]"));
		expect(spacers).toHaveLength(6);
		for (const spacer of spacers) expect(classes(spacer)).toEqual(expect.arrayContaining(["w-2.5", "min-w-0"]));
		for (const svg of icons) expect(classes(svg)).toContain("mr-[5px]");
	});

	// #562: a longer language's label in a column too narrow for it keeps its icon beside it, and scrolls.
	test("draws each label whole in a window that clips it, its icon beside it, named by its words", async () => {
		const icon = (await import("@lucide/svelte/icons/layout-grid")).default;
		const found = await tags(Segmented, {
			options: options.map((option) => ({ ...option, icon })),
			value: "all",
			label: "Show in the sidebar",
		});
		const radios = found.filter((tag) => tag.attributes.role === "radio");
		for (const radio of radios) {
			expect(radio.attributes["aria-label"]).toBeUndefined();
			expect(classes(radio)).toEqual(expect.arrayContaining(["min-w-0", "group/segment"]));
			const after = found.slice(found.indexOf(radio) + 1);
			const box = after.find((tag) => classes(tag).includes("overflow-hidden"))!;
			// The window shrinks, clips and keeps the descenders; the words in it stay whole, on one line.
			expect(classes(box)).toEqual(expect.arrayContaining(["min-w-0", "overflow-hidden", "leading-normal"]));
			expect(classes(box)).not.toContain("truncate");
			// Taken to fit until measured: neither faded nor scrolling.
			expect(box.attributes.class).not.toContain("mask-image");
			const words = after[after.indexOf(box) + 1]!;
			expect(classes(words)).toContain("inline-block");
			expect(words.attributes.class).not.toContain("animate-marquee");
		}
		// Every option shows its icon: none is ever shown by its icon alone.
		expect(found.filter((tag) => tag.name === "svg")).toHaveLength(3);
		// Its tooltip is its title until its label is clipped.
		expect(radios.map((radio) => radio.attributes.title)).toEqual([undefined, undefined, undefined]);
	});

	// What a clipped label is drawn with is set once it's measured, which a page drawn on the server never is.
	test("scrolls a clipped label only while its option is pointed at or focused, faded at its edges", async () => {
		const source = await Bun.file(new URL("./Segmented.svelte", import.meta.url)).text();
		expect(source).toContain(
			'const SCROLLS = "group-hover/segment:animate-marquee group-focus-visible/segment:animate-marquee";',
		);
		expect(source).toContain(
			"[mask-image:linear-gradient(to_right,transparent,#000_3px,#000_calc(100%-3px),transparent)]",
		);
		expect(source).toContain("{clipped[option.value] ? SCROLLS : ''}");
		expect(source).toContain("{clipped[option.value] ? CLIPPED : ''}");
	});
});

describe("Avatar", () => {
	// What an avatar without a picture draws after its frame and its clip: its presence.
	const presenceOf = (found: Tag[]) => found.slice(2);

	test("is a circle of its size, with the picture and its alternative text", async () => {
		const [frame, clip, img, ...rest] = await tags(Avatar, { src: "/a.png", name: "Tamsin Hale", size: 40 });
		expect(styles(frame!)).toMatchObject({ width: "40px", height: "40px" });
		expect(classes(clip!)).toEqual(expect.arrayContaining(["rounded-full", "overflow-hidden"]));
		expect(img!.attributes).toMatchObject({ src: "/a.png", alt: "Tamsin Hale" });
		// No presence unless a status is given.
		expect(rest).toEqual([]);
	});

	test("a bot's is a rounded square: circles are for people", async () => {
		const [, clip] = await tags(Avatar, { src: "/bot.png", bot: true });
		expect(classes(clip!)).toContain("rounded-[28%]");
		expect(classes(clip!)).not.toContain("rounded-full");
	});

	test("draws the caller's own picture in place of an image", async () => {
		const found = await tags(Avatar, { src: "/a.png", children: text("face") });
		expect(found.some((tag) => tag.name === "img")).toBe(false);
		expect(found.some((tag) => tag.attributes["data-label"] !== undefined)).toBe(true);
	});

	// #773: the dot every avatar of its size has (PRESENCE_DOTS), drawn by StatusDot as every status dot is, its 2 px
	// ring a border inside its width: it stands 3 px out, the ring and 1 px, so its colour reaches 1 px past the avatar.
	// The profile row's 36 px avatar has a 16 px dot. The ring is a gap, cut out of the picture under it (#843).
	test("presence is the dot every avatar of its size has, its place cut out of the picture", async () => {
		for (const [size, width] of [
			[26, 12],
			[32, 14],
			[35, 14],
			[36, 16],
			[40, 13],
		] as const) {
			const found = await tags(Avatar, { size, status: "online" });
			const [holder, presence] = presenceOf(found);
			expect(found[1]!.attributes.style).toBe(`clip-path: ${presenceCut(size, { right: 3, bottom: 3 }, false, 2)};`);
			expect(classes(holder!)).toEqual(expect.arrayContaining(["absolute", "-right-[3px]", "-bottom-[3px]"]));
			expect([drawnWidth(presence), drawnBorder(presence)]).toEqual([width, 2]);
			expect(classes(presence!)).toEqual(
				expect.arrayContaining(["rounded-full", "aspect-square", "border-transparent", statusDotClass("online")]),
			);
		}
	});

	test("idle keeps the app's warning color, and do not disturb has its bar, cut out of the dot", async () => {
		const [, idle] = presenceOf(await tags(Avatar, { status: "idle" }));
		expect(classes(idle!)).toContain(statusDotClass("idle"));
		const [, dnd, ...rest] = presenceOf(await tags(Avatar, { status: "dnd" }));
		expect(classes(dnd!)).toContain(statusDotClass("dnd"));
		expect(dnd!.attributes.style).toBe(`clip-path: ${statusCut("dnd", PRESENCE_SIZES[32])};`);
		expect(rest).toEqual([]);
	});

	// The green ring round the picture of someone who speaks: the dot's gap cuts it too, so it never runs into the dot.
	test("someone speaking has a ring, inside what the dot's gap is cut out of", async () => {
		const [, still] = await tags(Avatar, { status: "online" });
		expect(classes(still!)).not.toContain("ring-2");
		const [, speaking] = await tags(Avatar, { status: "online", speaking: true });
		expect(classes(speaking!)).toEqual(expect.arrayContaining(["ring-2", "ring-duvet-alive"]));
		// The 32 px picture's cut leaves the 2 px round it.
		expect(speaking!.attributes.style).toContain("M-2 -2h36v36h-36z");
		// No presence, no cut.
		expect((await tags(Avatar, { speaking: true }))[1]!.attributes.style).toBeUndefined();
	});

	// As wide as the dot, in the same place and with the same gap (StatusDot draws it, #773): the second ink, a quarter of
	// the dot's colour across (3 px of its 10), round a hole.
	test("offline is a hollow ring in the second ink, as wide as the dot", async () => {
		const [holder, offline, ...rest] = presenceOf(await tags(Avatar, { size: 32, status: "offline" }));
		expect(classes(holder!)).toEqual(expect.arrayContaining(["absolute", "-right-[3px]", "-bottom-[3px]"]));
		expect(classes(offline!)).toEqual(
			expect.arrayContaining([
				"rounded-full",
				"aspect-square",
				"border-transparent",
				"shadow-[inset_0_0_0_3px_var(--duvet-ink2)]",
			]),
		);
		expect([drawnWidth(offline), drawnBorder(offline)]).toEqual([14, 2]);
		expect(classes(offline!)).not.toContain(statusDotClass("online"));
		expect(rest).toEqual([]);
	});

	// #82: someone connected only from the mobile app shows as a phone, as the app draws it (StatusDot).
	test("someone only on their phone gets the phone, as wide as the dot, its place cut out as the dot's is", async () => {
		const found = await tags(Avatar, { size: 40, status: "online", mobileOnly: true });
		const [holder, phone, body] = presenceOf(found);
		expect(found[1]!.attributes.style).toBe(`clip-path: ${presenceCut(40, { right: 3, bottom: 3 }, true, 2)};`);
		expect(classes(holder!)).toEqual(expect.arrayContaining(["absolute", "-right-[3px]", "-bottom-[3px]"]));
		expect(classes(phone!)).toContain("aspect-[2/3]");
		expect([drawnWidth(phone), drawnBorder(phone)]).toEqual([13, 2]);
		expect(body!.attributes.style).toBe(`clip-path: ${screenCut("online", PRESENCE_SIZES[40])};`);
	});
});

describe("SpaceIcon", () => {
	test("is a rounded square, its corners 27% of its size, never a circle", async () => {
		const [icon] = await tags(SpaceIcon, { name: "Harbour Lights", size: 44 });
		expect(styles(icon!)).toMatchObject({
			width: "44px",
			height: "44px",
			"border-radius": "12px",
			"font-size": "20px",
		});
		expect(classes(icon!)).not.toContain("rounded-full");
		expect(classes(icon!)).toEqual(expect.arrayContaining(["font-serif", "bg-duvet-secondary-fill"]));
	});

	test("shows its picture when it has one, and nothing to read: the name is beside it", async () => {
		const [, img] = await tags(SpaceIcon, { name: "Harbour Lights", src: "/icon.png" });
		expect(img!.attributes).toMatchObject({ src: "/icon.png", alt: "" });
	});
});

describe("what floats", () => {
	test("a tooltip, a menu and a popover hand their opener what makes it one", async () => {
		// A tooltip's opener carries its text, which the page's one tooltip draws (TooltipLayer, #843).
		const [tip] = await tags(Tooltip, { text: "Mute", keys: "⇧⌘M", side: "bottom", trigger: opener });
		expect(tip!.attributes).toMatchObject({ "data-tip": "Mute", "data-tip-keys": "⇧⌘M", "data-tip-side": "bottom" });
		expect(tip!.attributes["data-opener"]).toBeDefined();

		const [menu] = await tags(Menu, { trigger: opener, children: text("items") });
		expect(menu!.attributes).toMatchObject({ "aria-haspopup": "menu", "aria-expanded": "false" });

		const [popover] = await tags(Popover, { trigger: opener, children: text("panel") });
		expect(popover!.attributes).toMatchObject({ "aria-haspopup": "dialog", "aria-expanded": "false" });

		// A right-click menu's target carries no bits-ui trigger mark: bits-ui's popovers and dialogs take a left press on
		// anything marked so for one outside them, and closed before a click on such a target inside them landed (#758).
		const [target] = await tags(ContextMenu, { target: opener, children: text("items") });
		expect(target!.attributes["data-context-menu-trigger"]).toBeUndefined();
	});

	test("closed, none of them draws its panel", async () => {
		for (const found of [
			await tags(Tooltip, { text: "Mute", trigger: opener }),
			await tags(Menu, { trigger: opener, children: text("items") }),
			await tags(Popover, { trigger: opener, children: text("panel") }),
			await tags(ContextMenu, { target: opener, children: text("items") }),
		]) {
			expect(found.map((tag) => tag.name)).toEqual(["button"]);
		}
		expect(await tags(Sheet, { title: "New room", children: text("fields") })).toEqual([]);
		expect(await tags(Dialog, { title: "Delete this room?", actions: text("buttons") })).toEqual([]);
	});
});

// The recipes each one's source must keep: what a render on the server can't show (a closed panel's classes).
describe("the floating panels' recipes", () => {
	const source = (name: string) => readFileSync(join(import.meta.dir, `${name}.svelte`), "utf8");

	// When it shows is lib/tips.ts's (tips.test.ts).
	test("the tooltip points at its control, above everything, and never takes the pointer", () => {
		const tooltip = source("../TooltipLayer");
		for (const name of ["bg-duvet-tip-bg", "text-duvet-tip-ink", "z-[3000]", "pointer-events-none", "animate-tip-in"])
			expect(tooltip).toContain(name);
		expect(tooltip).toContain("text-duvet-tip-dim");
		// The arrow in the tooltip's own colours, its edge carried on; bits-ui hides one a window's edge moves off its
		// control's centre, and this one still shows.
		expect(tooltip).toMatch(/<Tooltip\.Arrow>[^]*fill-duvet-tip-bg[^]*stroke-duvet-line[^]*<\/Tooltip\.Arrow>/);
		expect(tooltip).toMatch(/<Tooltip\.Arrow>[^]*visibility: visible/);
	});

	test("menus, submenus and popovers arrive from the side that faces their anchor, 10 px from the window's edges", () => {
		for (const name of ["Menu", "ContextMenu", "MenuSub", "Popover"]) {
			expect(source(name), name).toContain("origin-(--bits-floating-transform-origin)");
			expect(source(name), name).toContain("collisionPadding={10}");
		}
		expect(source("Menu")).toContain("sideOffset={6}");
		expect(source("Popover")).toContain("sideOffset = 8");
		expect(source("Popover")).toContain("animate-float-in");
		// A submenu is a layer above its menu, and in the page's root as the menu is: its panel is in the portal, in the
		// holder that carries the layer it claimed as it opened (lib/overlay-layers.ts).
		expect(source("MenuSub")).toContain("z-[1001]");
		expect(source("MenuSub")).toMatch(
			/<DropdownMenu\.Portal>(?:(?!<\/DropdownMenu\.Portal>)[^])*<DropdownMenu\.SubContent[^]*<\/DropdownMenu\.Portal>/,
		);
		for (const name of ["Menu", "ContextMenu", "MenuSub", "Popover"]) {
			// A context menu over what floats above every overlay (the call card, the notices) goes above it too (#445).
			expect(source(name), name).toMatch(/style=\{layerStyle\((?:layer|Math\.max\(layer, above \+ 1\))\)\}/);
			// Claimed as it opens and kept while its panel leaves (#822).
			expect(source(name), name).toMatch(
				/const shown = \$derived\(open \|\| (?:panel|hold) !== null\);\s*const layer = \$derived\(shown \? claimLayer\(\) : 0\);/,
			);
		}
	});

	// An item that stays open after it told a screen reader the opposite of its check: bits-ui turned its own state over
	// after onSelect had turned the caller's, which it had just taken (#696).
	test("a menu's checkbox item has its caller's state, and keeps none of its own", () => {
		expect(source("MenuItem")).toMatch(
			/<DropdownMenu\.CheckboxItem\s+bind:checked=\{\(\) => checked \?\? false, \(\) => \{\}\}/,
		);
	});

	test("the sheet and the dialog are the floating card over the scrim, on the sheets' layer, with a Fraunces title", () => {
		for (const name of ["Sheet", "Dialog"]) {
			const panel = source(name);
			for (const expected of [
				"class={SCRIM}",
				"{FLOATING_CARD} animate-sheet-in",
				"rounded-3xl",
				"font-serif-lg",
				"text-[21px]",
			])
				expect(panel, name).toContain(expected);
		}
		expect(source("Sheet")).toContain("w-[min(520px,calc(100%-48px))]");
		expect(source("Sheet")).toContain("max-h-[84%]");
		// A question waits for its answer: the dialog is an alert dialog, which a press outside doesn't close.
		expect(source("Dialog")).toContain("<AlertDialog.Root");
		expect(source("Sheet")).toContain("<Dialog.Root");
	});

	test("every primitive takes its props through runes and has no style block of its own", () => {
		const files = readdirSync(import.meta.dir).filter((file) => file.endsWith(".svelte"));
		expect(files.length).toBeGreaterThanOrEqual(18);
		for (const file of files) {
			const component = readFileSync(join(import.meta.dir, file), "utf8");
			// Props through the rune, when it has any.
			if (/\blet \{/.test(component)) expect(component, file).toContain("$props()");
			expect(component, file).not.toMatch(/<style[\s>]|export let /);
		}
	});
});
