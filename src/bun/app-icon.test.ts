import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { actoolMajor, addIcon, compilesIcons, ICON_NAME, withIconName } from "../../scripts/app-icon";
import config from "../../electrobun.config";
import { GHOST_BODY } from "../mainview/src/lib/ghost";

// The macOS app icon in Liquid Glass (#373, scripts/app-icon.ts): AppIcon.icon holds the logo's own drawing and colors,
// and each bundle gets its compiled Assets.car and the icon's name. What actool and macOS make of it, CI's macOS job
// checks in the app it builds.

const ROOT = join(import.meta.dir, "..", "..");
const ICON = join(ROOT, `${ICON_NAME}.icon`);
const ASSETS = join(ROOT, "src/mainview/src/lib/assets");
const read = (...path: string[]) => readFileSync(join(...path), "utf8").replace(/\r\n/g, "\n");

interface Specialization<T> {
	appearance?: "dark" | "tinted";
	value: T;
}
type Fill = { solid: string };
interface Layer {
	name: string;
	"image-name": string;
	glass: boolean;
	"fill-specializations"?: Specialization<Fill>[];
}
interface Document {
	"fill-specializations": Specialization<Fill>[];
	groups: { layers: Layer[]; position: { scale: number; "translation-in-points": [number, number] } }[];
	"supported-platforms": { squares: string[] };
}
const icon: Document = JSON.parse(read(ICON, "icon.json"));
/** The layers from the back to the front: the document has its groups, and each group its layers, front first. */
const layers = icon.groups.flatMap((group) => group.layers).reverse();
const layerFile = (layer: Layer) => read(ICON, "Assets", layer["image-name"]);

/** What an SVG of the logo's draws in its one `translate(0 -5)` group, the ghost's, its white space aside. */
function drawing(svg: string): string {
	const open = '<g transform="translate(0 -5)">';
	return svg
		.slice(svg.indexOf(open) + open.length, svg.lastIndexOf("</g>"))
		.replace(/>\s+</g, "><")
		.trim();
}
const fills = (svg: string) => [...svg.matchAll(/ fill="(#[0-9a-f]{6})"/gi)].map((match) => match[1].toLowerCase());
/** The document's color as a hex one. */
function hex({ solid }: Fill): string {
	const [red, green, blue, alpha] = solid
		.replace(/^srgb:/, "")
		.split(",")
		.map(Number);
	expect(alpha).toBe(1);
	return `#${[red, green, blue]
		.map((channel) =>
			Math.round(channel * 255)
				.toString(16)
				.padStart(2, "0"),
		)
		.join("")}`;
}
const colorIn = (specializations: Specialization<Fill>[] | undefined, appearance?: "dark" | "tinted") => {
	const found = specializations?.find((specialization) => specialization.appearance === appearance);
	return found && hex(found.value);
};

describe("the icon's document", () => {
	const logo = read(ASSETS, "icon.svg");
	const black = read(ASSETS, "logo", "app-icon-rounded.svg");
	/** The logo's square, which the document has as its background: the system draws its own shape. */
	const square = (svg: string) =>
		svg.match(/<rect width="100" height="100" rx="22" fill="(#\w{6})"/)?.[1]?.toLowerCase();

	test("draws the logo: its layers, from the back to the front, are its drawing, as written", () => {
		expect(layers.map((layer) => layer.name)).toEqual(["ground", "shadow", "side", "face", "eyes"]);
		expect(layers.map((layer) => drawing(layerFile(layer))).join("")).toBe(drawing(logo));
		for (const name of ["shadow", "side", "face"]) {
			expect(read(ICON, "Assets", `${name}.svg`)).toContain(`d="${GHOST_BODY}"`);
		}
		expect(logo).toContain(layerFile(layers[3]).match(/<clipPath[\s\S]*<\/clipPath>/)![0]);
	});

	test("has the logo's colors, and in the dark the black logo's", () => {
		const background = icon["fill-specializations"];
		expect([colorIn(background), colorIn(background, "dark")]).toEqual([square(logo), square(black)]);
		expect(colorIn(background)).toBe("#6b47c7");
		const blackFills = fills(drawing(black));
		// Two eyes, one layer.
		const dark = layers.flatMap((layer) => {
			const own = fills(layerFile(layer));
			return own.map((light) => colorIn(layer["fill-specializations"], "dark") ?? light);
		});
		expect(dark).toEqual(blackFills);
	});

	// macOS reads a tinted icon by its lightness: the logo's purple shadow and ground, lighter than the tinted background,
	// came out as a pale second ghost.
	test("tinted, has the black logo's shadow and ground", () => {
		for (const layer of layers) {
			const tinted = colorIn(layer["fill-specializations"], "tinted");
			if (["shadow", "ground"].includes(layer.name)) {
				expect(tinted).toBe(colorIn(layer["fill-specializations"], "dark"));
			} else expect(tinted).toBeUndefined();
		}
	});

	test("places the ghost as the mobile app's icon does: 0.8 of the logo's size, every group alike", () => {
		for (const group of icon.groups) expect(group.position).toEqual({ scale: 0.8, "translation-in-points": [0, 0] });
	});

	test("is for macOS, and holds the files it names and no others", () => {
		expect(icon["supported-platforms"]).toEqual({ squares: ["macOS"] });
		expect(readdirSync(join(ICON, "Assets")).sort()).toEqual(layers.map((layer) => layer["image-name"]).sort());
	});
});

describe("a bundle", () => {
	const PLIST = `<plist version="1.0">
<dict>
    <key>CFBundleIconFile</key>
    <string>AppIcon</string>
</dict>
</plist>`;
	/** A bundle as Electrobun leaves it for its hooks, in a folder of its own. */
	function inBundle(run: (app: string, dir: string) => void): void {
		const dir = mkdtempSync(join(tmpdir(), "duvet-icon-"));
		try {
			const app = join(dir, "Duvet-dev.app");
			mkdirSync(join(app, "Contents", "Resources"), { recursive: true });
			writeFileSync(join(app, "Contents", "Info.plist"), PLIST);
			run(app, dir);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	}

	test("gets the compiled icon, and its Info.plist the icon's name, beside the .icns's", () =>
		inBundle((app, dir) => {
			writeFileSync(join(dir, "compiled.car"), "a catalog");
			expect(addIcon(app, join(dir, "compiled.car"))).toBe(true);
			expect(read(app, "Contents", "Resources", "Assets.car")).toBe("a catalog");
			const plist = read(app, "Contents", "Info.plist");
			expect(plist).toBe(withIconName(PLIST));
			expect(plist).toContain("<key>CFBundleIconFile</key>\n    <string>AppIcon</string>");
			expect(plist).toContain("<key>CFBundleIconName</key>\n    <string>AppIcon</string>\n</dict>");
		}));

	test("stays as it was when the build compiled none", () =>
		inBundle((app, dir) => {
			expect(addIcon(app, join(dir, "compiled.car"))).toBe(false);
			expect(existsSync(join(app, "Contents", "Resources", "Assets.car"))).toBe(false);
			expect(read(app, "Contents", "Info.plist")).toBe(PLIST);
		}));

	test("written again, has the name once", () => {
		const twice = withIconName(
			withIconName(PLIST).replace("<string>AppIcon</string>\n</dict>", "<string>Old</string>\n</dict>"),
		);
		expect(twice).toBe(withIconName(PLIST));
		expect(() => withIconName("<plist/>")).toThrow("the Info.plist has no dict");
	});
});

describe("the build", () => {
	// Electrobun makes the AppIcon.icns of it, which macOS shows where there's no compiled icon.
	test("keeps the iconset for macOS, Windows and Linux", () => {
		expect(config.build.mac.icon).toBe("icon.iconset");
		expect(config.build.win.icon).toStartWith("icon.iconset/");
		expect(config.build.linux.icon).toStartWith("icon.iconset/");
	});

	test("tells an actool that reads a .icon by its Xcode's version", () => {
		const said = "/* com.apple.actool.version */\nbundle-version: 24765\nshort-bundle-version: 26.6\n";
		expect(actoolMajor(said)).toBe(26);
		expect(actoolMajor(said.replace("26.6", "16.4"))).toBe(16);
		expect(actoolMajor("")).toBeNull();
	});

	// Xcode 26 runs on macOS 15.6 too, where its actool mostly crashes on a .icon.
	test("stops on a failed actool from macOS 26 on, and goes on without the icon before it", () => {
		expect(compilesIcons("25.6.0")).toBe(true);
		expect(compilesIcons("27.0.0")).toBe(true);
		expect(compilesIcons("24.6.0")).toBe(false);
	});
});
