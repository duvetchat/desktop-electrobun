import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { t } from "$lib/i18n";

const chooser = readFileSync(join(import.meta.dir, "CreateChooser.svelte"), "utf8");
const page = readFileSync(join(import.meta.dir, "../../routes/app/+page.svelte"), "utf8");

// #771: the sidebar's Create button asks what to make, one option each, and each goes on into the dialog that already
// makes it. The designer's answer on a call: none until there is a way to start one.
test("offers a chat, a group and a Space, each with a line saying what it makes, and no call", () => {
	expect(chooser).toContain('export type CreateChoice = "chat" | "group" | "space";');
	const values = [...chooser.matchAll(/\{ value: "(\w+)", label: "(\w+)", line: "(\w+)"/g)];
	expect(values.map((each) => each[1])).toEqual(["chat", "group", "space"]);
	expect(values.map((each) => each[2])).toEqual(["shell_create_chat", "shell_create_group", "shell_create_space"]);
	expect([t("shell_create_chat"), t("shell_create_group"), t("shell_create_space")]).toEqual([
		"Chat",
		"Group",
		"Space",
	]);
	expect(chooser).not.toContain('"call"');
	expect(t("shell_create_title")).toBe("What do you want to create?");
});

// It is the app's sheet (ui/Sheet.svelte): bits-ui's dialog, in its own layer (lib/overlay-layers.ts), with its look,
// its close button, a press outside and Esc that close it.
test("is a sheet, and duplicates no dialog: a choice only closes it and says which", () => {
	expect(chooser).toContain('import Sheet from "$lib/components/ui/Sheet.svelte";');
	expect(chooser).toMatch(/<Sheet\s+bind:open\s+title=\{t\("shell_create_title"\)\}/);
	expect(chooser).toMatch(/function pick\(choice: CreateChoice\) \{\s*picked = choice;\s*open = false;\s*\}/);
	expect(chooser).not.toMatch(/import [^;]*(FriendsView|AddSpaceModal|createDM|createGroup|createSpace)/);
});

// The keyboard: it opens on its first row, not on the close button; ↑ ↓ Home End move between the rows, stopping at
// the ends (lib/focus-wrap.ts: listStep); Enter is the row's own button's.
test("opens on its first row, and the arrows move between the rows", () => {
	expect(chooser).toMatch(
		/onOpenAutoFocus=\{\(e\) => \{\s*e\.preventDefault\(\);\s*rows\(\)\[0\]\?\.focus\(\);\s*\}\}/,
	);
	expect(chooser).toContain("const to = listStep(all.length, all.indexOf(e.currentTarget as HTMLElement), e.key);");
	expect(chooser).toMatch(
		/<button\s+type="button"[^>]*data-create-choice=\{choice\.value\}\s+onclick=\{\(\) => pick\(choice\.value\)\}\s+onkeydown=\{rowKeys\}/,
	);
});

// Closed, the focus goes back to the Create button that opened it (the webview doesn't focus a button it presses, so
// bits-ui's own return could land elsewhere), or, opened by ⌘N / Ctrl N, to where it was. The choice's dialog opens
// after that, so it gives the focus back to the same place as it closes.
test("gives the focus back to its button, then opens the dialog chosen", () => {
	expect(chooser).toMatch(
		/onCloseAutoFocus=\{\(e\) => \{\s*const button = opener;\s*opener = null;\s*if \(button\?\.isConnected\) \{\s*e\.preventDefault\(\);\s*button\.focus\(\);\s*\}\s*const choice = picked;\s*picked = null;\s*if \(choice\) onPick\(choice\);\s*\}\}/,
	);
});

// ⌘N / Ctrl N opens it from the page (lib/shell-layout.ts: shellShortcut), never over another dialog or a menu: the
// quick switcher's own Ctrl N, its next result, stays the switcher's while it is open.
test("the page's ⌘N / Ctrl N opens it, not over a dialog", () => {
	const shortcut = page.slice(page.indexOf("function runShellShortcut"), page.indexOf("function handleWindowKeydown"));
	const guard = shortcut.indexOf(`document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')`);
	expect(guard).toBeGreaterThan(-1);
	expect(shortcut).toMatch(/\} else if \(command === "create"\) \{\s*createOpen = true;/);
	expect(shortcut.indexOf('command === "create"')).toBeGreaterThan(guard);
	const switcher = readFileSync(join(import.meta.dir, "QuickSwitcher.svelte"), "utf8");
	expect(switcher).toMatch(
		/if \(e\.key === "ArrowDown" \|\| \(e\.key === "n" && e\.ctrlKey\)\) \{\s*e\.preventDefault\(\);/,
	);
});
