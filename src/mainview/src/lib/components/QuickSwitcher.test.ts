import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const source = (file: string) => readFileSync(join(import.meta.dir, file), "utf8");

// #445: the focus stays in the search box while the arrows move through the results, so the menu key there (Shift+F10,
// the context-menu key) opens the highlighted result's menu, as a right-click on it does, at its bottom left; the menu
// event the webview sends too as the key goes up isn't the box's own menu over it.
test("the menu key in the search box opens the highlighted result's menu", () => {
	const switcher = source("QuickSwitcher.svelte");
	expect(switcher).toMatch(
		/\} else if \(isMenuKey\(e\) && results\[activeIndex\]\) \{\s*(?:\/\/[^\n]*\s*)?e\.preventDefault\(\);\s*const row = listEl\?\.querySelector<HTMLElement>\(`\[data-switcher-index="\$\{activeIndex\}"\]`\);/,
	);
	expect(switcher).toContain("keyMenuPoint(row.getBoundingClientRect(),");
	expect(switcher).toMatch(
		/keyMenu\.opened\(performance\.now\(\)\);\s*row\.dispatchEvent\(\s*new MouseEvent\("contextmenu"/,
	);
	// The result's row is what a right-click's menu reads its result from.
	expect(switcher).toContain("data-switcher-index={index}");
	expect(switcher).toMatch(
		/onkeydown=\{handleKeydown\}\s*oncontextmenu=\{\(e\) => \{\s*if \(e\.isTrusted && keyMenu\.takes\(performance\.now\(\)\)\) e\.preventDefault\(\);/,
	);
});
