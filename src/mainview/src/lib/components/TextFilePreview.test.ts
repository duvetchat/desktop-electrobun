import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import en from "../../../messages/en.json";

// The dialog is bits-ui's, whose content a server render leaves out: what it must hold is read from its source.
const read = (file: string) => readFileSync(join(import.meta.dir, file), "utf8").replace(/\r\n/g, "\n");
const source = read("TextFilePreview.svelte");

test("is a dialog titled by the file, with its text read-only, which the keyboard scrolls and selects", () => {
	expect(source).toContain('title={filename}\n\tdescription={t("media_text_preview_description")}');
	expect(en.media_text_preview_description).toBe("Read-only preview.");
	expect(source).toMatch(
		/role="region"\s*aria-label=\{t\("media_text_preview_contents", \{ filename \}\)\}\s*tabindex="0"\s*onkeydown=\{selectAll\}/,
	);
	expect(en.media_text_preview_contents).toBe("Contents of {filename}");
	expect(source).not.toMatch(/<textarea|contenteditable/);
});

// #695: plain text as it is, code highlighted with its lines numbered, Markdown as a document or as its source.
test("draws the file by its kind, with one toggle for Markdown, and as plain text past what the page can draw", () => {
	expect(source).toContain("const kind = $derived(file ? textKindOf(file.contentType, file.name) : null);");
	expect(source).toContain('if (asDocument) return drawable(text, "document", renderDocument);');
	expect(source).toContain('return drawable(text, "code", (code) => codeHtml(code, lang));');
	expect(source).toContain("{@attach highlightCodes}");
	expect(source).toMatch(/\{#if kind\?\.kind === "markdown" && [^}]*\}\s*<Segmented\s*bind:value=\{view\}/);
	expect([en.media_text_preview_view, en.media_text_preview_document, en.media_text_preview_source]).toEqual([
		"How the file is shown",
		"Preview",
		"Source",
	]);
	expect(source).toContain('{#if text && kind?.kind !== "text" && html === null}');
	expect(en.media_text_preview_long).toBe("This file is too long to format, so it's shown as plain text.");
	// A plain text's long lines are cut in pieces, which code-highlight.test.ts reads.
	expect(source).toContain("{#each plainParts(text) as part}");
	// What it writes as HTML is its two renderers' alone.
	expect(source.match(/\{@html [^}]*\}/g)).toEqual(["{@html html}", "{@html html}"]);
});

test("reads the file when it opens, and lets go of it and of what was on its way when it closes", () => {
	expect(source).toContain("if (!open || !shown) return;\n\t\tuntrack(() => void load(shown));\n\t\treturn clear;");
	expect(source).toMatch(/function clear\(\) \{\s*reading\?\.abort\(\);[\s\S]*?preview = null;/);
	expect(source).toContain("if (!signal.aborted) preview = made;");
	expect(source).toContain("if (brought) decryptedFiles.drop(brought);");
	// A $derived of the component would keep a closed file's text: they are the dialog's own.
	expect(source).toContain('{@const text = preview?.text ?? ""}');
	expect(source).toContain("{@const html = htmlOf(text)}");
});

test("signs an expired link again once, and says why a file isn't shown", () => {
	expect(source).toMatch(/err\.reason !== "expired"\) throw err;\s*address = await signedAgain\(shown\.id, signal\);/);
	expect(source.match(/signedAgain\(/g)).toHaveLength(1);
	expect(source).toContain('role="alert">{t(FAILURES[failure])}</p>');
	for (const [reason, key, text] of [
		["expired", "media_text_preview_expired", "This file's link expired and couldn't be renewed."],
		["gone", "media_text_preview_gone", "This file isn't available any more."],
		[
			"binary",
			"media_text_preview_binary",
			"This file isn't text, so it can't be shown here. You can still download it.",
		],
		["failed", "media_text_preview_failed", "Couldn't read this file."],
		["hash", "e2e_file_altered", en.e2e_file_altered],
	] as const) {
		expect(source).toContain(`\t\t${reason}: "${key}",`);
		expect(en[key]).toBe(text);
	}
	// Another try where it can help.
	expect(source).toContain('failure === "expired" || failure === "failed" || failure === "download"');
	expect(source).toContain('{t("dialog_try_again")}');
	expect(source).toContain('{t("media_text_preview_empty")}');
	expect(source).toContain(
		'{#if preview?.guessed}<p class="text-duvet-ink2 text-xs">{t("media_text_preview_encoding")}</p>{/if}',
	);
	expect(source).toContain("{#if preview?.truncated}");
});

test("downloads the file whatever its state, at the address it has now", () => {
	expect(source).toMatch(/\{:else if file\}\s*<a\s*href=\{address\}\s*target="_blank"\s*rel="noopener noreferrer"/);
	expect(source.indexOf("href={address}")).toBeLessThan(source.indexOf("{#if failure}"));
	expect(source).toContain("onclick={() => void save(sealed, messageId, name)}");
});

test("copies the text with a button, saying Copied! beside it for 1500 ms", () => {
	expect(source).toContain("navigator.clipboard.writeText(text)");
	expect(source).toContain('label={t("media_text_preview_copy_label")}');
	expect(en.media_text_preview_copy_label).toBe("Copy the text");
	expect(source).toContain("const COPIED_MS = 1500;");
	expect(source).toContain('{t("media_text_preview_copied")}');
	expect(en.media_text_preview_copied).toBe("Copied!");
	expect(source).toContain('role="status" aria-live="polite"');
	expect(source).toContain("}, COPIED_MS);");
});

// A message's row goes as its list is cut or drawn again: its preview is the app's, as who reacted is.
test("the chat's preview is one for the app, which its card asks for", () => {
	const viewer = read("TextFileViewer.svelte");
	expect(viewer).toContain("<TextFilePreview bind:open {file} />");
	expect(viewer).toContain("textFileRequest.set(null);");
	expect(read("../../routes/app/+page.svelte")).toContain("<TextFileViewer />");
	expect(read("../stores.svelte.ts")).toMatch(/const requests: Readable<unknown>\[\] = \[[^\]]*\btextFileRequest,/);
});
