import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const dialog = readFileSync(join(import.meta.dir, "ForwardDialog.svelte"), "utf8").replaceAll("\r\n", "\n");
/** A function of the dialog's script, whole. */
const body = (name: string) => {
	const start = dialog.search(new RegExp(`(async )?function ${name}\\(`));
	return dialog.slice(start, dialog.indexOf("\n\t}", start));
};

// Forward's dialog (#375). What it lists and what it sends are lib/forward.ts's and lib/forward-send.ts's, with tests of
// their own: what holds here is how it's used, which a server render of a sheet, drawn at the body's end, never has.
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

test("the message goes once to each chat: a retry sends the same forwards, and only a new one makes any", () => {
	expect(body("start")).toMatch(
		/if \(!request \|\| picked\.length === 0 \|\| sending\) return;[\s\S]*picked\.map\(deliveryTo\)/,
	);
	expect(dialog.match(/deliveryTo\)/g)).toHaveLength(1);
	expect(body("send")).toContain("if (!sender || sending) return;");
	expect(body("send")).toContain("await deliverAll(deliveries, sender, stop.signal);");
	expect(dialog).toMatch(/onclick=\{\(\) => void send\(\)\}/);
});

test("it stays open while they're on their way, and lets go of what didn't reach a conversation as it closes", () => {
	expect(body("close")).toMatch(/if \(sending\) return;\s*open = false;[\s\S]*letGoOfForwards\(/);
	expect(dialog).toContain('escapeKeydownBehavior={sending ? "ignore" : "close"}');
	expect(dialog).toContain("onclick={() => (sending ? sending.abort() : close())}");
});
