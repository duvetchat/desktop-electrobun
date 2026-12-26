import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import { followTips, TIP_NEIGHBOUR, TIP_REST, type Tip, type WatchControl } from "./tips";

// The page as followTips reads it: controls with their attributes, one inside another, and the events the browser sends.
class Control {
	attributes = new Map<string, string>();
	parent: Control | null = null;
	constructor(
		readonly tag: string,
		attributes: Record<string, string>,
		public textContent = "",
	) {
		for (const [name, value] of Object.entries(attributes)) this.attributes.set(name, value);
	}
	in(parent: Control) {
		this.parent = parent;
		return this;
	}
	getAttribute = (name: string) => this.attributes.get(name) ?? null;
	hasAttribute = (name: string) => this.attributes.has(name);
	setAttribute(name: string, value: string) {
		this.attributes.set(name, value);
		if (name === "title" || name.startsWith("data-tip")) watched.get(this)?.changed();
	}
	removeAttribute(name: string) {
		const had = this.attributes.delete(name);
		if (had && name === "title") watched.get(this)?.changed();
	}
	contains = (other: Control | null): boolean => other !== null && (other === this || this.contains(other.parent));
	querySelector = () => null;
	// The two selectors tips.ts asks for, in order of what they take: a tip or a title, or a title alone.
	closest(selector: string): Control | null {
		const matches =
			(selector.includes("[data-tip]") && this.hasAttribute("data-tip")) ||
			(this.hasAttribute("title") && this.tag !== "iframe");
		return matches ? this : (this.parent?.closest(selector) ?? null);
	}
}

const watched = new Map<unknown, { changed: () => void; gone: () => void }>();
const watch: WatchControl = (control, changed, gone) => {
	watched.set(control, { changed, gone });
	return () => watched.delete(control);
};

let page: EventTarget;
let shown: Tip | null;
let drawn: (string | null)[];
let stop: () => void;
let pointer = 0;

const send = (type: string, target: unknown, init: Record<string, unknown> = {}) => {
	const event = new Event(type);
	for (const [name, value] of Object.entries({ target, ...init })) Object.defineProperty(event, name, { value });
	page.dispatchEvent(event);
};
/** The pointer moves onto a control, or on it. */
const move = (target: unknown, init: Record<string, unknown> = {}) => {
	pointer++;
	const at = { pointerType: "mouse", screenX: pointer, screenY: 0, buttons: 0, ...init };
	send("pointerover", target, at);
	send("pointermove", target, at);
};
/** What's under the pointer changes and the pointer doesn't move. */
const slideUnder = (target: unknown) =>
	send("pointerover", target, { pointerType: "mouse", screenX: pointer, screenY: 0, buttons: 0 });
const press = (target: unknown) => {
	send("pointerdown", target);
	send("pointerup", target);
};
const key = (name: string, moves?: { from?: unknown; to: unknown }) => {
	send("keydown", moves?.from ?? null, { key: name, ctrlKey: false, metaKey: false });
	if (moves?.from) send("focusout", moves.from);
	if (moves) send("focusin", moves.to);
	send("keyup", moves?.to ?? null);
};
const rest = (ms = TIP_REST) => jest.advanceTimersByTime(ms);
const text = () => shown?.text ?? null;

const create = () => new Control("button", { "data-tip": "Create", "data-tip-keys": "Ctrl N", "aria-label": "Create" });
const pins = () => new Control("button", { title: "Pinned messages" });

beforeEach(() => {
	jest.useFakeTimers();
	page = new EventTarget();
	shown = null;
	drawn = [];
	watched.clear();
	stop = followTips(
		page,
		(tip) => {
			shown = tip;
			drawn.push(tip?.text ?? null);
		},
		watch,
	);
});
afterEach(() => {
	stop();
	jest.useRealTimers();
});

describe("the pointer", () => {
	test("rests on a control before its tooltip shows, with its shortcut and its side", () => {
		const control = create();
		move(control);
		rest(TIP_REST - 1);
		expect(shown).toBeNull();
		rest(1);
		expect(shown).toMatchObject({ text: "Create", keys: "Ctrl N", side: "bottom" });
		expect<unknown>(shown?.anchor).toBe(control);
	});

	// Each tooltip counted its own delay, so the next control's took 520 ms again.
	test("moving on to the next control shows its own at once, with none in between", () => {
		const [first, second] = [create(), pins()];
		move(first);
		rest();
		move(second);
		expect(text()).toBe("Pinned messages");
		expect(drawn).toEqual(["Create", "Pinned messages"]);
	});

	test("a gap between two controls, crossed soon enough, keeps the next one's at once", () => {
		move(create());
		rest();
		move(new Control("div", {}));
		expect(shown).toBeNull();
		rest(TIP_NEIGHBOUR - 1);
		move(pins());
		expect(text()).toBe("Pinned messages");
	});

	test("after longer than that, the next one rests as the first did", () => {
		move(create());
		rest();
		move(new Control("div", {}));
		rest(TIP_NEIGHBOUR);
		move(pins());
		expect(shown).toBeNull();
		rest();
		expect(text()).toBe("Pinned messages");
	});

	test("a control crossed before its rest is over shows none", () => {
		move(create());
		rest(TIP_REST - 1);
		move(new Control("div", {}));
		rest();
		expect(drawn).toEqual([]);
	});

	test("a finger shows none", () => {
		move(create(), { pointerType: "touch" });
		rest();
		expect(shown).toBeNull();
	});

	test("nor does the pointer with a button down, across what a drag passes over", () => {
		const control = create();
		move(control, { buttons: 1 });
		rest();
		expect(shown).toBeNull();
		move(control);
		rest();
		expect(text()).toBe("Create");
	});

	// Hiding the sidebar put New tab under the resting pointer, which showed its tooltip by itself.
	test("what comes under it by itself waits until it moves", () => {
		move(create());
		press(create());
		const under = pins();
		slideUnder(under);
		rest();
		expect(shown).toBeNull();
		move(under);
		rest();
		expect(text()).toBe("Pinned messages");
	});

	test("leaving the window ends it", () => {
		move(create());
		rest();
		send("pointerout", null, { relatedTarget: null });
		expect(shown).toBeNull();
	});
});

describe("what ends a tooltip", () => {
	const ends: Record<string, (control: Control) => void> = {
		"a press": press,
		Escape: () => key("Escape"),
		Enter: () => key("Enter"),
		"a wheel": () => send("wheel", null),
		"the window losing the focus": () => send("blur", page),
		"the list it's in scrolling": (control) => send("scroll", control.parent),
		"its control going": (control) => watched.get(control)?.gone(),
	};
	for (const [name, end] of Object.entries(ends))
		test(name, () => {
			const control = create().in(new Control("div", {}));
			move(control);
			rest();
			expect(text()).toBe("Create");
			end(control);
			expect(shown).toBeNull();
		});

	// A press left the timer running: the tooltip showed 343 ms into a press held on the control.
	test("a press before it shows keeps it from showing, until the pointer has left the control", () => {
		const control = create();
		move(control);
		rest(200);
		press(control);
		rest();
		move(control);
		rest();
		expect(shown).toBeNull();
		move(new Control("div", {}));
		move(control);
		rest();
		expect(text()).toBe("Create");
	});

	test("after a press the next control rests as the first did", () => {
		const control = create();
		move(control);
		rest();
		press(control);
		move(pins());
		expect(shown).toBeNull();
	});

	test("another list scrolling, or a control in the page losing the focus, doesn't", () => {
		const control = create().in(new Control("div", {}));
		move(control);
		rest();
		send("scroll", new Control("div", {}));
		send("blur", control);
		expect(text()).toBe("Create");
	});

	test("it stops no event, so the Escape that ends it closes the dialog under it too", () => {
		move(create());
		rest();
		const escape = new Event("keydown", { cancelable: true });
		Object.defineProperty(escape, "key", { value: "Escape" });
		expect(page.dispatchEvent(escape)).toBe(true);
	});
});

describe("the keyboard", () => {
	test("a control it moves to shows its tooltip at once, and the one it leaves none", () => {
		const [first, second] = [create(), pins()];
		key("Tab", { to: first });
		expect(text()).toBe("Create");
		key("ArrowRight", { from: first, to: second });
		expect(text()).toBe("Pinned messages");
		key("Tab", { from: second, to: new Control("input", {}) });
		expect(shown).toBeNull();
	});

	// A menu closed with Escape, or by a pick, gives the focus back to what opened it, whose tooltip showed.
	test("focus that no key moved shows none: a menu that closed gave it back, a click or the page put it there", () => {
		const control = create();
		key("Escape", { to: control });
		expect(shown).toBeNull();
		key("Enter", { to: control });
		expect(shown).toBeNull();
		key("Tab", { to: new Control("input", {}) });
		send("focusin", control);
		expect(shown).toBeNull();
		press(control);
		send("focusin", control);
		expect(shown).toBeNull();
	});

	// Moving to a control below the fold scrolls the list to it.
	test("the scroll that brings the control into view keeps its tooltip, and the user's own ends it", () => {
		const control = create().in(new Control("div", {}));
		key("Tab", { to: control });
		send("scroll", control.parent);
		expect(text()).toBe("Create");
		send("wheel", null);
		expect(shown).toBeNull();
	});
});

describe("a title", () => {
	test("is off its control while the pointer is on it, as the browser would draw its own, and back after", () => {
		const control = pins();
		move(control);
		expect(control.getAttribute("title")).toBe("");
		rest();
		expect(text()).toBe("Pinned messages");
		move(new Control("div", {}));
		expect(control.getAttribute("title")).toBe("Pinned messages");
	});

	test("is back at a press, for what reads it, and off again as the pointer goes on", () => {
		const control = pins();
		move(control);
		press(control);
		expect(control.getAttribute("title")).toBe("Pinned messages");
		move(control);
		expect(control.getAttribute("title")).toBe("");
	});

	test("around a control with a tooltip of its own is off too, and the control's shows", () => {
		const tab = new Control("div", { title: "general · Night Shift Radio" });
		move(create().in(tab));
		rest();
		expect(text()).toBe("Create");
		expect(tab.getAttribute("title")).toBe("");
	});

	test("changed while its tooltip is up, the tooltip says the new one, which is the one put back", () => {
		const control = new Control("button", { title: "Copy" });
		move(control);
		rest();
		control.setAttribute("title", "Copied");
		expect(text()).toBe("Copied");
		expect(control.getAttribute("title")).toBe("");
		move(new Control("div", {}));
		expect(control.getAttribute("title")).toBe("Copied");
	});

	test("taken off by the app, its tooltip goes and it isn't put back", () => {
		const control = pins();
		move(control);
		rest();
		control.removeAttribute("title");
		expect(shown).toBeNull();
		move(new Control("div", {}));
		expect(control.hasAttribute("title")).toBe(false);
	});

	test("still tells a screen reader what it did: a name to what has no other, else a description", () => {
		const [unnamed, named, same] = [
			pins(),
			new Control("button", { title: "Takes a file from this computer", "aria-label": "Upload" }),
			new Control("button", { title: "Join" }, " Join "),
		];
		const said = (control: Control) => [control.getAttribute("aria-label"), control.getAttribute("aria-description")];
		move(unnamed);
		expect(said(unnamed)).toEqual(["Pinned messages", null]);
		move(named);
		expect(said(unnamed)).toEqual([null, null]);
		expect(said(named)).toEqual(["Upload", "Takes a file from this computer"]);
		move(same);
		expect(said(named)).toEqual(["Upload", null]);
		expect(said(same)).toEqual([null, null]);
		// A shortcut is what a control's own tooltip adds to its name.
		const control = create();
		move(control);
		expect(said(control)).toEqual(["Create", "Ctrl N"]);
	});

	test("of a frame is its name alone: it has no tooltip, and stays", () => {
		const frame = new Control("iframe", { title: "A player" });
		move(frame);
		rest();
		expect(shown).toBeNull();
		expect(frame.getAttribute("title")).toBe("A player");
	});
});

test("a control whose menu or popover is open shows none over it", () => {
	const control = create();
	control.setAttribute("aria-haspopup", "dialog");
	control.setAttribute("aria-expanded", "true");
	move(control);
	rest();
	expect(shown).toBeNull();
	// One that only folds a list has nothing to cover.
	control.removeAttribute("aria-haspopup");
	move(new Control("div", {}));
	move(control);
	rest();
	expect(text()).toBe("Create");
});

test("once stopped it shows nothing, and every title is back", () => {
	const control = pins();
	move(control);
	rest();
	stop();
	expect(shown).toBeNull();
	expect(control.getAttribute("title")).toBe("Pinned messages");
	move(create());
	rest();
	expect(shown).toBeNull();
});
