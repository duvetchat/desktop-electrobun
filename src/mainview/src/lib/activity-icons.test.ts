import { describe, expect, test } from "bun:test";
import { inlineActivityImage } from "./activity-icons";

const PNG =
	"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const SVG = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>')}`;

describe("inlineActivityImage", () => {
	test("gives the inline images the gateway keeps, as they are", () => {
		for (const image of [
			PNG,
			SVG,
			"data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns='http://www.w3.org/2000/svg'/%3E",
			"data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'/%3E",
			"data:image/jpeg;base64,/9j/4AAQ",
			"data:image/gif;base64,R0lGODlhAQABAAAAACw=",
			"data:image/webp;base64,UklGRhoAAABXRUJQ",
			// The gateway reads the type in any case.
			"data:image/PNG;base64,iVBORw0KGgo=",
		]) {
			expect(inlineActivityImage(image)).toBe(image);
		}
	});

	test("gives nothing for a URL, whose host would learn the viewer's IP", () => {
		for (const url of [
			"https://raw.communitydragon.org/latest/plugins/rcp-fe-lol-static-assets/global/default/images/lol_icon.png",
			"http://example.com/cover.jpg",
			"//example.com/cover.jpg",
			"/attachments/0193a0b2-0000-7000-8000-000000000000",
			"HTTPS://example.com/cover.jpg",
		]) {
			expect(inlineActivityImage(url)).toBeUndefined();
		}
	});

	test("gives nothing for anything else that isn't one of those images", () => {
		for (const value of [
			undefined,
			"",
			"data:text/html,<script>alert(1)</script>",
			"data:image/bmp;base64,Qk0=",
			"data:image/svg+xmlfoo,x",
			"data:,hello",
			"DATA:image/png;base64,iVBORw0KGgo=",
			"javascript:alert(1)",
			" data:image/png;base64,iVBORw0KGgo=",
			"mp:external/abc",
		]) {
			expect(inlineActivityImage(value)).toBeUndefined();
		}
	});
});
