// postBuild and postWrap hook (electrobun.config.ts → scripts): the words the system shows of the app, outside it, in
// each language a released build offers (#464; SHIPPED, src/mainview/src/lib/i18n/locale.ts), from its os_ messages
// (src/bun/i18n.ts).
//
// macOS: the first time the app uses the microphone or the camera, macOS asks, with the app's
// NSMicrophoneUsageDescription or NSCameraUsageDescription under its question, in the system's language: from the
// bundle's Contents/Resources/<language>.lproj/InfoPlist.strings when it has the language (CFBundleLocalizations lists
// them), else the Info.plist's own, English. This writes them all: Electrobun writes its own words there, as the
// config's entitlements are true (electrobun.config.ts: build.mac.entitlements).
// Electrobun 1.15.1 (node_modules/electrobun/src/cli/index.ts) writes the app's Info.plist (line 2092), copies the app's
// files in, runs postBuild (2901), then signs the bundle (3164), which seals what it holds. A canary or stable build then
// tars it, makes the self-extracting bundle the app is opened from, with the same Info.plist (3475), runs postWrap (3496)
// and signs that (3502). So each hook comes after its bundle's Info.plist, and before its signature.
//
// Linux: a launcher shows the app's desktop entry's Comment beside its name. Electrobun writes the bundle's
// <name>.desktop with English's (config.app.description, line 1996) before either hook; this adds each other language's
// Comment[<lang>] to it, and nix/package.nix's entry takes them from there.
//
// macOS, each bundle too: the Liquid Glass icon the preBuild hook compiled (#373, scripts/app-icon.ts).
//
// macOS, postBuild alone: the app's bundled Bun is signed ad hoc (signBunAdHoc, #618).
//
// Electrobun runs this with its own Bun, from the project root, for every target; it does nothing on Windows.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tIn, type BunMessageKey } from "../src/bun/i18n";
import { SHIPPED, type Locale } from "../src/mainview/src/lib/i18n/locale";
import { addIcon } from "./app-icon";

/** Each key of the Info.plist's that macOS shows in its permission prompts, and its message. */
export const USAGE_MESSAGES = {
	NSMicrophoneUsageDescription: "os_microphone_usage",
	NSCameraUsageDescription: "os_camera_usage",
} as const satisfies Record<string, BunMessageKey>;

/** A language as macOS names a bundle's languages: its tag, but Chinese by its script, as Xcode names them (zh-CN is
 * zh-Hans), which a system in Chinese of any region comes to. */
export const bundleLanguageOf = (locale: Locale) =>
	locale === "zh-CN" ? "zh-Hans" : locale === "zh-TW" ? "zh-Hant" : locale;

/** A language's folder in Resources (pt-BR.lproj, zh-Hans.lproj). */
export const lprojOf = (locale: Locale) => `${bundleLanguageOf(locale)}.lproj`;

/** Each usage description in a language. */
export function usageTexts(locale: Locale): Record<string, string> {
	return Object.fromEntries(Object.entries(USAGE_MESSAGES).map(([key, message]) => [key, tIn(locale, message)]));
}

/** A .strings file's quoted string: its backslashes, double quotes and line breaks escaped. */
const quoted = (text: string) => `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`;

/** An InfoPlist.strings file, in UTF-8: each key and its text. */
export function stringsFile(texts: Record<string, string>): string {
	return Object.entries(texts)
		.map(([key, text]) => `${quoted(key)} = ${quoted(text)};\n`)
		.join("");
}

/** A plist <string>'s text, its XML escaped. */
const xmlText = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The Info.plist, with the bundle's languages (CFBundleLocalizations), English, the language it's written in, as its
 * development region, the one macOS falls back to, and English's usage descriptions as its own, in place of the words
 * Electrobun makes of each entitlement (electrobun.config.ts: build.mac.entitlements). Each key already there is
 * replaced. */
export function withLocalizations(
	plist: string,
	locales: readonly Locale[],
	texts: Record<string, string> = usageTexts("en"),
): string {
	let without = plist
		.replace(/\s*<key>CFBundleLocalizations<\/key>\s*<array>[\s\S]*?<\/array>/g, "")
		.replace(/\s*<key>CFBundleDevelopmentRegion<\/key>\s*<string>[^<]*<\/string>/g, "");
	for (const key of Object.keys(texts)) {
		without = without.replace(new RegExp(`\\s*<key>${key}</key>\\s*<string>[^<]*</string>`, "g"), "");
	}
	const end = without.lastIndexOf("</dict>");
	if (end === -1) throw new Error("the Info.plist has no dict");
	const keys = [
		"    <key>CFBundleDevelopmentRegion</key>",
		"    <string>en</string>",
		"    <key>CFBundleLocalizations</key>",
		"    <array>",
		...locales.map((locale) => `        <string>${bundleLanguageOf(locale)}</string>`),
		"    </array>",
		...Object.entries(texts).flatMap(([key, text]) => [
			`    <key>${key}</key>`,
			`    <string>${xmlText(text)}</string>`,
		]),
	];
	return `${without.slice(0, end).trimEnd()}\n${keys.join("\n")}\n${without.slice(end)}`;
}

/** Gives a bundle its languages: the Info.plist's list, and each language's InfoPlist.strings. */
export function localizeBundle(app: string, locales: readonly Locale[]): void {
	const plist = join(app, "Contents", "Info.plist");
	writeFileSync(plist, withLocalizations(readFileSync(plist, "utf8"), locales));
	for (const locale of locales) {
		const dir = join(app, "Contents", "Resources", lprojOf(locale));
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, "InfoPlist.strings"), stringsFile(usageTexts(locale)));
	}
}

/** The bundled Bun, Contents/MacOS/bun, signed ad hoc; null for a bundle without one (#618). Bun ships it signed with
 * Bun's own Developer ID, and the Keychain trusts the app that made an item by its signature, so in a build Electrobun
 * signs nothing of (a dev build, the test channel's canary) any official Bun would read the keys the app keeps there,
 * asked nothing. Ad hoc, the signature names this Bun's own bytes alone. A build Electrobun signs gets Duvet's Developer
 * ID in its place, after this hook (electrobun.config.ts), and so does the release's, after it's built
 * (scripts/notarize-macos.ts). */
export function signBunAdHoc(app: string): string | null {
	const bun = join(app, "Contents", "MacOS", "bun");
	if (!existsSync(bun)) return null;
	const signed = spawnSync("codesign", ["--force", "--sign", "-", bun], { stdio: "inherit" });
	if (signed.status !== 0) throw new Error(`codesign couldn't sign ${bun} ad hoc`);
	return bun;
}

/** The desktop entry's comment, which Linux launchers show beside the app's name. */
export const DESKTOP_COMMENT = "os_desktop_comment" satisfies BunMessageKey;

/** A language as a desktop entry's localized keys name it, lang_COUNTRY (pt-BR is pt_BR). */
export const desktopLocaleOf = (locale: Locale) => locale.replace("-", "_");

/** A desktop entry's string value: backslashes, line breaks and tabs escaped, as the Desktop Entry spec reads them. */
export const desktopValue = (text: string) =>
	text.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t");

/** A desktop entry with the comment in each language but English, whose is its own Comment, right after it. Any
 * Comment[…] already there is replaced. */
export function withDesktopComments(entry: string, locales: readonly Locale[]): string {
	const lines = entry.split("\n").filter((line) => !/^Comment\[[^\]]*\]=/.test(line));
	const at = lines.findIndex((line) => line.startsWith("Comment="));
	if (at === -1) throw new Error("the desktop entry has no Comment");
	const comments = locales
		.filter((locale) => locale !== "en")
		.map((locale) => `Comment[${desktopLocaleOf(locale)}]=${desktopValue(tIn(locale, DESKTOP_COMMENT))}`);
	lines.splice(at + 1, 0, ...comments);
	return lines.join("\n");
}

/** Gives a Linux bundle's desktop entry, the one .desktop in it, its comment in each language. */
export function localizeDesktopEntry(bundle: string, locales: readonly Locale[]): string {
	const entries = readdirSync(bundle).filter((name) => name.endsWith(".desktop"));
	if (entries.length !== 1) throw new Error(`expected one .desktop in ${bundle}, found ${entries.length}`);
	const path = join(bundle, entries[0] ?? "");
	writeFileSync(path, withDesktopComments(readFileSync(path, "utf8"), locales));
	return path;
}

/** The bundle a hook is for: the self-extracting one in postWrap, else the app's in the build folder: on macOS the one
 * .app there, on Linux the folder named after the app (ELECTROBUN_APP_NAME). */
export function bundleOf(env: Record<string, string | undefined>): string {
	if (env.ELECTROBUN_WRAPPER_BUNDLE_PATH) return env.ELECTROBUN_WRAPPER_BUNDLE_PATH;
	const dir = env.ELECTROBUN_BUILD_DIR;
	if (!dir) throw new Error("no ELECTROBUN_BUILD_DIR");
	if (env.ELECTROBUN_OS === "linux") {
		if (!env.ELECTROBUN_APP_NAME) throw new Error("no ELECTROBUN_APP_NAME");
		return join(dir, env.ELECTROBUN_APP_NAME);
	}
	const apps = readdirSync(dir).filter((name) => name.endsWith(".app"));
	if (apps.length !== 1) throw new Error(`expected one .app in ${dir}, found ${apps.length}`);
	return join(dir, apps[0] ?? "");
}

if (import.meta.main) {
	const os = process.env.ELECTROBUN_OS;
	if (os === "macos") {
		const app = bundleOf(process.env);
		localizeBundle(app, SHIPPED);
		const icon = addIcon(app);
		// A malformed Info.plist would make an app macOS won't open: the build stops here instead.
		if (process.platform === "darwin") {
			const lint = spawnSync("plutil", ["-lint", join(app, "Contents", "Info.plist")], { stdio: "inherit" });
			if (lint.status !== 0) process.exit(lint.status ?? 1);
		}
		console.log(`[languages] ${app}: ${SHIPPED.join(", ")}`);
		console.log(`[icon] ${app}: ${icon ? "AppIcon.icon's" : "icon.iconset's alone"}`);
		// The self-extracting bundle of postWrap runs no Bun.
		const bun = process.platform === "darwin" && !process.env.ELECTROBUN_WRAPPER_BUNDLE_PATH && signBunAdHoc(app);
		if (bun) console.log(`[signature] ${bun}: ad hoc`);
	} else if (os === "linux") {
		const entry = localizeDesktopEntry(bundleOf(process.env), SHIPPED);
		console.log(`[languages] ${entry}: ${SHIPPED.join(", ")}`);
	} else {
		console.log(`[languages] ${os ?? "no target"}: nothing to do`);
	}
}
