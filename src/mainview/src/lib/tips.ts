// Every tooltip of the page is one (#843, DESIGN-MAP.md S-43): it serves each element with a `data-tip`
// (ui/Tooltip.svelte gives its control one) and each with a `title`, whose own tooltip is the browser's: another look,
// always in the system's theme, and another delay than the styled one beside it. This file says what it shows, on which
// control and when; components/TooltipLayer.svelte, which the root layout mounts once, draws it.
//
// It shows after a rest on a control, at once on the next one, and at once on a control the keyboard moves to. A press
// or a key ends it, as do a scroll, the window losing the focus and its control going, and the pointer has to leave the
// control, or move, before it shows again. Focus that no key moved shows nothing: a menu or a dialog that closes hands
// the focus back to what opened it.

/** How long the pointer rests on a control before its tooltip shows, in ms (DESIGN-MAP.md S-43). */
export const TIP_REST = 520;
/** How long after leaving a control with its tooltip up the next one still shows its own at once. */
export const TIP_NEIGHBOUR = 300;

export type TipSide = "top" | "bottom" | "left" | "right";

/** What the tooltip says, and of which control. */
export interface Tip {
	anchor: Element;
	text: string;
	/** The control's shortcut, already written for this system ("⌘K" or "Ctrl K"). */
	keys: string | null;
	/** Where it sits when there's room. */
	side: TipSide;
}

const TITLED = "[title]:not(iframe)";
const TIPPED = `[data-tip], ${TITLED}`;
const SIDES: readonly string[] = ["top", "left", "right"] satisfies TipSide[];
const isSide = (side: string | null): side is TipSide => side !== null && SIDES.includes(side);

/** The keys that move the focus: what they land on shows its tooltip. */
const MOVES = new Set(["Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"]);
const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock"]);

// A control the pointer or the keys are on, while they are: its title is taken off it, as the browser would draw its own
// tooltip, and put back after.
interface Held {
	/** Its title, or null for one with a `data-tip` alone. */
	title: string | null;
	/** What was put on it so a screen reader still reads what the title told it, and nothing it says already. */
	said: { attribute: "aria-label" | "aria-description"; value: string } | null;
	stop: () => void;
}

/** Watches a held control: `changed` when what it says does, `gone` when it's no longer on the page. */
export type WatchControl = (control: Element, changed: () => void, gone: () => void) => () => void;

const watchControl: WatchControl = (control, changed, gone) => {
	const texts = new MutationObserver(changed);
	texts.observe(control, { attributes: true, attributeFilter: ["title", "data-tip", "data-tip-keys"] });
	// Taken off the page, or hidden, a control has no box.
	const box = new ResizeObserver(() => {
		if (control.getClientRects().length === 0) gone();
	});
	box.observe(control);
	return () => {
		texts.disconnect();
		box.disconnect();
	};
};

const isElement = (target: EventTarget | null): target is Element => target !== null && "closest" in target;
const isNode = (target: EventTarget | null): target is Node => target !== null && "contains" in target;

/** What a control is called without its title: "" when nothing else names it, null when something in it may. */
function nameWithoutTitle(control: Element): string | null {
	const label = control.getAttribute("aria-label")?.trim() || control.getAttribute("alt")?.trim();
	if (label) return label;
	if (control.hasAttribute("aria-labelledby")) return null;
	if ("labels" in control && control.labels instanceof NodeList && control.labels.length > 0) return null;
	const text = control.textContent?.trim();
	if (text) return text;
	return control.querySelector("[aria-label], [alt]:not([alt=''])") ? null : "";
}

/**
 * Follows what the pointer and the keyboard are on across the page, and calls `show` with the tooltip to draw, or null
 * for none. Listens in the capture phase, before anything on the page can stop an event, and stops none: the Escape
 * that ends a tooltip closes the dialog under it too. Returns what stops it.
 */
export function followTips(
	page: Pick<EventTarget, "addEventListener" | "removeEventListener">,
	show: (tip: Tip | null) => void,
	watch: WatchControl = watchControl,
): () => void {
	const held = new Map<Element, Held>();
	const wanted: Record<"pointer" | "keys", Element[]> = { pointer: [], keys: [] };
	// The control under the pointer, and whether a press or a key ended its tooltip: then it's done until the pointer
	// has left it.
	let pointed: Element | null = null;
	let done = false;
	// Where the pointer is on the screen. What comes under it by itself (a list that scrolled, what a button hid) isn't
	// pointed at until it moves.
	let place = "";
	let at: { anchor: Element; by: "pointer" | "keys" } | null = null;
	let open = false;
	// When a tooltip last closed because the pointer or the keys moved off its control.
	let left = -Infinity;
	let timer: ReturnType<typeof setTimeout> | undefined;
	// Whether the key that is down moves the focus.
	let moving = false;

	const textOf = (control: Element) => control.getAttribute("data-tip") ?? held.get(control)?.title ?? null;

	function say(control: Element, kept: Held) {
		if (kept.said && control.getAttribute(kept.said.attribute) === kept.said.value)
			control.removeAttribute(kept.said.attribute);
		kept.said = null;
		const text = textOf(control);
		if (!text) return;
		const name = nameWithoutTitle(control);
		const attribute = name === "" ? "aria-label" : "aria-description";
		const value =
			name === ""
				? text
				: [name === text ? null : text, control.getAttribute("data-tip-keys")].filter(Boolean).join(" ");
		if (!value || control.hasAttribute(attribute) || control.hasAttribute("aria-describedby")) return;
		control.setAttribute(attribute, value);
		kept.said = { attribute, value };
	}

	function take(control: Element) {
		const kept: Held = { title: control.getAttribute("title"), said: null, stop: () => {} };
		held.set(control, kept);
		// Empty rather than gone: without one, the browser shows the title of what it's in.
		if (kept.title) control.setAttribute("title", "");
		say(control, kept);
		kept.stop = watch(
			control,
			() => {
				const title = control.getAttribute("title");
				// Empty, it's as it was left here; anything else is what the app has just made of it.
				if (title !== "") kept.title = title;
				if (title) control.setAttribute("title", "");
				say(control, kept);
				if (open && at?.anchor === control) draw();
			},
			() => {
				if (at?.anchor === control) close();
			},
		);
	}

	function letGo(control: Element, { title, said, stop }: Held) {
		stop();
		held.delete(control);
		if (title && control.getAttribute("title") === "") control.setAttribute("title", title);
		if (said && control.getAttribute(said.attribute) === said.value) control.removeAttribute(said.attribute);
	}

	// Holds the control `target` is in, and the nearest title around it, which the browser would show.
	function hold(by: "pointer" | "keys", target: Element | null) {
		wanted[by] = [target?.closest(TIPPED), target?.closest(TITLED)].filter((control) => control != null);
		const all = new Set([...wanted.pointer, ...wanted.keys]);
		for (const [control, kept] of held) if (!all.has(control)) letGo(control, kept);
		for (const control of all) if (!held.has(control)) take(control);
	}

	function draw() {
		if (!at) return;
		const { anchor } = at;
		const text = textOf(anchor);
		const side = anchor.getAttribute("data-tip-side");
		// With what it opens open, a control's tooltip would only cover that.
		const opened = anchor.hasAttribute("aria-haspopup") && anchor.getAttribute("aria-expanded") === "true";
		open = !!text && !opened;
		show(
			open && text
				? { anchor, text, keys: anchor.getAttribute("data-tip-keys"), side: isSide(side) ? side : "bottom" }
				: null,
		);
	}

	function enter(anchor: Element, by: "pointer" | "keys") {
		const rest = by === "pointer" && !open && performance.now() - left >= TIP_NEIGHBOUR;
		clearTimeout(timer);
		at = { anchor, by };
		if (rest) timer = setTimeout(draw, TIP_REST);
		else draw();
	}

	function close(moved = false) {
		clearTimeout(timer);
		at = null;
		if (!moved) left = -Infinity;
		else if (open) left = performance.now();
		if (!open) return;
		open = false;
		show(null);
	}

	// A press, a key or another window: the tooltip goes, and each title is back for what reads it (a right-click's menu).
	function end() {
		close();
		done = true;
		hold("pointer", null);
		hold("keys", null);
	}

	const listeners: Record<string, (event: never) => void> = {
		pointerover: point,
		pointermove: point,
		pointerout: (event: PointerEvent) => {
			if (event.relatedTarget) return;
			pointed = null;
			if (at?.by === "pointer") close(true);
			hold("pointer", null);
		},
		pointerdown: () => {
			moving = false;
			end();
		},
		contextmenu: end,
		keydown: (event: KeyboardEvent) => {
			if (MODIFIERS.has(event.key)) return;
			moving = MOVES.has(event.key) && !event.ctrlKey && !event.metaKey;
			if (!moving) end();
		},
		keyup: () => (moving = false),
		focusin: (event: FocusEvent) => {
			const { target } = event;
			if (!moving || !isElement(target)) return;
			hold("keys", target);
			const anchor = target.closest(TIPPED);
			if (anchor) enter(anchor, "keys");
		},
		focusout: () => {
			if (at?.by === "keys") close(true);
			hold("keys", null);
		},
		// The keys bring what they move to into view, and its tooltip follows it there: a scroll of the user's own begins
		// with a wheel, a press or a key.
		scroll: (event: Event) => {
			if (at?.by === "pointer" && isNode(event.target) && event.target.contains(at.anchor)) close();
		},
		wheel: () => close(),
		blur: (event: Event) => {
			if (event.target !== page) return;
			moving = false;
			end();
		},
	};

	function point(event: PointerEvent) {
		if (event.pointerType === "touch") return;
		const target = isElement(event.target) ? event.target : null;
		const anchor = target?.closest(TIPPED) ?? null;
		const now = `${event.screenX},${event.screenY}`;
		const moved = now !== place && event.buttons === 0;
		place = now;
		if (anchor !== pointed) {
			pointed = anchor;
			done = false;
			if (at?.by === "pointer" && !(anchor && moved)) close(true);
		}
		hold("pointer", target);
		if (anchor && moved && !done && at?.anchor !== anchor) enter(anchor, "pointer");
	}

	const options = { capture: true, passive: true };
	const heard = Object.entries(listeners).map(([type, handleEvent]) => ({ type, listener: { handleEvent } }));
	for (const { type, listener } of heard) page.addEventListener(type, listener, options);
	return () => {
		for (const { type, listener } of heard) page.removeEventListener(type, listener, options);
		end();
	};
}
