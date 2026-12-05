import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TWEMOJI_ASSETS } from "$lib/emoji";
import { FRAME, FROZEN, fitted, mayMove, pictureOf, shownOf, typeMayMove } from "./still-images";

// With motion reduced (#821), a picture that may move shows its first frame on a canvas until the pointer is on it.
// Which pictures get one is decided from their address alone, as nothing else is known of most of them for free.
describe("a picture that may move", () => {
	test("is one of a type that can: a GIF, a WebP, a PNG (an APNG), an AVIF, or one whose type isn't said", () => {
		for (const type of ["image/gif", "image/webp", "image/png", "image/apng", "image/avif", ""])
			expect(typeMayMove(type)).toBe(true);
		for (const type of ["image/jpeg", "IMAGE/JPEG", "image/svg+xml", "image/bmp", "image/x-icon"])
			expect(typeMayMove(type)).toBe(false);
	});

	test("is one whose address says nothing of its type: an attachment's, an avatar's, an emoji's, a blob:", () => {
		expect(mayMove("https://api.duvet.chat/attachments/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b")).toBe(true);
		expect(mayMove("https://api.duvet.chat/emojis/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b")).toBe(true);
		expect(mayMove("blob:https://duvet.chat/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b")).toBe(true);
	});

	test("is one by its name's extension, whatever its query or fragment", () => {
		expect(mayMove("https://static.klipy.com/ii/a/b.gif")).toBe(true);
		expect(mayMove("https://api.duvet.chat/media/0190.webp?exp=1&sig=x")).toBe(true);
		expect(mayMove("https://api.duvet.chat/media/0190.png#top")).toBe(true);
		expect(mayMove("https://api.duvet.chat/media/0190.jpg?exp=1&sig=x")).toBe(false);
		expect(mayMove("https://example.com/a.JPEG")).toBe(false);
		expect(mayMove("/_app/immutable/assets/hello.svg")).toBe(false);
		// A dot in a folder's name isn't an extension.
		expect(mayMove("https://example.com/v1.2/picture")).toBe(true);
	});

	test("is a data: URL by its type", () => {
		expect(mayMove("data:image/gif;base64,R0lGODlh")).toBe(true);
		expect(mayMove("data:image/png;base64,iVBORw0K")).toBe(true);
		expect(mayMove("data:image/jpeg;base64,/9j/4AAQ")).toBe(false);
		expect(mayMove("data:image/svg+xml,%3Csvg%3E")).toBe(false);
	});

	test("is never one of Twemoji's, nor no picture at all", () => {
		expect(mayMove(`${TWEMOJI_ASSETS}/72x72/1f600.png`)).toBe(false);
		expect(mayMove("")).toBe(false);
	});
});

// A frame is drawn as the picture would be in its box: object-fit and object-position, as the page computes them.
describe("where a frame draws its picture", () => {
	const wide = { width: 200, height: 100 };
	const box = { width: 100, height: 100 };

	test("stretched by default", () => {
		expect(fitted("fill", "50% 50%", wide, box)).toEqual({ x: 0, y: 0, width: 100, height: 100 });
	});

	test("covering its box, centred or where object-position puts it", () => {
		expect(fitted("cover", "50% 50%", wide, box)).toEqual({ x: -50, y: 0, width: 200, height: 100 });
		expect(fitted("cover", "100% 50%", wide, box)).toEqual({ x: -100, y: 0, width: 200, height: 100 });
		// At its left edge: 0% of the room, which is negative, is -0, drawn as 0.
		const left = fitted("cover", "0% 0%", wide, box);
		expect([left.x + 0, left.y, left.width, left.height]).toEqual([0, 0, 200, 100]);
	});

	test("inside its box", () => {
		expect(fitted("contain", "50% 50%", wide, box)).toEqual({ x: 0, y: 25, width: 100, height: 50 });
		expect(fitted("scale-down", "50% 50%", { width: 40, height: 20 }, box)).toEqual({
			x: 30,
			y: 40,
			width: 40,
			height: 20,
		});
		expect(fitted("none", "0px 10px", { width: 40, height: 20 }, box)).toEqual({ x: 0, y: 10, width: 40, height: 20 });
	});

	test("centred where object-position says what can't be read", () => {
		expect(fitted("contain", "calc(10% + 2px) 50%", wide, box)).toEqual({ x: 0, y: 25, width: 100, height: 50 });
	});
});

test("a menu takes what isn't a frame as it is", () => {
	const el = { tagName: "IMG" };
	expect(pictureOf(el)).toBe(el);
	expect(shownOf(el)).toBe(el);
	expect(pictureOf(null)).toBeNull();
});

// The page's half (app.css): the frame laid out as its picture would be, the picture hidden, and the picture shown in
// the frame's place, moving, while what holds them is pointed at or has the keyboard's focus.
test("app.css lays the frame out as its picture, and shows the picture while what holds it is pointed at", () => {
	const css = readFileSync(join(import.meta.dir, "..", "app.css"), "utf8");
	const base = /\n@layer base \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
	const frame = new RegExp(`canvas\\[${FRAME}\\] \\{([^}]*)\\}`).exec(base)?.[1] ?? "";
	for (const rule of [
		"max-width: 100%;",
		"height: auto;",
		"width: var(--frozen-width);",
		"aspect-ratio: var(--frozen-ratio);",
	])
		expect(frame).toContain(rule);
	const shown = ":is(:hover, :focus-visible) >";
	expect(base.replace(/\s+/g, " ")).toContain(
		`img[${FROZEN}]:not(${shown} *), ${shown} canvas[${FRAME}] { display: none !important; }`,
	);
});
