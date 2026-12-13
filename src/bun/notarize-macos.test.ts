import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import config from "../../electrobun.config";
import { getDmgVolumeName } from "../../node_modules/electrobun/dist/api/shared/naming";
import {
	codeIn,
	ELECTROBUN_ENTITLEMENTS,
	entitlementsPlist,
	notarization,
	notarizeBuild,
	SELF_EXTRACTING_BUNDLE,
	signingCalls,
	volumeName,
} from "../../scripts/notarize-macos";
import { appName, platformPrefix, updateTarball } from "./updates";

// The macOS build signed and notarized after it's built, in a job that installs nothing (#738,
// scripts/notarize-macos.ts): what it signs, in which order, with what, and how it reads Apple's answer. Only a release
// with Apple's account notarizes; on CI's macOS runner the calls sign a bundle ad hoc, which codesign then verifies.

const ROOT = join(import.meta.dir, "..", "..");
// Every folder the tests make, gone after them.
const SCRATCH = mkdtempSync(join(tmpdir(), "notarize-macos-"));
afterAll(() => rmSync(SCRATCH, { recursive: true, force: true }));

// A Mach-O file's first bytes, which is all the walk reads: a 64-bit one, and a universal one.
const MACH_O = new Uint8Array([0xcf, 0xfa, 0xed, 0xfe, 0x0c, 0x00, 0x00, 0x01]);
const UNIVERSAL = new Uint8Array([0xca, 0xfe, 0xba, 0xbe, 0x00, 0x00, 0x00, 0x02]);

// The Info.plist's keys codesign reads of a bundle, as Electrobun writes them.
const PLIST = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleExecutable</key>
    <string>launcher</string>
    <key>CFBundleIdentifier</key>
    <string>com.duvet.desktop</string>
    <key>CFBundleName</key>
    <string>Duvet</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
</dict>
</plist>`;

/** Duvet.app in a folder of its own, with these files. */
function bundleOf(files: Record<string, Uint8Array | string>): string {
	const app = join(mkdtempSync(join(SCRATCH, "bundle-")), "Duvet.app");
	for (const [path, content] of Object.entries(files)) {
		mkdirSync(dirname(join(app, path)), { recursive: true });
		writeFileSync(join(app, path), content);
	}
	return app;
}

/** A folder of these files and symbolic links ({link: target}), made into a tar of its one bundle. */
function tarOf(bundle: string, files: Record<string, Uint8Array | string | { link: string }>): Uint8Array {
	const dir = mkdtempSync(join(SCRATCH, "tar-"));
	for (const [path, content] of Object.entries(files)) {
		const file = join(dir, bundle, path);
		mkdirSync(dirname(file), { recursive: true });
		if (typeof content === "object" && "link" in content) symlinkSync(content.link, file);
		else writeFileSync(file, content);
	}
	const made = spawnSync("tar", ["-cf", "-", bundle], { cwd: dir, maxBuffer: 64 * 1024 * 1024 });
	if (made.status !== 0) throw new Error(`tar failed: ${made.stderr}`);
	return new Uint8Array(made.stdout);
}

/** A macOS canary's artifacts as its build hands them on, its update named `hash`: the app's tarball, and its
 *  self-extracting bundle with `extra` over its own files. */
function handedOn(hash: string, extra: Record<string, Uint8Array | string | { link: string }> = {}): string {
	const artifacts = mkdtempSync(join(SCRATCH, "artifacts-"));
	const prefix = platformPrefix("canary", "darwin");
	const tarball = updateTarball("canary", "darwin");
	const app = "Duvet-canary.app";
	writeFileSync(join(artifacts, `${prefix}-update.json`), JSON.stringify({ version: "1.2.15", hash }));
	const own = { "Contents/MacOS/launcher": MACH_O, "Contents/Resources/version.json": JSON.stringify({ hash }) };
	writeFileSync(join(artifacts, tarball), Bun.zstdCompressSync(tarOf(app, own)));
	writeFileSync(join(artifacts, tarball.replace(/\.app\.tar\.zst$/, ".dmg")), "");
	const selfExtracting = {
		"Contents/MacOS/launcher": MACH_O,
		"Contents/Resources/metadata.json": JSON.stringify({ hash }),
		[`Contents/Resources/${hash}.tar.zst`]: "zstd",
		...extra,
	};
	writeFileSync(join(artifacts, SELF_EXTRACTING_BUNDLE), tarOf(app, selfExtracting));
	return artifacts;
}

/** Electrobun's build of Duvet, as far as signing reads it. */
const ELECTROBUN_BUNDLE = {
	"Contents/Info.plist": PLIST,
	"Contents/MacOS/launcher": MACH_O,
	"Contents/MacOS/bun": MACH_O,
	"Contents/MacOS/libNativeWrapper.dylib": MACH_O,
	"Contents/MacOS/zig-zstd": MACH_O,
	"Contents/Resources/version.json": "{}",
	"Contents/Resources/app/bun/index.js": "console.log('Duvet');",
	"Contents/Resources/app/native/libLiquidGlass.dylib": MACH_O,
	"Contents/Resources/app/native/libduvet_e2e_ffi.dylib": UNIVERSAL,
};

describe("macOS's signing, after the build", () => {
	test("Electrobun's entitlements and the config's, in the file Electrobun signs with", async () => {
		// Electrobun 1.15.1's own (its CLI's defaultConfig), which getConfig adds the config's to.
		const cli = await Bun.file(join(ROOT, "node_modules/electrobun/src/cli/index.ts")).text();
		const defaults = cli.slice(cli.indexOf("const defaultConfig = {")).match(/entitlements: \{([^}]*)\}/)?.[1] ?? "";
		const own = Object.fromEntries(
			[...defaults.matchAll(/"([^"]+)":\s*(true|false)/g)].map(([, key, value]) => [key, value === "true"]),
		);
		expect(Object.keys(own).length).toBeGreaterThan(0);
		expect(ELECTROBUN_ENTITLEMENTS).toEqual(own);
		// Its buildEntitlementsFile's text.
		expect(entitlementsPlist(config.build.mac.entitlements)).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>com.apple.security.cs.allow-jit</key>
<true/>
<key>com.apple.security.cs.allow-unsigned-executable-memory</key>
<true/>
<key>com.apple.security.cs.disable-library-validation</key>
<true/>
<key>com.apple.security.device.audio-input</key>
<true/>
<key>com.apple.security.device.camera</key>
<true/>
</dict>
</plist>
`);
		expect(() => entitlementsPlist({ "com.apple.security.application-groups": ["group"] })).toThrow("true or false");
	});

	test("the .dmg's volume is named as Electrobun names it", () => {
		for (const channel of ["stable", "canary"]) {
			expect(volumeName(channel)).toBe(getDmgVolumeName(appName(channel, "darwin"), channel));
		}
		expect(volumeName("stable")).toBe("Duvet");
		expect(volumeName("canary")).toBe("Duvet-canary");
	});

	test("a bundle is signed inside out: the libraries, then Contents/MacOS's binaries, then the bundle", () => {
		const app = bundleOf(ELECTROBUN_BUNDLE);
		mkdirSync(join(app, "Contents", "Frameworks"));
		const signed = ["--force", "--timestamp", "--options", "runtime"];
		const binary = (name: string, identifier: string) => [
			...signed,
			"--identifier",
			identifier,
			"--entitlements",
			"entitlements.plist",
			"--sign",
			"IDENTITY",
			join(app, "Contents", "MacOS", name),
		];
		expect(signingCalls(app, "IDENTITY", "entitlements.plist")).toEqual([
			// As scripts/build-native.ts signs them, in a build Electrobun signs.
			[...signed, "--sign", "IDENTITY", join(app, "Contents/Resources/app/native/libLiquidGlass.dylib")],
			[...signed, "--sign", "IDENTITY", join(app, "Contents/Resources/app/native/libduvet_e2e_ffi.dylib")],
			// As Electrobun's codesignAppBundle signs Contents/MacOS's, its main executable aside.
			binary("bun", "bun"),
			binary("libNativeWrapper.dylib", "libNativeWrapper"),
			binary("zig-zstd", "zig-zstd"),
			// The bundle signs its main executable, launcher, as Electrobun's last call does.
			[...signed, "--entitlements", "entitlements.plist", "--sign", "IDENTITY", app],
		]);
		// The self-extracting bundle has its launcher alone.
		const selfExtracting = bundleOf({ "Contents/MacOS/launcher": MACH_O, "Contents/Resources/x.tar.zst": "zstd" });
		expect(codeIn(selfExtracting)).toEqual({ executables: [], libraries: [] });
	});

	test("it refuses a bundle it can't sign as Electrobun would", () => {
		const linked = bundleOf(ELECTROBUN_BUNDLE);
		symlinkSync("bun", join(linked, "Contents/MacOS/bun-again"));
		expect(() => codeIn(linked)).toThrow("isn't a file or a folder");
		const nested = bundleOf({ ...ELECTROBUN_BUNDLE, "Contents/Frameworks/Some.framework/Some": MACH_O });
		expect(() => codeIn(nested)).toThrow("a bundle inside the bundle");
		const { "Contents/MacOS/launcher": _, ...noLauncher } = ELECTROBUN_BUNDLE;
		expect(() => codeIn(bundleOf(noLauncher))).toThrow("has no launcher");
		expect(() => codeIn(bundleOf({ ...noLauncher, "Contents/MacOS/launcher": "#!/bin/sh" }))).toThrow(
			"has no launcher",
		);
	});

	// What it takes came from a job that ran every dependency's install scripts (#738), and macos-sign publishes every
	// file of the platform's prefix.
	test("it takes the build's own files alone, before it signs anything", () => {
		const prefix = platformPrefix("canary", "darwin");
		const tarball = updateTarball("canary", "darwin");
		const build = (hash: string, ...more: string[]) => {
			const artifacts = mkdtempSync(join(SCRATCH, "artifacts-"));
			writeFileSync(join(artifacts, `${prefix}-update.json`), JSON.stringify({ version: "1.2.15", hash }));
			const dmg = tarball.replace(/\.app\.tar\.zst$/, ".dmg");
			for (const name of [tarball, dmg, SELF_EXTRACTING_BUNDLE, ...more]) writeFileSync(join(artifacts, name), "");
			return artifacts;
		};
		expect(() => notarizeBuild(build("../../x"), "canary", undefined, undefined)).toThrow("names no hash");
		expect(() => notarizeBuild(build("1abc", `${prefix}-Duvet-canary.zip`), "canary", undefined, undefined)).toThrow(
			"artifacts/ holds",
		);
		expect(() => notarizeBuild(build("1abc", "stray"), "canary", undefined, undefined)).toThrow("artifacts/ holds");
	});

	test("Apple's answer: only Accepted is notarized", () => {
		const id = "2efe2717-52ef-43a5-96dc-0797e4ca1041";
		expect(notarization(JSON.stringify({ id, message: "Processing complete", status: "Accepted" }))).toEqual({
			id,
			status: "Accepted",
			accepted: true,
		});
		for (const status of ["Invalid", "Rejected", "In Progress"]) {
			expect(notarization(JSON.stringify({ id, status })).accepted).toBe(false);
		}
		expect(() => notarization("Error: HTTP status code: 401. Invalid credentials.")).toThrow("no submission");
		expect(() => notarization(JSON.stringify({ message: "Unable to upload" }))).toThrow("no submission");
		expect(() => notarization("null")).toThrow("no submission");
	});

	// It handles what a job that ran every dependency's install scripts made (#738).
	test("it runs Xcode's tools and the system's, and nothing of the build's", async () => {
		const source = await Bun.file(join(ROOT, "scripts/notarize-macos.ts")).text();
		const tools = new Set<string>();
		// Every call names its tool as it's written, but run's own spawnSync, which passes on what run was given.
		for (const [call, first] of source.matchAll(/(?<!function )\b(?:run|spawnSync)\(\s*([^,)\s]+)/g)) {
			if (call.startsWith("spawnSync(") && first === "command") continue;
			const tool = /^"([^"]+)"$/.exec(first ?? "")?.[1];
			if (!tool) throw new Error(`${call}: not a tool named as it's written`);
			tools.add(tool);
		}
		expect([...tools].sort()).toEqual(["codesign", "ditto", "hdiutil", "tar", "xcrun"]);
		// Nothing else starts a process or loads code.
		expect(source).toContain('import { spawnSync, type SpawnSyncOptions } from "node:child_process";');
		for (const way of ["Bun.spawn", "Bun.$", "bun:ffi", "import(", "require("]) expect(source).not.toContain(way);
	});

	// A tar the build handed on is read only once it holds nothing but folders and files (#738's review): through a
	// symbolic link, the payload's write would have landed outside the job's folder.
	test("a symbolic link the build put in a tar is refused before anything is written through it", () => {
		const hash = "abc123";
		const target = join(mkdtempSync(join(SCRATCH, "target-")), "keychain-db");
		writeFileSync(target, "untouched");
		const artifacts = handedOn(hash, { [`Contents/Resources/${hash}.tar.zst`]: { link: target } });
		expect(() => notarizeBuild(artifacts, "canary", undefined, undefined)).toThrow("isn't a file or a folder");
		expect(readFileSync(target, "utf8")).toBe("untouched");
	});

	test("the self-extracting bundle must open the payload update.json names, and no other", () => {
		const other = handedOn("abc123", { "Contents/Resources/metadata.json": JSON.stringify({ hash: "other" }) });
		expect(() => notarizeBuild(other, "canary", undefined, undefined)).toThrow("doesn't open abc123.tar.zst alone");
		const two = handedOn("abc123", { "Contents/Resources/zzz.tar.zst": "zstd" });
		expect(() => notarizeBuild(two, "canary", undefined, undefined)).toThrow("doesn't open abc123.tar.zst alone");
	});

	// Only a signed and notarized build reaches desktop-stable (PLAN-E2E-PLATAFORMAS.md), whatever system runs it.
	test("a stable build without the Developer ID and Apple's account is refused, and only stable or canary is taken", () => {
		const script = join(ROOT, "scripts/notarize-macos.ts");
		const run = (channel: string, env: Record<string, string> = {}) =>
			Bun.spawnSync([process.execPath, "--no-install", script, channel], {
				env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", ...env },
			});
		const identity = { ELECTROBUN_DEVELOPER_ID: "0123456789ABCDEF0123456789ABCDEF01234567" };
		const apple = { ELECTROBUN_APPLEID: "a@example.com", ELECTROBUN_APPLEIDPASS: "x", ELECTROBUN_TEAMID: "TEAM123456" };
		for (const env of [{}, identity, apple, { ...identity, ...apple, ELECTROBUN_TEAMID: "" }]) {
			const refused = run("stable", env);
			expect(refused.exitCode).not.toBe(0);
			expect(refused.stderr.toString()).toContain("a stable build is signed and notarized, or not made");
		}
		const other = run("dev");
		expect(other.exitCode).not.toBe(0);
		expect(other.stderr.toString()).toContain("usage: notarize-macos.ts stable|canary");
	});
});

// The calls, run: CI's macOS job signs a bundle of real binaries with them, ad hoc, which needs no certificate.
describe.skipIf(process.platform !== "darwin")("macOS's signing, on macOS", () => {
	test("codesign takes each call, and verifies the bundle they sign, with Electrobun's identifiers and entitlements", () => {
		const app = bundleOf({ "Contents/Info.plist": PLIST });
		const compile = (path: string, source: string, ...flags: string[]) => {
			mkdirSync(dirname(join(app, path)), { recursive: true });
			const built = spawnSync("xcrun", ["clang", "-x", "c", "-", "-o", join(app, path), ...flags], { input: source });
			expect(built.status).toBe(0);
		};
		compile("Contents/MacOS/launcher", "int main(void) { return 0; }");
		compile("Contents/MacOS/bun", "int main(void) { return 0; }");
		compile("Contents/MacOS/libNativeWrapper.dylib", "int wrapper(void) { return 1; }", "-dynamiclib");
		compile("Contents/Resources/app/native/libPasteboard.dylib", "int pasteboard(void) { return 2; }", "-dynamiclib");
		const entitlements = join(dirname(app), "entitlements.plist");
		writeFileSync(entitlements, entitlementsPlist(config.build.mac.entitlements));

		// An ad hoc signature takes no timestamp; the release's takes Apple's.
		for (const call of signingCalls(app, "-", entitlements)) {
			const signed = spawnSync(
				"codesign",
				call.map((arg) => (arg === "--timestamp" ? "--timestamp=none" : arg)),
				{ encoding: "utf8" },
			);
			expect({ call: call.at(-1), status: signed.status, stderr: signed.stderr }).toEqual({
				call: call.at(-1),
				status: 0,
				stderr: expect.any(String),
			});
		}
		const verified = spawnSync("codesign", ["--verify", "--strict", "--deep", "--verbose=2", app], {
			encoding: "utf8",
		});
		expect({ status: verified.status, stderr: verified.stderr }).toEqual({ status: 0, stderr: expect.any(String) });
		const about = (path: string) => spawnSync("codesign", ["-dv", join(app, path)], { encoding: "utf8" }).stderr;
		expect(about("")).toContain("Identifier=com.duvet.desktop\n");
		expect(about("Contents/MacOS/bun")).toContain("Identifier=bun\n");
		expect(about("Contents/MacOS/libNativeWrapper.dylib")).toContain("Identifier=libNativeWrapper\n");
		for (const path of ["", "Contents/MacOS/bun", "Contents/Resources/app/native/libPasteboard.dylib"]) {
			expect(about(path)).toMatch(/flags=0x\w+\([^)]*runtime[^)]*\)/);
		}
		const granted = spawnSync("codesign", ["-d", "--entitlements", "-", app], { encoding: "utf8" });
		for (const key of Object.keys({ ...ELECTROBUN_ENTITLEMENTS, ...config.build.mac.entitlements })) {
			expect(granted.stdout + granted.stderr).toContain(key);
		}
		// Real compilers and codesign on a shared runner: 1 s most runs, past Bun's 5 s on a slow one (#831).
	}, 60_000);
});
