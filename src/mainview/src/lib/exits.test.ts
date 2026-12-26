import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { parse } from "svelte/compiler";
import { HELD_MS } from "./motion";

// What arrives also leaves (#822): every surface that animates as it opens animates as it closes, the mirror of its
// arrival in less time, and reduced motion stills both, as motion.test.ts holds every animation and every Svelte
// transition to it. A bits-ui panel names its exit for its closed state, for which bits-ui keeps it; what Svelte
// draws leaves through an out: transition.
const src = join(import.meta.dir, "..");
const css = readFileSync(join(src, "app.css"), "utf8");
const motion = /\n@theme \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
// :root's rule for reduced motion, the motion-reduce: variant (#821), as motion.test.ts reads it.
const reducedRoot =
	[...css.matchAll(/\n([^{}\n][^{}]*)\{\n\t@variant motion-reduce \{([\s\S]*?)\n\t\}\n\}/g)].find((m) =>
		m[1]!.trim().endsWith(":root"),
	)?.[2] ?? "";
const animation = (name: string, block = motion) =>
	new RegExp(`^\\s*--animate-${name}:\\s*([^;]+);`, "m").exec(block)?.[1] ?? "";
const seconds = (value: string) => Number(/([\d.]+)s\b/.exec(value)?.[1] ?? NaN);
// The declarations of a step (from, to) of the keyframes an animation runs, all of them together.
const step = (value: string, at: "from" | "to") =>
	value
		.split(/,(?![^(]*\))/)
		.map((part) => part.trim().split(/\s+/)[0]!)
		.flatMap((name) => {
			const body = new RegExp(`@keyframes ${name} \\{([\\s\\S]*?)\\n\\t\\}`).exec(css)?.[1] ?? "";
			const block = new RegExp(`\\b${at} \\{([^}]*)\\}`).exec(body)?.[1] ?? "";
			return block
				.split(";")
				.map((declaration) => declaration.trim())
				.filter(Boolean);
		})
		.sort();

// Each arrival and the exit its panels name for their closed state; null where only what Svelte draws has it, which
// leaves through an out: transition.
const EXITS: Record<string, string | null> = {
	pop: "pop-out",
	"float-in": "float-out",
	"sheet-in": "sheet-out",
	"scrim-in": "scrim-out",
	"tip-in": "tip-out",
	"toast-in": null,
	"notice-in": null,
	"fade-in": null,
	"win-in": null,
};
// Arrivals that open nothing: a page taking another's place, a message coming into its list, a mention lit.
const NOT_OPENINGS = ["fade-up", "message-in", "prism-arrive", "flash"];
// The hover bar follows the pointer from row to row: a copy fading behind it would trail it down the list.
const KEPT: { file: string; arrival: string }[] = [{ file: "lib/components/MessageList.svelte", arrival: "tip-in" }];

describe("the exits", () => {
	const pairs = Object.entries(EXITS).filter((pair): pair is [string, string] => pair[1] !== null);

	test("mirror their arrivals: they end where the arrival starts", () => {
		for (const [arrival, exit] of pairs) {
			expect(animation(exit), exit).not.toBe("");
			expect(step(animation(exit), "to"), exit).toEqual(step(animation(arrival), "from"));
			expect(step(animation(exit), "to").length, exit).toBeGreaterThan(0);
		}
	});

	test("take less time than their arrivals, accelerate away and keep their last frame until the panel goes", () => {
		for (const [arrival, exit] of pairs) {
			expect(seconds(animation(exit)), exit).toBeLessThan(seconds(animation(arrival)));
			expect(animation(exit), exit).toContain("ease-in");
			expect(animation(exit), exit).toContain("forwards");
		}
	});

	test("are off for those who asked for less motion, as the arrivals are", () => {
		const reduced = reducedRoot;
		expect(reduced).not.toBe("");
		for (const [arrival, exit] of pairs) {
			expect(animation(arrival, reduced), arrival).toBe("none");
			expect(animation(exit, reduced), exit).toBe("none");
		}
	});

	test("are over before what a closing panel holds is let go (lib/motion.ts)", () => {
		for (const [, exit] of pairs) expect(seconds(animation(exit)) * 1000, exit).toBeLessThan(HELD_MS);
	});
});

// The recipes' constants, as the components interpolate them ({MENU_PANEL}).
const recipesSource = readFileSync(join(src, "lib/components/ui/recipes.ts"), "utf8");
const recipes = new Map<string, string>();
for (const [, name, quoted] of recipesSource.matchAll(/^export const ([A-Z_]+) = ("[^"\n]*"|`[^`\n]*`);/gm))
	recipes.set(
		name!,
		quoted!.slice(1, -1).replace(/\$\{([A-Z_]+)\}/g, (all, inner: string) => recipes.get(inner) ?? all),
	);
const expand = (text: string) => text.replace(/\{([A-Z_]+)\}/g, (all, name: string) => recipes.get(name) ?? all);

type Attribute = { type: string; name: string; start: number; end: number; outro?: boolean };
type Element = { name: string; attributes: Attribute[]; fragment?: { nodes: unknown[] } };
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isElement = (value: Record<string, unknown>): value is Element & Record<string, unknown> =>
	Array.isArray(value.attributes) && typeof value.name === "string";

// Every element and component of a template (svelte/compiler's tree), with those around it.
function* elements(node: unknown, around: Element[] = []): Generator<[Element, Element[]]> {
	if (Array.isArray(node)) {
		for (const child of node) yield* elements(child, around);
		return;
	}
	if (!isRecord(node)) return;
	if (isElement(node)) {
		yield [node, around];
		yield* elements(node.fragment, [...around, node]);
		return;
	}
	for (const [key, value] of Object.entries(node))
		if (key !== "expression" && key !== "metadata") yield* elements(value, around);
}

const files = (dir: string): string[] =>
	readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return files(path);
		return entry.name.endsWith(".svelte") ? [path] : [];
	});
const surfaces = files(src).flatMap((path) => {
	const file = relative(src, path).split(sep).join("/");
	if (file.startsWith("lib/stickers/")) return [];
	const source = readFileSync(path, "utf8");
	const ast = parse(source, { modern: true });
	return [...elements(ast.fragment)].flatMap(([element, around]) => {
		const attribute = element.attributes.find((a) => a.type === "Attribute" && a.name === "class");
		if (!attribute) return [];
		const classes = expand(source.slice(attribute.start, attribute.end));
		const arrivals = [...classes.matchAll(/(?<![\w:\]-])animate-([a-z][a-z-]*)/g)].map((m) => m[1]!);
		return arrivals.map((arrival) => ({ file, element, around, classes, arrival }));
	});
});

describe("every surface that opens with an animation", () => {
	test("is found where the app draws them", () => {
		const found = new Set(surfaces.map(({ file }) => file));
		for (const file of [
			"lib/components/ui/Dialog.svelte",
			"lib/components/ui/Menu.svelte",
			"lib/components/TooltipLayer.svelte",
			"lib/components/Toast.svelte",
			"lib/components/CallCard.svelte",
		])
			expect(found.has(file), file).toBe(true);
	});

	test("closes with one too: its exit for its closed state, or an out: transition", () => {
		const loops = (name: string) => /\binfinite\b/.test(animation(name)) || ["none", "spin", "pulse"].includes(name);
		const without = surfaces
			.filter(({ arrival }) => !loops(arrival) && !arrival.endsWith("-out") && !NOT_OPENINGS.includes(arrival))
			.filter(({ file, arrival }) => !KEPT.some((kept) => kept.file === file && kept.arrival === arrival))
			.filter(({ element, classes, arrival }) => {
				if (!(arrival in EXITS)) return true;
				const exit = EXITS[arrival];
				if (exit && classes.includes(`data-[state=closed]:animate-${exit}`)) return false;
				return !element.attributes.some((a) => a.type === "TransitionDirective" && a.outro);
			})
			.map(({ file, element, arrival }) => `${file} <${element.name}> animate-${arrival}`);
		expect(without).toEqual([]);
	});

	// bits-ui keeps a closing panel until its exit has ended; meanwhile it must not stand in the page's way. A panel
	// that locks the page (a menu, a dialog) lifts its lock as it starts to close: a menu stays mounted (forceMount)
	// while it leaves, a dialog is drawn as its child. And a leaving panel takes no presses: it, or what holds it, is
	// inert while it leaves.
	test("leaves the page free as it starts to close", () => {
		const exits = surfaces.filter(({ classes }) => /data-\[state=closed\]:animate-/.test(classes));
		expect(exits.length).toBeGreaterThan(0);
		const wrong = exits.flatMap(({ file, element, around }) => {
			const where = `${file} <${element.name}>`;
			const has = (name: string) => element.attributes.some((a) => a.name === name);
			const child = element.fragment?.nodes.some(
				(node) =>
					isRecord(node) &&
					node.type === "SnippetBlock" &&
					isRecord(node.expression) &&
					node.expression.name === "child",
			);
			return [
				...(/^(DropdownMenu|ContextMenu)\.Content$/.test(element.name) && !has("forceMount")
					? [`${where} isn't kept mounted (forceMount)`]
					: []),
				...(/^(Alert)?Dialog\.Content$/.test(element.name) && !child ? [`${where} isn't drawn as its child`] : []),
				...(![element, ...around].some((e) => e.attributes.some((a) => a.type === "Attribute" && a.name === "inert"))
					? [`${where} takes presses while it leaves`]
					: []),
			];
		});
		expect(wrong).toEqual([]);
	});
});
