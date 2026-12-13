import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// #809: the menu the profile row opens has the account switcher right below its status section (the statuses, then Set
// a custom status). What it lists is lib/accounts.ts's accountSwitcher (accounts.test.ts). bits-ui's menu panels draw
// nothing on the server, where the tests render, so these read where the menu's source draws it.
const source = (path: string) => readFileSync(join(import.meta.dir, path), "utf8");
const menu = source("StatusMenu.svelte");
// The panel a click opens: the right-click menu (#753) has no switcher.
const panel = menu.slice(menu.indexOf("<DropdownMenu.Content"), menu.indexOf("</DropdownMenu.Content>"));

describe("the status menu's account switcher", () => {
	test("is drawn right below the status section, after a separator, as the panel's last part", () => {
		const statuses = panel.indexOf("{#each STATUS_CHOICES as choice");
		const custom = panel.indexOf("customStatusRequest.set(true)");
		const switcher = panel.indexOf("{#each switcher as row");
		expect(statuses).toBeGreaterThan(-1);
		expect(custom).toBeGreaterThan(statuses);
		expect(switcher).toBeGreaterThan(custom);
		// Between Set a custom status and the accounts, the hairline alone.
		expect(panel.slice(panel.indexOf("</DropdownMenu.Item>", custom), switcher)).toMatch(
			/^<\/DropdownMenu\.Item>\s*(?:<!--[\s\S]*?-->\s*)?<MenuSeparator \/>\s*$/,
		);
		expect(panel.slice(switcher)).toMatch(/\{\/each\}\s*$/);
		expect(menu.match(/\{#each switcher as row\b/g)).toHaveLength(1);
	});

	test("draws each account with its avatar and name, the one in use checked, then Add account, as menu items", () => {
		const rows = panel.slice(panel.indexOf("{#each switcher as row"));
		expect(rows).toContain("<UserAvatar");
		expect(rows).toContain("{row.account.name}");
		expect(rows).toContain('aria-current={row.current ? "true" : undefined}');
		expect(rows).toMatch(/\{#if row\.current\}\s*<Check size=\{15\} class="text-duvet-accent-text shrink-0" \/>/);
		expect(rows).toContain('{t("status_add_account")}');
		expect(rows.indexOf("{row.account.name}")).toBeLessThan(rows.indexOf('{t("status_add_account")}'));
		expect(rows.match(/class="\{menuItemClass\(\)\} cursor-pointer"/g)).toHaveLength(2);
	});

	// The switch is Settings' own (lib/accounts.ts: switchToAccount), and Add account opens Settings' own form, on My
	// account: the user's controls hold Settings and open them with the ask, which the screen takes.
	test("switches as Settings' list does, and Add account opens Settings' form for another account", () => {
		const rows = panel.slice(panel.indexOf("{#each switcher as row"));
		expect(rows).toContain("switchToAccount(row.account, $currentUser, () => pageSettingsHost.switchAccount())");
		expect(source("settings/SettingsScreen.svelte")).toContain(
			"switchToAccount(account, $currentUser, () => host.switchAccount())",
		);
		expect(rows).toContain('settingsRequest.set({ section: "account", addAccount: true, at: Date.now() })');
		const controls = source("ProfileControls.svelte");
		expect(controls).toMatch(
			/settingsRequest\.set\(null\);\s*untrack\(\(\) => \{\s*if \(openSettings\(\)\) asked = ask;\s*\}\);/,
		);
		expect(controls).toContain("<UserSettings bind:open={showUserSettings} {asked} />");
		expect(source("UserSettings.svelte")).toMatch(/<Screen bind:open [^>]*\{asked\} \/>/);
		const screen = source("settings/SettingsScreen.svelte");
		expect(screen).toContain("if (asked?.addAccount) untrack(() => (showAddAccount = true));");
		expect(screen).toMatch(/\{#if activeSection === "account"\}[\s\S]*?\{#if showAddAccount\}/);
	});
});
