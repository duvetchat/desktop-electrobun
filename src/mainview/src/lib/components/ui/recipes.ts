// The design system's recipes (#357, docs/redesign/DESIGN-MAP.md §1 and S-42 to S-47): the classes and the small sums
// the primitives in this folder share. Solid fills for controls, the card for what floats, circles for people only.

export type ButtonVariant = "primary" | "secondary" | "danger" | "warn" | "quiet";
export type ControlSize = "md" | "sm";

const BUTTON_BASE =
	"inline-flex shrink-0 items-center justify-center gap-1.5 font-medium whitespace-nowrap leading-none " +
	"transition-[box-shadow,transform,filter,background-color] duration-[120ms] motion-reduce:transition-none " +
	"disabled:pointer-events-none disabled:opacity-45 disabled:shadow-none " +
	"aria-disabled:pointer-events-none aria-disabled:opacity-45 aria-disabled:shadow-none";

const BUTTON_SIZE: Record<ControlSize, string> = {
	md: "h-[34px] rounded-control px-3.5 text-[13px]",
	sm: "h-7 rounded-tile px-2.5 text-[12.5px]",
};

// A filled control darkens evenly on hover, whatever its fill: an inset shadow of the hover ink.
const BUTTON_VARIANT: Record<ButtonVariant, string> = {
	primary:
		"bg-duvet-accent text-duvet-on-accent shadow-duvet-control hover:brightness-[1.06] " +
		"active:shadow-duvet-press active:translate-y-[0.5px]",
	secondary:
		"bg-duvet-secondary-fill text-duvet-accent-text hover:shadow-[inset_0_0_0_100px_var(--duvet-hover)] " +
		"active:shadow-duvet-press",
	danger:
		"bg-duvet-danger text-duvet-on-danger shadow-duvet-control hover:brightness-[1.06] " +
		"active:shadow-duvet-press active:translate-y-[0.5px]",
	warn:
		"bg-duvet-warn text-duvet-bg shadow-duvet-control hover:brightness-[1.06] " +
		"active:shadow-duvet-press active:translate-y-[0.5px]",
	quiet: "text-duvet-ink2 hover:bg-duvet-hover hover:text-duvet-ink active:bg-duvet-hover-strong",
};

/** A button's classes: primary (cobalt), secondary (a tinted fill), danger, or quiet (no fill until hovered). */
export function buttonClass(variant: ButtonVariant = "primary", size: ControlSize = "md"): string {
	return `${BUTTON_BASE} ${BUTTON_SIZE[size]} ${BUTTON_VARIANT[variant]}`;
}

/** An icon button's classes: 30 px (26 small), idle in the second ink; `active` is the picked look; `danger` turns
 *  its hover to the destructive colour for a removal. */
export function iconButtonClass(size: ControlSize = "md", active = false, danger = false): string {
	const box = size === "sm" ? "size-[26px] rounded-lg" : "size-[30px] rounded-tile";
	const ink = danger
		? "hover:bg-duvet-danger/15! hover:text-duvet-danger!"
		: active
			? "bg-duvet-accent-tint text-duvet-accent-text"
			: "text-duvet-ink2 hover:bg-duvet-hover hover:text-duvet-ink active:bg-duvet-hover-strong";
	return (
		`relative inline-grid shrink-0 place-items-center transition-colors motion-reduce:transition-none duration-[120ms] ` +
		`disabled:pointer-events-none disabled:opacity-45 ${box} ${ink}`
	);
}

/** The focus mark a card, row or custom control draws when the keys reach it: the accent's line, 2 px off, with no
 *  browser outline of its own. */
export const FOCUS_RING =
	"focus-override focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-duvet-accent";

/** The same mark drawn inside the element, for a sidebar or tab row whose neighbours would clip it. */
export const FOCUS_RING_INSET =
	"focus-override focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-duvet-accent";

/** An icon's tile: the secondary fill under the accent's glyph, 30 px, 26 small, or 34 large. */
export function iconTileClass(size: "md" | "sm" | "lg" = "md", tone: "accent" | "ink" = "accent"): string {
	const box =
		size === "lg"
			? "size-[34px] rounded-tile"
			: size === "md"
				? "size-[30px] rounded-tile"
				: "size-[26px] rounded-tile";
	return `bg-duvet-secondary-fill grid shrink-0 place-items-center ${box} ${
		tone === "accent" ? "text-duvet-accent-text" : "text-duvet-ink2"
	}`;
}

/** A card's icon button, as a friend's row has beside their name: 36 px square on a raised card, its glyph turning to
 *  the destructive colour when it is a removal. */
export function cardIconButtonClass(danger = false): string {
	return (
		"bg-duvet-card text-duvet-ink2 shadow-duvet-raised relative flex size-9 shrink-0 items-center justify-center " +
		`rounded-row transition-colors motion-reduce:transition-none ${FOCUS_RING} ` +
		(danger ? "hover:text-duvet-danger" : "hover:text-duvet-ink")
	);
}

/** What floats over the page (a menu, a popover, a picker, a sheet, a notice, a toast, the hover bar): the card, opaque,
 *  with its float shadow and a 1 px edge in the line's colour, a border inside its box: a surface with padding takes
 *  1 px less of it, so what's inside stays where it was. Nothing shows through it (#808: no glass, no backdrop blur). */
export const FLOATING_CARD = "bg-duvet-card border-duvet-line border shadow-duvet-float";

/** What dims the page under a dialog, a sheet or the quick switcher; it fades out as they close (#822). */
export const SCRIM = "bg-duvet-scrim animate-scrim-in data-[state=closed]:animate-scrim-out fixed inset-0 z-[900]";

// One text field for the whole app (#357, the prototype's `.field > input`): on the card's fill, recessed (the well)
// inside a hairline border, 11 px corners, 13.5 px text. Focused, the border turns to the accent inside a 3 px tint; a
// field marked wrong (aria-invalid) has the danger's border. Its border is its focus mark, so it takes no global
// outline. The border is inside the field's box, so each padding below is 1 px less than the text's inset, and the
// fill stops at it (bg-clip-padding), so the hairline lies over what's behind the field, as its ring did.
const FIELD_BASE =
	"bg-duvet-card text-duvet-ink placeholder:text-duvet-ink2 focus-override w-full rounded-control " +
	"border-duvet-line border bg-clip-padding shadow-duvet-well " +
	"transition-[box-shadow,border-color] duration-[120ms] motion-reduce:transition-none " +
	"outline-none focus:border-duvet-accent focus:shadow-[var(--duvet-shadow-well),0_0_0_3px_var(--duvet-accent-tint)] " +
	"aria-invalid:border-duvet-danger aria-invalid:shadow-duvet-well disabled:opacity-50";

/** A text field's classes: one line (38 px, or 44 large), a smaller line for a row's own input (32 px), or `area` for
 *  several lines, which the user can't resize unless the caller says so. Sheets, dialogs, Settings and the sign-in
 *  pages all draw this one; Settings asks for the larger size. */
export function fieldClass(kind: "line" | "sm" | "area" = "line", size: "md" | "lg" = "md"): string {
	if (kind === "sm") return `${FIELD_BASE} h-8 px-[9px] text-[13px]`;
	const text = size === "lg" ? "text-[14.5px]" : "text-[13.5px]";
	if (kind === "area") return `${FIELD_BASE} ${text} resize-none px-[11px] py-[7px] leading-[1.4]`;
	return size === "lg" ? `${FIELD_BASE} h-11 px-[13px] ${text}` : `${FIELD_BASE} h-[38px] px-[11px] ${text}`;
}

/** A count on a row, a tab or a button (unread mentions, requests waiting): a small round badge, 18 px, or 16 px
 *  (`sm`) where the row is tight (a tab, a result, a section of Settings). On the accent unless the caller draws its
 *  own fill (`filled` false). */
export function countBadgeClass(size: "md" | "sm" = "md", filled = true): string {
	const shape = size === "md" ? "h-[18px] min-w-[18px] px-1.5" : "h-4 min-w-4 px-1";
	const fill = filled ? " bg-duvet-accent text-duvet-on-accent" : "";
	return `flex shrink-0 items-center justify-center rounded-full text-[10.5px] font-bold tabular-nums ${shape}${fill}`;
}

/** An overline: the small uppercase label over a group of rows (a profile's About, a picker's category, a section). */
export const OVERLINE = "text-duvet-ink2 text-[10.5px] font-semibold tracking-[0.06em] uppercase";

/** A pill's classes: a small raised chip; picked, it takes the chosen fill and ink. */
export function pillClass(picked = false): string {
	const state = picked
		? "bg-duvet-chosen text-duvet-chosen-ink"
		: "bg-duvet-pill text-duvet-ink shadow-duvet-raised hover:shadow-duvet-lifted";
	return (
		`inline-flex h-7 shrink-0 items-center gap-[5px] rounded-tile px-[11px] text-[12.5px] leading-none ` +
		`font-medium whitespace-nowrap transition-shadow duration-[120ms] motion-reduce:transition-none ${state}`
	);
}

/** A menu's panel: the floating card, 224 to 320 wide, which floats in and out (#822). */
export const MENU_PANEL = `${FLOATING_CARD} z-[1000] min-w-56 max-w-80 rounded-panel p-[5px] outline-none animate-float-in data-[state=closed]:animate-float-out`;

/** A menu item's classes; the one under the pointer or the keys, and an open submenu's, take the accent tint. */
export function menuItemClass(danger = false): string {
	return (
		"flex min-h-8 w-full items-center gap-2.5 rounded-tile py-1.5 pr-2.5 pl-2 text-left text-[13px] leading-[1.2] " +
		"font-medium outline-none select-none data-highlighted:bg-duvet-accent-tint data-[state=open]:bg-duvet-accent-tint " +
		"data-disabled:pointer-events-none data-disabled:opacity-45 " +
		(danger ? "text-duvet-danger" : "text-duvet-ink")
	);
}

/**
 * A presence dot's size by the size of the avatar it sits on, for every avatar the app draws one on (#773): its width,
 * its ring included, and the ring, a border inside that width that is only a gap: it has no colour, and the avatar is
 * cut out under it (presenceCut: cut-outs.ts, #843). Every dot on an avatar (Avatar, StatusDot) takes its classes from
 * here, so avatars of one size have the same dot wherever they are. Written out whole, as Tailwind only makes the
 * classes it finds in the source.
 */
export const PRESENCE_DOTS = {
	// The Now section's online friends: 12 px, 8 of them colour.
	26: "w-3 border-2",
	// The chats list, as the members list beside it: 14 px, 10 of colour.
	32: "w-3.5 border-2",
	// The members list: 14 px, 10 of colour.
	35: "w-3.5 border-2",
	// The profile row: 16 px, 12 of colour.
	36: "w-4 border-2",
	// The Friends page: 13 px, 9 of colour.
	40: "w-[13px] border-2",
	// A profile's card in Settings: 27 px, its ring 4 as the ring round that avatar, 19 of colour.
	80: "w-[27px] border-4",
	// A profile's popover (#818): 34 px, its ring 4, 26 of colour, the design's.
	100: "w-[34px] border-4",
} as const;

/** The size of an avatar the app draws a presence dot on. */
export type PresenceAvatar = keyof typeof PRESENCE_DOTS;

/** What those classes give each dot, in px: its width, its ring included, and that ring's. The cuts go by them, out of
 * the avatar under the dot and out of the dot (cut-outs.ts). */
export const PRESENCE_SIZES = {
	26: { width: 12, ring: 2 },
	32: { width: 14, ring: 2 },
	35: { width: 14, ring: 2 },
	36: { width: 16, ring: 2 },
	40: { width: 13, ring: 2 },
	80: { width: 27, ring: 4 },
	100: { width: 34, ring: 4 },
} as const satisfies Record<PresenceAvatar, { width: number; ring: number }>;

/** A presence dot with no avatar under it, so with no ring, beside a status's name: in a line (a DM's header), 8 px;
 * in the status menu, centred on the status's name and the line under it, 14 px, the members list's dot's width; in a
 * profile's status pill (#818), 27 px, the design's. */
export const PRESENCE_DOTS_ALONE = { line: "w-2", menu: "w-3.5", pick: "w-[27px]" } as const;

/** What those classes give each dot alone, in px, as PRESENCE_SIZES has it for one on an avatar: no ring. */
export const PRESENCE_SIZES_ALONE = {
	line: { width: 8, ring: 0 },
	menu: { width: 14, ring: 0 },
	pick: { width: 27, ring: 0 },
} as const satisfies Record<keyof typeof PRESENCE_DOTS_ALONE, { width: number; ring: number }>;

/** Offline's dot is hollow (#773): a ring of the second ink inside the dot's own ring, round a hole of what's behind it,
 * a quarter of the dot's colour across (rounded), by the avatar the dot sits on as PRESENCE_DOTS sizes it. */
export const PRESENCE_HOLLOW = {
	26: "shadow-[inset_0_0_0_2px_var(--duvet-ink2)]",
	32: "shadow-[inset_0_0_0_3px_var(--duvet-ink2)]",
	35: "shadow-[inset_0_0_0_3px_var(--duvet-ink2)]",
	36: "shadow-[inset_0_0_0_3px_var(--duvet-ink2)]",
	40: "shadow-[inset_0_0_0_2px_var(--duvet-ink2)]",
	80: "shadow-[inset_0_0_0_5px_var(--duvet-ink2)]",
	100: "shadow-[inset_0_0_0_7px_var(--duvet-ink2)]",
} as const satisfies Record<PresenceAvatar, string>;

/** The same hollow for a dot alone, which has no ring of its own: a quarter of its width. */
export const PRESENCE_HOLLOW_ALONE = {
	line: "shadow-[inset_0_0_0_2px_var(--duvet-ink2)]",
	menu: "shadow-[inset_0_0_0_4px_var(--duvet-ink2)]",
	pick: "shadow-[inset_0_0_0_7px_var(--duvet-ink2)]",
} as const satisfies Record<keyof typeof PRESENCE_DOTS_ALONE, string>;

/** A Space icon's corner radius for its size: a rounded square, never a circle. */
export function spaceIconRadius(size: number): number {
	return Math.round(size * 0.27);
}

/** The size of the letter on a Space icon without a picture. */
export function monogramSize(size: number): number {
	return Math.round(size * 0.46);
}

/**
 * The letter on a Space icon without a picture: its name's first character, in upper case.
 *
 * Upper case as the system's locale writes it, not the app's language (#464): a Space's name is its owner's own words,
 * in no language the app can know, and none of the app's languages has casing rules of its own, while the system's
 * may (Turkish writes İ for i). Graphemes don't depend on a locale.
 */
export function monogram(name: string): string {
	const [first] = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(name.trim())];
	return (first?.segment ?? "").toLocaleUpperCase();
}

/** Where a segmented control's thumb sits: the picked option's place, the first's when none is picked. */
export function segmentIndex<T>(values: readonly T[], picked: T | undefined): number {
	return picked === undefined ? 0 : Math.max(0, values.indexOf(picked));
}

/**
 * How far a segmented control's clipped label scrolls, and how long each way takes (#562): `words` is the width of
 * its words on one line, `box` the width its option leaves them. Words that fit, give or take half a pixel for widths
 * rounded differently, don't scroll. Those that don't travel at 30 px a second for the middle 60% of the run, resting
 * at either end for the rest, and never take under 2.5 seconds a way.
 */
export function marqueeRun(words: number, box: number): { shift: number; seconds: number } {
	const over = words - box;
	if (over <= 0.5) return { shift: 0, seconds: 0 };
	const shift = Math.ceil(over);
	return { shift, seconds: Math.max(2.5, Math.round((shift / 30 / 0.6) * 10) / 10) };
}

/**
 * Whether words keep all of their width in the box a line gives them, as the sidebar filter's picked option needs to
 * show them (#791): `words` is their width on one line, `box` the box's. A line that cuts them cuts a layout unit at
 * least: a 64th of a device pixel in Chromium, so a 128th of a pixel on a screen at 200% (less zoomed in), and a 60th
 * of a pixel in Firefox. Under a thousandth is the browser rounding the sizes it reports.
 */
export function wordsFit(words: number, box: number): boolean {
	return words - box < 0.001;
}

/**
 * A segmented control's option's tooltip (#562): its title, if any, and, while its label is clipped, the label whole
 * above it.
 */
export function segmentTitle(option: { label: string; title?: string }, clipped: boolean): string | undefined {
	if (!clipped) return option.title;
	return option.title ? `${option.label}\n${option.title}` : option.label;
}
