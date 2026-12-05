import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

// #800: a line drawn round an element, or along one of its sides, is a border: it takes its room in the layout, inside
// the element's box. A box-shadow, and a Tailwind ring (a box-shadow too), draws over what's next to the element, where
// the layout can't see it. So the components and app.css draw no line that way: no ring of 1 px or less, and no shadow
// layer without blur that is a ring of 1 px or less, or an offset of 1 px or less. The elevation shadows have blur, and
// the focus halos and the voice, speaking, status-dot and avatar rings are 2 px and more. The few 1 px rings left are
// below, each with why.
const src = join(import.meta.dir, "..");
const files = (dir: string): string[] =>
	readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return files(path);
		return /\.(svelte|ts|css)$/.test(entry.name) && !/\.(test|d)\.ts$/.test(entry.name) ? [path] : [];
	});
// Comments may name what was drawn before: only code draws. A Windows checkout has CRLF.
const blank = (comment: string) => comment.replace(/[^\n]/g, " ");
const sources = files(src)
	.map((path) => ({
		file: relative(src, path).split(sep).join("/"),
		text: readFileSync(path, "utf8").replace(/\r\n/g, "\n"),
	}))
	.filter(({ file }) => !file.startsWith("lib/stickers/"))
	.map(({ file, text }) => ({
		file,
		code: file.endsWith(".css")
			? text.replace(/\/\*[\s\S]*?\*\//g, blank)
			: text.replace(/<!--[\s\S]*?-->/g, blank).replace(/^\s*(?:\/\/|\/\*|\*).*$/gm, blank),
	}));

const px = (word: string) => /^(-?\d*\.?\d+)(?:px)?$/.exec(word)?.[1];

/** The layers of a box-shadow that draw a line: no blur, and a spread of 1 px or less with no offset (a ring), or an
 *  offset of 1 px or less with no spread (one side). */
function lineLayers(shadow: string): string[] {
	const layers: string[] = [];
	let depth = 0;
	let start = 0;
	for (let i = 0; i < shadow.length; i++) {
		if (shadow[i] === "(") depth++;
		else if (shadow[i] === ")") depth--;
		else if (shadow[i] === "," && depth === 0) {
			layers.push(shadow.slice(start, i));
			start = i + 1;
		}
	}
	layers.push(shadow.slice(start));
	return layers.filter((layer) => {
		const lengths: number[] = [];
		for (const word of layer
			.trim()
			.split(/\s+/)
			.filter((each) => each !== "inset")) {
			const length = px(word);
			if (length === undefined) break;
			lengths.push(Number(length));
		}
		if (lengths.length < 2) return false;
		const [x, y, blur, spread] = [lengths[0]!, lengths[1]!, lengths[2] ?? 0, lengths[3] ?? 0];
		if (blur !== 0) return false;
		if (x === 0 && y === 0) return spread > 0 && spread <= 1;
		return spread === 0 && Math.abs(x) <= 1 && Math.abs(y) <= 1;
	});
}

const RING = /^(?:\S*:)?!?(?:inset-)?ring(?:-(px|\d*\.?\d+|\[(\d*\.?\d+)px\]))?!?$/;
const SHADOW = /^(?:\S*:)?!?(?:inset-)?shadow-\[(.+)\]!?$/;

/** Whether a class draws a line: a ring of 1 px or less, or an arbitrary shadow with a line. A bare ring is 1 px, but
 *  "ring" is a word too: it's read as a class under a variant, or in a string with another ring class (`ringed`). */
function drawsLine(name: string, ringed = true): boolean {
	const ring = RING.exec(name);
	if (ring) {
		if (ring[1] === undefined && !ringed && !name.includes(":")) return false;
		const width = ring[1] === undefined || ring[1] === "px" ? 1 : Number(ring[2] ?? ring[1]);
		return width > 0 && width <= 1;
	}
	if (/^(?:\S*:)?!?(?:inset-)?shadow-2xs!?$/.test(name)) return true;
	const shadow = SHADOW.exec(name)?.[1];
	return shadow !== undefined && lineLayers(shadow.replace(/_/g, " ")).length > 0;
}

/** What draws a line in a file, as `file what`: its classes, which live in strings (a Svelte attribute's value may
 *  run over several lines; a word in braces there is code) and class: directives, and its box-shadow declarations,
 *  app.css's own and a style attribute's. */
function linesIn({ file, code }: { file: string; code: string }): string[] {
	const found: string[] = [];
	const declarations = (css: string) => {
		for (const [, value] of css.matchAll(/(?:box-shadow|--[\w-]*shadow[\w-]*)\s*:\s*([^;{}"]+)/g))
			if (lineLayers(value!).length > 0) found.push(`${file} ${value!.trim().replace(/\s+/g, " ")}`);
	};
	if (file.endsWith(".css")) {
		declarations(code);
		return found;
	}
	for (const [string] of code.matchAll(/(?<=\b(?:class|style)=)"[^"]*"|"[^"\n]*"|'[^'\n]*'|`[^`]*`/g)) {
		const names = string.split(/[\s"'`]+/);
		const ringed = names.some((name) => /^(?:\S*:)?!?(?:inset-)?ring-(?:[a-z]|\[(?![\d.]+px\]))/.test(name));
		for (const name of names) if (drawsLine(name, ringed)) found.push(`${file} ${name}`);
		declarations(string);
	}
	for (const [, name] of code.matchAll(/\bclass:([^\s=>]+)/g)) if (drawsLine(name!)) found.push(`${file} ${name}`);
	return found;
}

// The 1 px rings that stay, by file and class, each with why.
const kept: Record<string, string> = {
	"lib/components/PaneView.svelte ring-1":
		"A split's focused pane: its line, inside its edge, is a focus mark, as a focus halo is. As a border it would " +
		"move the whole pane's content 1 px in each time the focus moves to it.",
	"routes/(auth)/sign-up/+page.svelte data-[state=checked]:focus-visible:shadow-[0_0_0_1px_var(--duvet-card),0_0_0_3px_var(--duvet-accent)]":
		"A checked box's focus halo: its first layer is the gap, in the card's colour, between the box and the halo.",
};

test("a line round an element, or along a side, is its border, not a shadow or a ring", () => {
	const found = [...new Set(sources.flatMap(linesIn))];
	expect(found.filter((each) => !(each in kept))).toEqual([]);
	// And nothing kept is gone.
	expect(Object.keys(kept).filter((each) => !found.includes(each))).toEqual([]);
});

test("what it reads as a line", () => {
	for (const line of [
		"ring",
		"ring-1",
		"ring-px",
		"ring-[0.5px]",
		"inset-ring",
		"inset-ring-1",
		"focus-visible:ring-1",
		"shadow-[0_0_0_1px_var(--duvet-line)]",
		"shadow-[inset_0_0_0_1px_var(--duvet-glass-edge)]",
		"shadow-[0_-1px_0_var(--duvet-sb-edge)]",
		"shadow-[var(--duvet-shadow-well),0_0_0_1px_var(--duvet-accent),0_0_0_4px_var(--duvet-accent-tint)]",
		"shadow-[0_0_0_0.5px_rgba(0,0,0,0.12),0_1px_3px_rgba(0,0,0,0.28)]",
		"shadow-2xs",
	])
		expect(drawsLine(line), line).toBe(true);
	for (const other of [
		"ring-0",
		"ring-2",
		"ring-[1.5px]",
		"ring-[3px]",
		"ring-inset",
		"ring-duvet-line",
		"ring-offset-1",
		"shadow-duvet-float",
		"shadow-[0_0_0_3px_var(--duvet-accent-tint)]",
		"shadow-[0_-2px_0_0_var(--duvet-accent)]",
		"shadow-[0_1px_3px_rgba(0,0,0,0.22)]",
		"hover:shadow-[inset_0_0_0_100px_var(--duvet-hover)]",
		"shadow-[0_0_0_2px_var(--duvet-alive),0_0_32px_-6px_color-mix(in_srgb,var(--duvet-alive)_60%,transparent)]",
	])
		expect(drawsLine(other), other).toBe(false);
	expect(lineLayers("inset 0 1px 3px rgba(0, 0, 0, 0.4)")).toEqual([]);
	expect(lineLayers("0 0 0 {ringWidth}px {ring}, inset 0 0 0 2px var(--duvet-ink2)")).toEqual([]);
	expect(linesIn({ file: "x.svelte", code: '<div style="box-shadow: 0 1px 0 red"></div>' })).toEqual([
		"x.svelte 0 1px 0 red",
	]);
	expect(
		linesIn({ file: "x.svelte", code: '<i class="a {ring} b" class:ring-1={on} style="--r: {ring};"></i>' }),
	).toEqual(["x.svelte ring-1"]);
	expect(linesIn({ file: "x.ts", code: 'const a = "ring ring-duvet-line", b = "calls don\'t ring";' })).toEqual([
		"x.ts ring",
	]);
	expect(linesIn({ file: "x.css", code: ".a { box-shadow: inset 0 0 0 1px var(--duvet-line); }" })).toEqual([
		"x.css inset 0 0 0 1px var(--duvet-line)",
	]);
});
