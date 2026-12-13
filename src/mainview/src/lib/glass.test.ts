import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

// #808: nothing the app draws is glass. What floats over the page is the card, opaque (FLOATING_CARD in
// ui/recipes.ts), and nothing blurs or saturates what's behind it: the components and app.css name no backdrop filter,
// no glass recipe and no glass token. The media fills over a video or a photo keep their fill, without a blur. The
// sidebar's glass on macOS is the window's own (lib/vibrancy.ts, src/bun/liquid-glass.ts), not a backdrop filter.
const src = join(import.meta.dir, "..");
const files = (dir: string): string[] =>
	readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return files(path);
		return /\.(svelte|ts|css)$/.test(entry.name) && !/\.(test|d)\.ts$/.test(entry.name) ? [path] : [];
	});
// Comments may name what was drawn before: only code draws. A Windows checkout has CRLF.
const sources = files(src)
	.map((path) => ({
		file: relative(src, path).split(sep).join("/"),
		text: readFileSync(path, "utf8").replace(/\r\n/g, "\n"),
	}))
	.filter(({ file }) => !file.startsWith("lib/stickers/"))
	.map(({ file, text }) => ({
		file,
		code: file.endsWith(".css")
			? text.replace(/\/\*[\s\S]*?\*\//g, "")
			: text.replace(/<!--[\s\S]*?-->/g, "").replace(/^\s*(?:\/\/|\/\*|\*).*$/gm, ""),
	}));

// A Tailwind backdrop filter (backdrop-blur-[32px], md:backdrop-saturate-150…), a backdrop-filter declaration (app.css,
// a style attribute, an arbitrary property), a glass recipe, or a glass token or its class.
const GLASS =
	/\bbackdrop-(?:blur|brightness|contrast|grayscale|hue-rotate|invert|opacity|saturate|sepia|filter)\b|\bbackdrop-filter\s*:|\bGLASS(?:_STRONG)?\b|duvet-glass/g;

const glassIn = (code: string) => [...code.matchAll(GLASS)].map((found) => found[0]);

test("no component and nothing in app.css is glass: no backdrop filter, glass recipe or glass token", () => {
	expect(sources.flatMap(({ file, code }) => glassIn(code).map((found) => `${file}: ${found}`))).toEqual([]);
});

test("what it reads as glass", () => {
	for (const glass of [
		"backdrop-blur-[32px]",
		"backdrop-blur-sm",
		"backdrop-saturate-[1.8]",
		"md:backdrop-blur-md",
		"backdrop-filter-(--duvet-sb-filter)",
		"[backdrop-filter:blur(2px)]",
		"-webkit-backdrop-filter: blur(4px);",
		"backdrop-filter: none;",
		"bg-duvet-glass",
		"bg-duvet-glass-strong",
		"border-duvet-glass-edge",
		"--duvet-glass: rgba(17, 17, 22, 0.8);",
		"--color-duvet-glass-edge: var(--duvet-glass-edge);",
		"import { GLASS } from",
		'class="{GLASS_STRONG} animate-sheet-in"',
	])
		expect(glassIn(glass), glass).not.toEqual([]);
	for (const other of [
		"::backdrop,",
		"handleBackdropClick",
		"backdrop:bg-duvet-scrim",
		"blur-xl",
		"--duvet-sb-filter-vibrant: blur(48px) saturate(1.4);",
		"showsGlass(shell, appChrome.shellUp)",
		"glass: true",
		"src/bun/liquid-glass.ts",
		"FLOATING_CARD",
		"bg-duvet-card border-duvet-line border shadow-duvet-float",
	])
		expect(glassIn(other), other).toEqual([]);
});
