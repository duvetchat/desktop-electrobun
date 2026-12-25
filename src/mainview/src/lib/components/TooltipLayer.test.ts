import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { tags } from "./server-render";

const { default: TooltipLayer } = await import("./TooltipLayer.svelte");

const src = join(import.meta.dir, "..", "..");
const components = (dir: string): string[] =>
	readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return components(path);
		return entry.name.endsWith(".svelte") ? [path] : [];
	});
const sources = components(src).map((path) => ({
	file: relative(src, path).split(sep).join("/"),
	source: readFileSync(path, "utf8"),
}));
const layer = sources.find(({ file }) => file === "lib/components/TooltipLayer.svelte")!.source;

// #843: the styled tooltips each had their own delay and closed on their own, and every `title` had the browser's, dark
// or light as the system is. One layer draws them all, so a second one would show two at once.
test("the page has one tooltip layer, in the root layout, for its every route", () => {
	expect(sources.filter(({ source }) => source.includes("<TooltipLayer")).map(({ file }) => file)).toEqual([
		"routes/+layout.svelte",
	]);
});

test("nothing else draws a tooltip of its own, but the online friends' clouds", () => {
	const own = sources.filter(({ source }) => /import \{[^}]*\bTooltip\b[^}]*\} from "bits-ui"/.test(source));
	expect(own.map(({ file }) => file).sort()).toEqual([
		// A friend's name, status and activity over their face, in a card.
		"lib/components/OnlineFriendFaces.svelte",
		"lib/components/TooltipLayer.svelte",
	]);
});

test("it draws nothing until there's something to say", async () => {
	expect(await tags(TooltipLayer, {})).toEqual([]);
});

// bits-ui's own layers take the first press outside them, and an Escape: a popover under a tooltip stayed open.
test("it takes no press, no Escape and no pointer of what's under it", () => {
	expect(layer).toContain('interactOutsideBehavior="defer-otherwise-ignore"');
	expect(layer).toContain('escapeKeydownBehavior="defer-otherwise-ignore"');
	expect(layer).toContain("disableHoverableContent");
	expect(layer).toContain("pointer-events-none");
	expect(layer).toContain("inert={!open}");
});

test("a long text wraps inside it, its line breaks kept", () => {
	for (const name of ["max-w-80", "min-w-0", "break-words", "whitespace-pre-line"]) expect(layer).toContain(name);
});
