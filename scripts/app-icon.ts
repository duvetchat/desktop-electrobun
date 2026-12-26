// The macOS app icon in Liquid Glass (#373): AppIcon.icon, an Icon Composer document of the logo's own layers
// (src/mainview/src/lib/assets/icon.svg, and logo/app-icon-rounded.svg's colors in the dark), which macOS 26 lights and
// draws in light, dark and tinted. A flat icon like the iconset's it shrinks onto a plate of its own at small sizes, grey in
// light and black in dark, and recolors by itself for the Dock's dark and tinted icons.
//
// Xcode's actool compiles it into an asset catalog, Assets.car, before the build (scripts/build-native.ts), and each
// bundle, the app's and the self-extracting one, gets that file and the name of the icon in it, CFBundleIconName, between
// Electrobun writing its Info.plist and signing it (scripts/localize-bundle.ts). Electrobun 1.15.1 has no option for
// either. macOS before 26 goes by the name too, and shows the flat drawing of the icon that actool puts in the same catalog
// (seen on 15). The icon.iconset stays, as the AppIcon.icns Electrobun makes of it: a build without a compiled icon, on a Mac
// that can't compile a .icon, shows that one, and Windows and Linux take theirs from the same folder.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { release } from "node:os";
import { join } from "node:path";

/** The icon's name in the asset catalog, which is its document's: AppIcon.icon. */
export const ICON_NAME = "AppIcon";
const ICON = `${ICON_NAME}.icon`;

/** What actool writes, in the preBuild hook's own folder. */
const OUT_DIR = "native/macos/build/icon";
export const COMPILED_ICON = `${OUT_DIR}/Assets.car`;

/** The first Xcode whose actool reads a .icon. */
const FIRST_XCODE = 26;

/** The major version of the Xcode an actool is from, from what its --version says; null when it says none, as the command
 * line tools without Xcode, which have no actool. */
export function actoolMajor(output: string): number | null {
	const major = output.match(/short-bundle-version: (\d+)/)?.[1];
	return major ? Number(major) : null;
}

/** Whether the Mac with this Darwin should compile a .icon whenever its Xcode reads one: macOS 26 or later, Darwin 25. On
 * macOS 15 Xcode 26's actool mostly crashes on any .icon ("The tool closed the connection (AssetCatalogAgent-AssetRuntime)"). */
export function compilesIcons(darwin: string): boolean {
	return Number.parseInt(darwin, 10) >= 25;
}

/** Compiles the icon into COMPILED_ICON, and says so. On a Mac that can't, whose Xcode or macOS is from before 26, leaves no
 * file there and says why; on any other, a failure stops the build. */
export function compileIcon(): void {
	// One of an earlier build would go into this one.
	rmSync(OUT_DIR, { recursive: true, force: true });
	const without = "so the app has the icon.iconset's icon alone";
	const version = spawnSync("xcrun", ["actool", "--version", "--output-format", "human-readable-text"], {
		encoding: "utf8",
	});
	const major = version.status === 0 ? actoolMajor(version.stdout) : null;
	if (major === null || major < FIRST_XCODE) {
		const found = major === null ? "no actool" : `actool ${major}`;
		console.warn(`[icon] ${found}: ${ICON} takes Xcode ${FIRST_XCODE}'s, ${without}`);
		return;
	}
	mkdirSync(OUT_DIR, { recursive: true });
	const compiled = spawnSync(
		"xcrun",
		[
			"actool",
			ICON,
			...["--compile", OUT_DIR],
			...["--app-icon", ICON_NAME],
			"--include-all-app-icons",
			...["--platform", "macosx"],
			...["--target-device", "mac"],
			...["--minimum-deployment-target", "14.0"],
			...["--development-region", "en"],
			...["--enable-on-demand-resources", "NO"],
			...["--output-partial-info-plist", `${OUT_DIR}/partial.plist`],
			...["--output-format", "human-readable-text"],
			"--notices",
			"--warnings",
			"--errors",
		],
		{ stdio: "inherit" },
	);
	if (compiled.status !== 0 || !existsSync(COMPILED_ICON)) {
		const failed = `actool ${major} made no ${COMPILED_ICON} of ${ICON}`;
		if (compilesIcons(release())) throw new Error(failed);
		rmSync(OUT_DIR, { recursive: true, force: true });
		console.warn(`[icon] ${failed}: it takes macOS 26, ${without}`);
		return;
	}
	console.log(`[icon] compiled ${ICON} into ${COMPILED_ICON} (actool ${major})`);
}

/** The Info.plist, with the name of the bundle's icon in its Assets.car, in place of any already there. */
export function withIconName(plist: string): string {
	const without = plist.replace(/\s*<key>CFBundleIconName<\/key>\s*<string>[^<]*<\/string>/g, "");
	const end = without.lastIndexOf("</dict>");
	if (end === -1) throw new Error("the Info.plist has no dict");
	const keys = `    <key>CFBundleIconName</key>\n    <string>${ICON_NAME}</string>`;
	return `${without.slice(0, end).trimEnd()}\n${keys}\n${without.slice(end)}`;
}

/** Gives a bundle the compiled icon, beside its AppIcon.icns, and its Info.plist the icon's name; false, with nothing
 * changed, when the build compiled none. */
export function addIcon(app: string, compiled = COMPILED_ICON): boolean {
	if (!existsSync(compiled)) return false;
	copyFileSync(compiled, join(app, "Contents", "Resources", "Assets.car"));
	const plist = join(app, "Contents", "Info.plist");
	writeFileSync(plist, withIconName(readFileSync(plist, "utf8")));
	return true;
}
