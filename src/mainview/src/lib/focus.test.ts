import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

// The keyboard's focus shows on every control (#357). app.css draws a 2 px accent outline on whatever has the focus
// (:focus-visible); these guard what takes that outline away, and what a screen reader would pass over in silence.
const src = join(import.meta.dir, "..");
const css = readFileSync(join(src, "app.css"), "utf8");
const sourceFiles = (dir: string): string[] =>
	readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return sourceFiles(path);
		return /\.(svelte|ts)$/.test(entry.name) && !entry.name.endsWith(".test.ts") ? [path] : [];
	});
const sources = sourceFiles(src)
	.map((file) => ({ file: relative(src, file).split(sep).join("/"), source: readFileSync(file, "utf8") }))
	.filter(({ file }) => !file.startsWith("lib/stickers/"));
const lines = sources.flatMap(({ file, source }) =>
	source.split("\n").map((text, i) => ({ file, at: `${file}:${i + 1}`, text })),
);
const isCode = (text: string) => !/^\s*(\/\/|\*|\/\*|<!--)/.test(text);

describe("the focus outline", () => {
	test("is on everything that takes the focus, unless it opts out", () => {
		expect(css).toMatch(
			/\*:not\(body\):not\(\.focus-override\) \{\s*&:focus-visible \{\s*outline: 2px solid var\(--duvet-accent\);\s*outline-offset: 2px;/,
		);
	});

	// outline-none takes the app's outline off an element. On the same line it must draw its own mark: a ring or a
	// shadow on focus, or the highlight of a menu's current item. The rest are counted here, each with why it needs
	// none: a new one fails until it has a mark or a reason.
	test("is taken off only where another mark is drawn", () => {
		const mark = /(?:focus|focus-visible|focus-within|data-highlighted|data-\[state=open\]):(?:shadow|ring|outline|bg)/;
		const bare = new Map<string, number>();
		for (const { file, text } of lines)
			if (isCode(text) && /(?<![\w:-])outline-none(?![\w-])/.test(text) && !mark.test(text))
				bare.set(file, (bare.get(file) ?? 0) + 1);
		expect(Object.fromEntries(bare)).toEqual({
			// The message box, whose caret alone marks the focus (#769); the pickers' popover, a panel.
			"lib/components/ChatInput.svelte": 2,
			// A command's row, which takes the focus only to hold its keys (tabindex -1).
			"lib/components/CommandOptions.svelte": 1,
			// The panels of popovers, menus, dialogs and sheets: they take the focus as they open, to hand it to what
			// they hold, and a ring around a whole panel marks nothing.
			"lib/components/ComponentSelect.svelte": 1,
			// The custom status dialog's emoji picker, as the message box's.
			"lib/components/CustomStatusDialog.svelte": 1,
			"lib/components/MemberProfilePopover.svelte": 1,
			"lib/components/MembersButton.svelte": 1,
			"lib/components/MessageSearch.svelte": 1,
			"lib/components/PinnedMessages.svelte": 1,
			"lib/components/ui/Dialog.svelte": 1,
			"lib/components/ui/Popover.svelte": 1,
			"lib/components/ui/Sheet.svelte": 1,
			// The message editor's box, ringed by its own card: the contenteditable takes the focus inside it.
			"lib/components/InlineMessageEditor.svelte": 1,
			// The viewer's panel, which takes the focus as it opens, to hand it to its toolbar: a ring around the whole
			// viewer marks nothing.
			"lib/components/ImagePreview.svelte": 1,
			// A stream that fills the screen: its panel takes the focus as it opens, and keeps its bar away until a key
			// or the pointer asks for it.
			"lib/components/StreamFullScreen.svelte": 1,
			// A menu's slider: the row around it takes the highlight a menu's current item has.
			"lib/components/ui/MenuSlider.svelte": 1,
			"lib/components/ui/recipes.ts": 1,
			// A panel, and a field whose wrapper draws the ring.
			"lib/components/FriendsView.svelte": 1,
			"lib/components/settings/SettingsFrame.svelte": 2,
			// Fields whose wrapper draws the ring (focus-within).
			"lib/components/InviteModal.svelte": 1,
			"lib/components/PickerSearch.svelte": 1,
			// The palette's panel and its box: the only field of a palette that is all about it, with the chosen row
			// highlighted under it.
			"lib/components/QuickSwitcher.svelte": 2,
			// Recipes written over two lines: the ring is on the next.
		});
	});

	// A halo of the accent's tint alone (10 to 14 % of it) is under 3:1 against any surface: every ring that has the
	// halo has the accent's own line too, in the ring or as the border the same state turns to the accent (#800).
	test("a ring is the accent's line, not only its tint", () => {
		const rings = lines.flatMap(({ at, text }) =>
			[...text.matchAll(/(focus|focus-visible|focus-within):shadow-\[([^\]\s]+)\]/g)].map((m) => ({
				at,
				ring: m[2]!,
				line: text.includes(`${m[1]}:border-duvet-accent`),
			})),
		);
		expect(rings.length).toBeGreaterThan(5);
		expect(
			rings
				.filter(
					({ ring, line }) => ring.includes("--duvet-accent-tint") && !ring.includes("var(--duvet-accent)") && !line,
				)
				.map(({ at }) => at),
		).toEqual([]);
	});

	test("a field whose wrapper draws its ring has a wrapper that does", () => {
		for (const file of ["lib/components/PickerSearch.svelte", "lib/components/InviteModal.svelte"]) {
			const source = sources.find((s) => s.file === file)!.source;
			expect(source, file).toContain("focus-within:border-duvet-accent");
			expect(source, file).toMatch(/focus-within:shadow-\[[^\]\s]*var\(--duvet-accent-tint\)/);
		}
	});

	// #769: the message box shows no mark of the focus: no ring, line or outline comes on as it takes it, and its
	// caret alone says where the focus is. Its buttons keep the app's outline on the keyboard's focus, as every other
	// control does.
	test("is not on the message box, whose caret alone marks the focus", () => {
		const box = sources.find((s) => s.file === "lib/components/ChatInput.svelte")!.source;
		const field = /<!-- The field\.[\s\S]*?-->\s*<div\s+class="([^"]*)"/.exec(box)?.[1] ?? "";
		// Since #803 it has no edge at all, focused or not (ChatInput.test.ts holds it): nothing on it to mark the focus.
		expect(field).toContain("min-h-12");
		expect(field).not.toMatch(/(?:focus|focus-visible|focus-within):/);
		const text = /contenteditable="true"[\s\S]*?class="([^"]*)"/.exec(box)?.[1]?.split(/\s+/) ?? [];
		expect(text).toEqual(expect.arrayContaining(["focus-override", "outline-none", "caret-duvet-ink"]));
		expect(text.filter((name) => /^(?:focus|focus-visible|focus-within):/.test(name))).toEqual([]);
	});
});

describe("what a screen reader is told", () => {
	// An aria-label on a span or a div with no role is passed over by VoiceOver and NVDA: a mark with a label (an
	// unread dot, a count, a muted glyph) is an image.
	test("a label on a plain element comes with a role", () => {
		const tag =
			/<(span|div|p|i|b|em|strong)\b((?:[^<>"'{}]|"[^"]*"|'[^']*'|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})*)>/g;
		const bare = sources
			.filter(({ file }) => file.endsWith(".svelte"))
			.flatMap(({ file, source }) => {
				const markup = source.slice(source.indexOf("</script>") + 1);
				return [...markup.matchAll(tag)]
					.filter((m) => /\baria-label=/.test(m[2]!) && !/\brole=/.test(m[2]!))
					.map((m) => `${file}: <${m[1]}${m[2]!.replace(/\s+/g, " ").slice(0, 60)}`);
			});
		expect(bare).toEqual([]);
	});

	// A button whose name changes with its state says the state already: aria-pressed on it says it twice.
	test("a media button whose name changes with its state isn't also pressed", () => {
		const button = /<MediaButton\b((?:[^<>"'{}]|"[^"]*"|'[^']*'|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})*)>/g;
		const doubled = sources
			.filter(({ file }) => file.endsWith(".svelte"))
			.flatMap(({ file, source }) =>
				[...source.matchAll(button)]
					.filter((m) => /\blabel=\{[^}]*\?/.test(m[1]!) && /\bpressed\b/.test(m[1]!) && !/\bstateInName\b/.test(m[1]!))
					.map(() => file),
			);
		expect(doubled).toEqual([]);
	});
});

describe("what a dialog focuses as it opens or closes", () => {
	/** What the braces opened at `open` hold. */
	function braced(source: string, open: number): string {
		let depth = 0;
		for (let i = open; i < source.length; i++) {
			if (source[i] === "{") depth++;
			else if (source[i] === "}" && --depth === 0) return source.slice(open + 1, i);
		}
		return source.slice(open + 1);
	}

	// bits-ui calls onOpenAutoFocus and onCloseAutoFocus with an event it never dispatches, whose currentTarget and
	// target are null: a handler that focused either focused nothing (the stream's full screen did, StreamFullScreen).
	test("is never found from the event the handler is given", () => {
		const handlers = sources.flatMap(({ file, source }) =>
			[...source.matchAll(/on(?:Open|Close)AutoFocus=\{/g)].map((m) => ({
				file,
				body: braced(source, m.index + m[0].length - 1),
			})),
		);
		expect(handlers.length).toBeGreaterThan(5);
		expect(handlers.filter(({ body }) => /\.(?:currentTarget|target)\b/.test(body)).map(({ file }) => file)).toEqual(
			[],
		);
	});
});
