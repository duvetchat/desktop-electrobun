import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { tags } from "../server-render";

const source = readFileSync(join(import.meta.dir, "MenuSlider.svelte"), "utf8");
const { default: Slider } = await import("$lib/components/settings/Slider.svelte");

// #696: a slider inside a menu, checked in a browser with the keys and the pointer.
describe("a menu's slider", () => {
	test("is an item of the menu, which the arrows reach, and using it leaves the menu open", () => {
		expect(source).toContain("<DropdownMenu.Item closeOnSelect={false}>");
		expect(source).toMatch(/<Slider\s+\{\.\.\.props\}/);
		// The item's role would hide that it's a slider.
		expect(source).toContain("role={undefined}");
	});

	test("takes Left and Right, which would close a submenu, and leaves the menu the rest", () => {
		expect(source).toMatch(
			/if \(event\.key === "ArrowLeft" \|\| event\.key === "ArrowRight"\) event\.stopPropagation\(\);\s*else \(menuKeys/,
		);
		expect(source).toContain("onkeydown={(event: KeyboardEvent) => keepArrows(event, props.onkeydown)}");
	});

	test("its bar says its value in words, moves by its step, and takes what the menu gives an item", async () => {
		const [bar] = await tags(Slider, {
			...{ value: 150, max: 200, step: 5, label: "Volume", valueText: "150%", oninput: () => {} },
			...{ "data-menu-item": "", tabindex: -1 },
		});
		expect(bar!.name).toBe("input");
		expect(bar!.attributes).toMatchObject({
			type: "range",
			min: "0",
			max: "200",
			step: "5",
			"aria-label": "Volume",
			"aria-valuetext": "150%",
			"data-menu-item": "",
			tabindex: "-1",
		});
		// The others move by 1, and their value is said as the number it is.
		const [plain] = await tags(Slider, { value: 40, label: "Output volume", oninput: () => {} });
		expect(plain!.attributes.step).toBe("1");
		expect(plain!.attributes["aria-valuetext"]).toBeUndefined();
	});
});
