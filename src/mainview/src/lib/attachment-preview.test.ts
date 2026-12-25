import { describe, expect, test } from "bun:test";
import { isImageAttachment, isTextAttachment, isVideoAttachment, textKindOf } from "$lib/attachment-preview";
import { codeLang } from "$lib/markdown";

describe("what the Attachments list can preview", () => {
	test("a picture is an image, whatever its format", () => {
		for (const type of ["image/png", "image/jpeg", "image/gif", "image/webp", "IMAGE/PNG", "image/png; q=1"])
			expect(isImageAttachment(type), type).toBe(true);
		for (const type of ["text/plain", "application/pdf", "audio/ogg", "video/mp4", ""])
			expect(isImageAttachment(type), type).toBe(false);
	});

	test("an SVG is a file: the API serves it as a download, which no <img> draws", () => {
		for (const type of ["image/svg+xml", "IMAGE/SVG+XML", "image/svg+xml; charset=utf-8", "image/svg", "image/x+xml"])
			expect(isImageAttachment(type), type).toBe(false);
	});

	test("a text file says so by its type, or by a name whose extension is text", () => {
		for (const type of ["text/plain", "text/markdown", "text/csv", "text/html; charset=utf-8"])
			expect(isTextAttachment(type, "file"), type).toBe(true);
		for (const type of ["application/json", "application/xml", "application/javascript", "application/x-yaml"])
			expect(isTextAttachment(type, "file"), type).toBe(true);
		// Uploaded as a blob, its name still says what it is.
		for (const name of ["notes.txt", "README.md", "build.log", "data.json", "rows.csv", "App.svelte", "run.sh"])
			expect(isTextAttachment("application/octet-stream", name), name).toBe(true);
		expect(isTextAttachment("application/octet-stream", "ARCHIVE.ZIP")).toBe(false);
	});

	test("a picture or a binary is no text, even with a name that could pass", () => {
		expect(isTextAttachment("image/png", "photo.png")).toBe(false);
		expect(isTextAttachment("application/pdf", "book.pdf")).toBe(false);
		// A named binary format wins over a name that looks textual; a nameless upload leaves it to the name.
		expect(isTextAttachment("application/zip", "notes.txt")).toBe(false);
		expect(isTextAttachment("application/octet-stream", "notes.txt")).toBe(true);
		expect(isTextAttachment("", "notes.txt")).toBe(true);
		expect(isTextAttachment("application/octet-stream", "archive")).toBe(false);
		expect(isTextAttachment("application/octet-stream", ".env")).toBe(false);
	});
});

// #695: Chrome on Windows, and macOS, send a .ts as an MPEG transport stream: the chat drew it as a video that never plays.
describe("TypeScript typed as a video", () => {
	const TYPES = ["video/vnd.dlna.mpeg-tts", "video/mp2t", "VIDEO/MP2T; charset=binary"];

	test("is a text file by its name, not a video", () => {
		for (const type of TYPES)
			for (const name of ["index.ts", "Index.TS", "server.mts"]) {
				expect(isTextAttachment(type, name), `${type} ${name}`).toBe(true);
				expect(isVideoAttachment(type, name), `${type} ${name}`).toBe(false);
				expect(textKindOf(type, name)).toEqual({ kind: "code", lang: "typescript" });
			}
	});

	test("leaves every other video as it was", () => {
		for (const [type, name] of [
			["video/mp4", "clip.mp4"],
			["video/webm", "notes.txt"],
			["video/mp4", "index.ts"],
			["video/mp2t", "recording.m2ts"],
			["video/mp2t", "recording"],
		] as const) {
			expect(isVideoAttachment(type, name), `${type} ${name}`).toBe(true);
			expect(isTextAttachment(type, name), `${type} ${name}`).toBe(false);
		}
		expect(isVideoAttachment("text/plain", "notes.txt")).toBe(false);
	});
});

describe("how a text file's preview draws it (#695)", () => {
	test("as code of the language its extension names, whatever type the upload gave it", () => {
		for (const [name, lang] of [
			["index.ts", "typescript"],
			["App.tsx", "tsx"],
			["main.go", "go"],
			["lib.rs", "rust"],
			["Program.CS", "csharp"],
			["data.json", "json"],
			["page.html", "html"],
			["deploy.yml", "yaml"],
			["run.zsh", "bash"],
			["vector.hpp", "cpp"],
			["Dockerfile", "dockerfile"],
			["api.Dockerfile", "dockerfile"],
		] as const)
			for (const type of ["text/plain", "application/octet-stream", ""])
				expect(textKindOf(type, name), `${type} ${name}`).toEqual({ kind: "code", lang });
	});

	test("as Markdown by its name, or by its type when the name doesn't say", () => {
		for (const [type, name] of [
			["text/plain", "README.md"],
			["", "notes.markdown"],
			["application/octet-stream", "page.MDX"],
			["text/markdown", "README"],
			["text/markdown; charset=utf-8", "README"],
		] as const)
			expect(textKindOf(type, name), `${type} ${name}`).toEqual({ kind: "markdown", lang: "markdown" });
	});

	test("by its type when its name has no extension it knows", () => {
		expect(textKindOf("application/json", "response")).toEqual({ kind: "code", lang: "json" });
		expect(textKindOf("text/html; charset=utf-8", "index")).toEqual({ kind: "code", lang: "html" });
		expect(textKindOf("text/css", "theme.v2")).toEqual({ kind: "code", lang: "css" });
	});

	test("as it is, for plain text, an extension it doesn't know and a language the code blocks don't have", () => {
		for (const [type, name] of [
			["text/plain", "notes.txt"],
			["text/plain", "notes"],
			["text/csv", "rows.csv"],
			["text/plain", "build.log"],
			["text/x-haskell", "Main.hs"],
			["text/plain", "theme.scss"],
			["text/plain", "setup.ps1"],
			["text/plain", ".dockerfile"],
			// Its name says plain text, whatever a server took it for.
			["text/html", "page.txt"],
		] as const)
			expect(textKindOf(type, name), `${type} ${name}`).toEqual({ kind: "text" });
	});

	test("every language it names is one the highlighter has", () => {
		for (const name of "a.js a.jsx a.ts a.tsx a.json a.html a.xml a.css a.svelte a.yaml a.toml a.sql a.graphql a.py a.rb a.go a.rs a.zig a.java a.kt a.swift a.c a.cpp a.cs a.php a.lua a.sh dockerfile a.md".split(
			" ",
		)) {
			const kind = textKindOf("", name);
			expect(kind.kind, name).not.toBe("text");
			if (kind.kind !== "text") expect(codeLang(kind.lang), name).toBe(kind.lang);
		}
	});
});
