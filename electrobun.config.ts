// @ts-nocheck
import type { ElectrobunConfig } from "electrobun";

import pkg from "./package.json";
import { coreLibraryCopy } from "./src/bun/e2e/library";
import { appName } from "./src/bun/updates";
import en from "./src/mainview/messages/en.json";
import { secondWindowCopyRules } from "./src/mainview/src/lib/app-windows";

// Electrobun's Bun API (electrobun/bun) imports three.js and Babylon.js onto its default export, which the app never uses:
// bundled, they took about 200 ms of every start before the window opened (#283). The Bun bundle gets empty modules.
const noUnusedEngines = {
	name: "no-unused-engines",
	setup(build) {
		build.onResolve({ filter: /^(three|@babylonjs\/core)$/ }, (args) => ({ path: args.path, namespace: "unused" }));
		build.onLoad({ filter: /.*/, namespace: "unused" }, () => ({ contents: "export {};", loader: "js" }));
	},
};

// A Linux build's tar, the one its installer unpacks, is written by the system's tar: GNU tar, which names a path over
// 100 characters with a long-name entry that Electrobun 1.15.1's self-extractor refuses (TarUnsupportedFileType), so
// the installer installed nothing (#590). The CLI loads this file in its own process and runs tar with its environment,
// and GNU tar takes options from TAR_OPTIONS: PAX names long paths as the extractor reads them, as Windows' tar does.
if (process.platform === "linux") process.env.TAR_OPTIONS = `${process.env.TAR_OPTIONS ?? ""} --format=pax`.trim();

// The channel being built, which the CLI reads from its own arguments as this file is loaded (--env=canary): dev
// without one, as `electrobun dev` runs.
const channel = process.argv.find((arg) => arg.startsWith("--env="))?.slice("--env=".length) ?? "dev";

export default {
	app: {
		// The bundle (`Duvet-<channel>`), the installer and the installer's shortcuts are named after it: a canary built on
		// Windows or Linux is Duvet Canary (`DuvetCanary-canary`), so installing it leaves stable's shortcuts alone (#653,
		// src/bun/updates.ts's appName). The install folder and the app's data go by the identifier and the channel, and
		// the uninstall key by the identifier, so the name moves none of them.
		name: appName(channel),
		version: pkg.version,
		identifier: "com.duvet.desktop",
		// The Linux desktop entry's Comment, which launchers show beside the app's name: English's os_ message (#464), the
		// words nix/package.nix's entry had (was Electrobun's default, "Duvet application", on the shortcut its Linux
		// installer copies to the Desktop); each other language's is added by scripts.postBuild, and nix/package.nix's
		// entry takes them all from there.
		description: en.os_desktop_comment,
	},
	build: {
		bun: {
			entrypoint: "src/bun/index.ts",
			plugins: [noUnusedEngines],
		},
		mac: {
			// The icon of a build on a Mac that can't compile AppIcon.icon, the Liquid Glass one (#373), which the hooks
			// below compile and put into each bundle beside this one (scripts/app-icon.ts).
			icon: "icon.iconset",
			// A stable or canary build signs every binary with the Developer ID given (ELECTROBUN_DEVELOPER_ID) and the
			// hardened runtime, then Apple notarizes it, its self-extracting bundle and its .dmg when its account is given
			// too, each stapled (#619). The release workflow's macOS build is given neither: macos-notarize signs and
			// notarizes it after it's built, as these would (scripts/notarize-macos.ts, #738). Without them it signs
			// nothing, as a dev build never does, and its bundled Bun is signed ad hoc instead, so the keys it keeps in the
			// Keychain are its own (scripts/localize-bundle.ts, #618).
			codesign: Boolean(process.env.ELECTROBUN_DEVELOPER_ID),
			notarize: Boolean(
				process.env.ELECTROBUN_DEVELOPER_ID &&
				process.env.ELECTROBUN_APPLEID &&
				process.env.ELECTROBUN_APPLEIDPASS &&
				process.env.ELECTROBUN_TEAMID,
			),
			// The microphone and the camera, which macOS asks for before the app uses them. A signed build runs under the
			// hardened runtime, which reads each as a Boolean, and Electrobun signs an entitlement's value as it's given
			// (#619): true, so it isn't refused without a question. Electrobun writes a usage description into Info.plist
			// for each (audio-input as NSMicrophoneUsageDescription, camera as NSCameraUsageDescription), without which
			// the app can't open either, in words of its own: scripts.postBuild puts English's os_ messages there, and
			// each other language's in its InfoPlist.strings (#464). Screen sharing needs no entry: macOS asks for
			// Screen Recording itself.
			entitlements: {
				"com.apple.security.device.audio-input": true,
				"com.apple.security.device.camera": true,
			},
		},
		win: {
			icon: "icon.iconset/icon.ico",
		},
		linux: {
			icon: "icon.iconset/icon_256x256.png",
			bundleCEF: true,
		},
		// No `locales` (#464): in Electrobun 1.15.1 it trims the ICU data of Bun's own Intl on Windows and Linux
		// (trimICUData in its CLI), not CEF's locale packs (locales/*.pak), which ship whole whatever it says; and Bun
		// formats its words in each of the app's languages (src/bun/i18n.ts).
		copy: {
			"src/mainview/build/_app": "views/mainview/_app",
			"src/mainview/build/sounds": "views/mainview/sounds",
			"src/mainview/build/badges": "views/mainview/badges",
			"src/mainview/build/rnnoise-worklet-processor.js": "views/mainview/rnnoise-worklet-processor.js",
			// The Licenses page's notices, which the page's build writes from what it ships (#628,
			// src/mainview/third-party-notices.ts), and the page fetches beside the pages.
			"src/mainview/build/licenses.json": "views/mainview/licenses.json",

			"src/mainview/build/app.html": "views/mainview/app.html",
			"src/mainview/build/index.html": "views/mainview/index.html",

			"src/mainview/build/sign-in.html": "views/mainview/sign-in.html",
			"src/mainview/build/sign-up.html": "views/mainview/sign-up.html",
			"src/mainview/build/forgot-password.html": "views/mainview/forgot-password.html",
			"src/mainview/build/verify.html": "views/mainview/verify.html",
			"src/mainview/build/reset-password.html": "views/mainview/reset-password.html",
			"src/mainview/build/change-email.html": "views/mainview/change-email.html",
			"src/mainview/build/invite.html": "views/mainview/invite.html",
			"src/mainview/build/licenses.html": "views/mainview/licenses.html",

			// The pages of the app's other windows (the media controls' pop-out, Settings): one rule each, from their one
			// list (src/mainview/src/lib/app-windows.ts). Without its rule a page loads in the dev build and answers 404 in
			// the packaged app (#357, docs/redesign/PLATFORM.md §3); src/bun/pages.test.ts checks every page has one.
			...secondWindowCopyRules(),

			// The app's own macOS libraries, which it loads from Resources/app/native/: the Liquid Glass behind the main
			// window (#374, src/bun/liquid-glass.ts), the traffic lights' place in the title line (#406,
			// src/bun/window-buttons.ts) and the recovery key's Copy (src/bun/secret-clipboard.ts). scripts.preBuild
			// compiles them before every build; on Windows and Linux it writes empty placeholders there, which the app
			// never loads.
			"native/macos/build/libLiquidGlass.dylib": "native/libLiquidGlass.dylib",
			"native/macos/build/libWindowButtons.dylib": "native/libWindowButtons.dylib",
			"native/macos/build/libPasteboard.dylib": "native/libPasteboard.dylib",

			// The end-to-end encryption core, which the app also loads from Resources/app/native/ (src/bun/e2e/library.ts):
			// a Windows x64 build carries its DLL, a Linux x64 one its shared object, and a macOS arm64 one its dylib, from
			// the preBuild hook's signed copy; an Intel Mac's none, where the core is unsupported. Electrobun builds for the
			// system it runs on.
			...coreLibraryCopy(),
		},
		// Those libraries are the preBuild hook's output, not sources to rebuild on.
		watchIgnore: ["dist/**", "native/macos/build/**"],
	},
	scripts: {
		// Builds the sources in native/macos for the build's target, and the Liquid Glass icon (scripts/build-native.ts),
		// before the copy step.
		preBuild: "scripts/build-native.ts",
		// macOS's permission prompts in each language the app ships (#464): its InfoPlist.strings and the Info.plist's
		// CFBundleLocalizations, written into the app's bundle, then into the self-extracting one a release is opened
		// from, each after Electrobun writes its Info.plist and before it signs it (scripts/localize-bundle.ts). The Liquid
		// Glass icon goes into each with them (#373, scripts/app-icon.ts).
		postBuild: "scripts/localize-bundle.ts",
		postWrap: "scripts/localize-bundle.ts",
	},
	runtime: {
		dragRegions: true,
	},
	// Where the app's updates come from (#456, src/bun/updates.ts): the rolling desktop-stable release of the public
	// duvetchat/releases, which the release workflow fills. No patches: the app downloads each version whole, as it
	// verifies only a whole build's tar.
	release: {
		baseUrl: "https://github.com/duvetchat/releases/releases/download/desktop-stable",
		generatePatch: false,
	},
} satisfies ElectrobunConfig;
