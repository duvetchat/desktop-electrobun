import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const dialog = readFileSync(join(import.meta.dir, "ForwardDialog.svelte"), "utf8").replaceAll("\r\n", "\n");
/** A function of the dialog's script, whole. */
const body = (name: string) => {
	const start = dialog.search(new RegExp(`(async )?function ${name}\\(`));
	return dialog.slice(start, dialog.indexOf("\n\t}", start));
};

// Forward's dialog (#375). What it lists is lib/forward.ts's, and what it sends, tries again and ends
// lib/forwarding.svelte.ts's and lib/forward-send.ts's, each run by tests of its own: what holds here is how the dialog
// uses them, which a server render of a sheet, drawn at the body's end, never has.
test("the chats are searched and picked with the keyboard alone, several of them", () => {
	const search = body("searchKey");
	// Not while an IME composes, whose Enter takes its word.
	expect(search).toContain("if (e.isComposing) return;");
	expect(search).toMatch(
		/"ArrowDown"\) \{\s*e\.preventDefault\(\);\s*listEl\?\.querySelector\("button"\)\?\.focus\(\);/,
	);
	expect(search).toMatch(/"Enter" && query\.trim\(\) && shown\[0\]\) \{[^}]*toggle\(shown\[0\]\);/);
	expect(body("listKey")).toContain("listStep(rows.length, at, e.key)");
	expect(dialog).toContain("aria-pressed={chosen}");
	// A picked chat a search hides stays in sight, with a way to take it out by name.
	expect(dialog).toContain('aria-label={t("chat_file_remove", { name: target.name })}');
});

test("where the message can't go is said beside the chats it can go to", () => {
	expect(dialog).toContain("const refused = $derived(request && refusedPlaces(request));");
	expect(dialog).toMatch(
		/\{#if refused\}[\s\S]*?refused === "rooms" \? t\("chat_forward_not_to_rooms"\) : t\("chat_forward_not_to_chats"\)/,
	);
});

test("the picked chats' forwards are made once, which Try again sends again", () => {
	expect(body("start")).toMatch(
		/if \(!request \|\| picked\.length === 0 \|\| forwarding\) return;\s*forwarding = new Forwarding\(/,
	);
	expect(dialog.match(/new Forwarding\(/g)).toHaveLength(1);
	expect(dialog).toContain("onclick={() => forwarding && void send(forwarding)}");
});

test("Cancel, Close, Escape and the X end them alike, the dialog gone at once", () => {
	expect(body("close")).toMatch(
		/if \(!open\) return;\s*open = false;\s*const went = \(await forwarding\?\.close\(\)\)/,
	);
	expect(dialog).toMatch(/bind:this=\{dismissEl\}[^>]*?onclick=\{\(\) => void close\(\)\}/);
	expect(dialog).toContain("if (!next) void close();");
	expect(dialog).not.toContain("escapeKeydownBehavior");
});
