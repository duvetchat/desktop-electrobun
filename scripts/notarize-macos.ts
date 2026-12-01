// macos-notarize's script (#738), which test-channel-macos runs too, with `bun --no-install`: the macOS build, which its
// job made with no Apple secret, signed with Duvet's Developer ID under the hardened runtime, notarized and stapled,
// and the release's files made again from it. Electrobun 1.15.1 signs as it builds (its CLI's codesignAppBundle and
// notarizeAndStaple, at the points scripts/localize-bundle.ts names), so Apple's secrets would reach the job whose
// `bun install` runs every dependency's install scripts. The bundle's hash, which update.json and the tar's
// Resources/version.json name, is taken before Electrobun signs anything, so signing after the build changes neither.
//
// It takes artifacts/ as the build job hands it on:
//   - <prefix>-update.json, whose hash names the self-extracting bundle's payload. It stays as it is.
//   - <prefix>-<app>.app.tar.zst, the app: signed (its code inside out, then the bundle), notarized and stapled, then
//     tarred and compressed again in its place, as Electrobun does (the system's tar, zstd at its level).
//   - self-extracting-bundle.tar: Electrobun's bundle the .dmg holds, from the build folder (a tar keeps its launcher
//     executable). Its Resources/<hash>.tar.zst becomes the signed app's, then it's signed, notarized and stapled. It
//     has no platform prefix, so nothing publishes it, and this removes it.
//   - <prefix>-<app>.dmg: made again from that bundle, as Electrobun makes it, then signed, notarized and stapled.
// Without a Developer ID (ELECTROBUN_DEVELOPER_ID) it signs nothing and makes the same files, as the test channel's
// macOS canary does; with one and no Apple account (ELECTROBUN_APPLEID, ELECTROBUN_APPLEIDPASS, ELECTROBUN_TEAMID) it
// notarizes nothing. A stable build takes both. Those are the variables Electrobun's own signing reads
// (electrobun.config.ts).
//
// It runs Xcode's tools (codesign, notarytool, stapler), ditto, hdiutil and the system's tar, and nothing of the
// build's: what it handles came from a job that ran every dependency's install scripts.
import { spawnSync, type SpawnSyncOptions } from "node:child_process";
import {
	closeSync,
	copyFileSync,
	existsSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	openSync,
	readdirSync,
	readFileSync,
	readSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import config from "../electrobun.config";
import { appName, platformPrefix, updateTarball } from "../src/bun/updates";

/** Electrobun 1.15.1's own entitlements, which a config's are added to (its CLI's defaultConfig and getConfig): Bun's
 *  JIT and executable memory under the hardened runtime, and libraries another team signed. */
export const ELECTROBUN_ENTITLEMENTS: Record<string, boolean> = {
	"com.apple.security.cs.allow-jit": true,
	"com.apple.security.cs.allow-unsigned-executable-memory": true,
	"com.apple.security.cs.disable-library-validation": true,
};

/** The entitlements file Electrobun signs with (its CLI's buildEntitlementsFile): its own, then the config's. */
export function entitlementsPlist(entitlements: Record<string, unknown>): string {
	const keys = Object.entries({ ...ELECTROBUN_ENTITLEMENTS, ...entitlements }).map(([key, value]) => {
		// shortcut: Booleans alone, as the config has; a string or an array goes as Electrobun's getEntitlementValue
		// writes it, once the config takes one.
		if (typeof value !== "boolean") throw new Error(`the entitlement ${key} isn't true or false`);
		return `<key>${key}</key>\n<${value}/>`;
	});
	return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    ${keys.join("\n")}
</dict>
</plist>
`;
}

/** The .dmg's volume, as Electrobun names it (its shared/naming.ts's getDmgVolumeName). */
export function volumeName(channel: string): string {
	const name = appName(channel, "darwin")
		.replace(/[^a-zA-Z0-9 ]/g, "")
		.trim();
	return channel === "stable" ? name : `${name}-${channel}`;
}

/** The self-extracting bundle as its build job hands it on, in artifacts/. */
export const SELF_EXTRACTING_BUNDLE = "self-extracting-bundle.tar";

/** The main executable of Electrobun's bundles (their Info.plist's CFBundleExecutable), which signing the bundle signs. */
const MAIN = "launcher";

/** Mach-O's magic numbers: thin and universal, 32 and 64 bits, either byte order. */
const MACH_O = new Set([
	0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe, 0xbebafeca, 0xcafebabf, 0xbfbafeca,
]);

function isMachO(file: string): boolean {
	const head = Buffer.alloc(4);
	const fd = openSync(file, "r");
	try {
		return readSync(fd, head, 0, 4, 0) === 4 && MACH_O.has(head.readUInt32BE(0));
	} finally {
		closeSync(fd);
	}
}

/** Bundles inside a bundle, which are signed as bundles: Duvet's macOS build has none (no CEF, no WebGPU). */
const NESTED_BUNDLE = /\.(app|appex|bundle|framework|plugin|xpc)$/;

/** A bundle's code but its main executable, each Mach-O file in it: in Contents/MacOS (Electrobun's binaries, and the
 *  bundled Bun), and outside it (the app's own libraries and the core's, in Resources/app/native, which
 *  scripts/build-native.ts signs in a build Electrobun signs). It refuses what it can't sign as Electrobun would: a
 *  symbolic link, another kind of file, or a bundle inside the bundle. */
export function codeIn(bundle: string): { executables: string[]; libraries: string[] } {
	const executables: string[] = [];
	const libraries: string[] = [];
	const macos = join(bundle, "Contents", "MacOS");
	const walk = (dir: string) => {
		const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
		for (const entry of entries) {
			const path = join(dir, entry.name);
			if (entry.isDirectory()) {
				if (NESTED_BUNDLE.test(entry.name)) throw new Error(`${path} is a bundle inside the bundle`);
				walk(path);
			} else if (!entry.isFile()) {
				throw new Error(`${path} isn't a file or a folder`);
			} else if (path !== join(macos, MAIN) && isMachO(path)) {
				(dir === macos || dir.startsWith(`${macos}/`) ? executables : libraries).push(path);
			}
		}
	};
	walk(join(bundle, "Contents"));
	const main = join(macos, MAIN);
	if (!existsSync(main) || !lstatSync(main).isFile() || !isMachO(main)) throw new Error(`${bundle} has no ${MAIN}`);
	return { executables, libraries };
}

/** The codesign calls that sign a bundle, inside out, each with a secure timestamp and under the hardened runtime:
 *  the libraries as scripts/build-native.ts signs them, the binaries in Contents/MacOS as Electrobun's codesignAppBundle
 *  does (an identifier from the file's name, and the entitlements), then the bundle, which signs its main executable. */
export function signingCalls(bundle: string, identity: string, entitlements: string): string[][] {
	const { executables, libraries } = codeIn(bundle);
	const signed = ["--force", "--timestamp", "--options", "runtime"];
	return [
		...libraries.map((file) => [...signed, "--sign", identity, file]),
		...executables.map((file) => [
			...signed,
			"--identifier",
			basename(file).replace(/\.[^.]+$/, ""),
			"--entitlements",
			entitlements,
			"--sign",
			identity,
			file,
		]),
		[...signed, "--entitlements", entitlements, "--sign", identity, bundle],
	];
}

/** notarytool's answer to a submission it waited for (`--output-format json`): its ID, and whether Apple accepted it. */
export function notarization(answer: string): { id: string; status: string; accepted: boolean } {
	let parsed: unknown;
	try {
		parsed = JSON.parse(answer);
	} catch {
		throw new Error(`notarytool answered no submission: ${answer.trim()}`);
	}
	const field = (name: string): unknown =>
		typeof parsed === "object" && parsed !== null ? Reflect.get(parsed, name) : undefined;
	const id = field("id");
	const status = field("status");
	if (typeof id !== "string" || typeof status !== "string") {
		throw new Error(`notarytool answered no submission: ${answer.trim()}`);
	}
	return { id, status, accepted: status === "Accepted" };
}

/** Apple's account that notarizes: the Apple ID, its app-specific password and the team's ID. */
type Account = { appleId: string; password: string; team: string };

/** A tool's output. A failure names the tool and its first argument, not the rest. */
function run(command: string, args: string[], options: SpawnSyncOptions = {}): string {
	const result = spawnSync(command, args, {
		encoding: "utf8",
		maxBuffer: 64 * 1024 * 1024,
		stdio: ["pipe", "pipe", "inherit"],
		...options,
	});
	if (result.error) throw result.error;
	if (result.status !== 0) throw new Error(`${command} ${args[0] ?? ""} failed (${result.status ?? result.signal})`);
	return String(result.stdout);
}

/** Refuses whatever a tar unpacked but folders and plain files, before anything reads or writes there: through a
 *  symbolic link the build made, a read or a write below would reach past the folder (this job's keychain, its tools). */
function onlyFilesAndFolders(dir: string): void {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) onlyFilesAndFolders(path);
		else if (!entry.isFile()) throw new Error(`${path} isn't a file or a folder`);
	}
}

/** A tar's one bundle, unpacked into a folder of its own by the system's tar, which leaves out an entry's leading `/`
 *  and refuses one with `..` or one that would land through a symbolic link, then holding folders and files alone. */
function unpack(tar: Uint8Array, into: string): string {
	mkdirSync(into, { recursive: true });
	run("tar", ["-xf", "-", "-C", into], { input: tar });
	onlyFilesAndFolders(into);
	const entries = readdirSync(into);
	const [bundle] = entries;
	if (entries.length !== 1 || !bundle?.endsWith(".app") || !lstatSync(join(into, bundle)).isDirectory()) {
		throw new Error(`expected one .app in the tar, found ${JSON.stringify(entries)}`);
	}
	return join(into, bundle);
}

function notarize(file: string, account: Account): void {
	const credentials = ["--apple-id", account.appleId, "--password", account.password, "--team-id", account.team];
	console.log(`[notarize] ${basename(file)}: to Apple, waiting for its answer`);
	const submitted = spawnSync(
		"xcrun",
		["notarytool", "submit", file, ...credentials, "--wait", "--output-format", "json"],
		{
			encoding: "utf8",
			stdio: ["ignore", "pipe", "inherit"],
		},
	);
	const answer = notarization(String(submitted.stdout));
	console.log(`[notarize] ${basename(file)}: ${answer.status} (${answer.id})`);
	// notarytool's own failure counts too, whatever its answer says.
	if (answer.accepted && submitted.status === 0) return;
	// Apple's reasons, file by file.
	const log = spawnSync("xcrun", ["notarytool", "log", answer.id, ...credentials], {
		encoding: "utf8",
		stdio: ["ignore", "pipe", "inherit"],
	});
	console.log(String(log.stdout));
	throw new Error(
		`Apple didn't notarize ${basename(file)}: ${answer.status} (notarytool ${submitted.status ?? submitted.signal})`,
	);
}

/** A bundle signed, then notarized and stapled, as Electrobun signs the app and its self-extracting bundle. Unsigned,
 *  its code is still read as it would be signed. */
function sign(bundle: string, entitlements: string, identity: string | undefined, account: Account | undefined): void {
	if (!identity) {
		const { executables, libraries } = codeIn(bundle);
		console.log(`[unsigned] ${bundle}: ${[...executables, ...libraries, MAIN].join(", ")}`);
		return;
	}
	for (const call of signingCalls(bundle, identity, entitlements)) {
		console.log(`[codesign] ${call.at(-1)}`);
		run("codesign", call);
	}
	run("codesign", ["--verify", "--strict", "--deep", bundle]);
	if (!account) return;
	const zip = `${bundle}.zip`;
	run("ditto", ["-c", "-k", "--keepParent", bundle, zip]);
	notarize(zip, account);
	rmSync(zip);
	run("xcrun", ["stapler", "staple", bundle]);
	run("xcrun", ["stapler", "validate", bundle]);
}

/** The macOS build in `artifacts`, signed and notarized as `identity` and `account` allow, and its release files made
 *  again from it. */
export function notarizeBuild(
	artifacts: string,
	channel: string,
	identity: string | undefined,
	account: Account | undefined,
): void {
	const prefix = platformPrefix(channel, "darwin");
	const tarball = updateTarball(channel, "darwin");
	const dmg = tarball.replace(/\.app\.tar\.zst$/, ".dmg");
	const updateJson = `${prefix}-update.json`;
	const hash: unknown = Reflect.get(JSON.parse(readFileSync(join(artifacts, updateJson), "utf8")), "hash");
	// Electrobun's bundle hash, in base 36, names a file below.
	if (typeof hash !== "string" || !/^[0-9a-z]+$/.test(hash)) throw new Error(`${updateJson} names no hash`);
	// macos-sign publishes every file of the platform's prefix: none goes out unsigned beside these.
	const handed = JSON.stringify(readdirSync(artifacts).sort());
	const expected = JSON.stringify([SELF_EXTRACTING_BUNDLE, dmg, tarball, updateJson].sort());
	if (handed !== expected) throw new Error(`artifacts/ holds ${handed}, where the build makes ${expected}`);

	const work = mkdtempSync(join(process.env.RUNNER_TEMP ?? tmpdir(), "notarize-macos-"));
	try {
		const entitlements = join(work, "entitlements.plist");
		writeFileSync(entitlements, entitlementsPlist(config.build.mac.entitlements));

		const app = unpack(Bun.zstdDecompressSync(readFileSync(join(artifacts, tarball))), join(work, "app"));
		const own: unknown = JSON.parse(readFileSync(join(app, "Contents", "Resources", "version.json"), "utf8"));
		if (Reflect.get(Object(own), "hash") !== hash) {
			throw new Error(`${basename(app)} isn't the build ${updateJson} names`);
		}
		sign(app, entitlements, identity, account);
		// The tar Electrobun makes (its CLI's createTar), without macOS's AppleDouble files, at zig-zstd's own level.
		const tar = join(work, "app.tar");
		run("tar", ["-cf", tar, basename(app)], { cwd: join(work, "app"), env: { ...process.env, COPYFILE_DISABLE: "1" } });
		const payload = Bun.zstdCompressSync(readFileSync(tar), { level: 19 });
		writeFileSync(join(artifacts, tarball), payload);
		console.log(`[tarball] ${tarball}: ${payload.length} bytes`);

		const selfExtracting = unpack(readFileSync(join(artifacts, SELF_EXTRACTING_BUNDLE)), join(work, "self-extracting"));
		if (basename(selfExtracting) !== basename(app)) {
			throw new Error(`the self-extracting bundle is ${basename(selfExtracting)}`);
		}
		// Its extractor opens the payload metadata.json names: the one made above, and no other beside it.
		const resources = join(selfExtracting, "Contents", "Resources");
		const metadata: unknown = JSON.parse(readFileSync(join(resources, "metadata.json"), "utf8"));
		const payloads = readdirSync(resources).filter((name) => name.endsWith(".tar.zst"));
		if (Reflect.get(Object(metadata), "hash") !== hash || payloads.join() !== `${hash}.tar.zst`) {
			throw new Error(`the self-extracting bundle doesn't open ${hash}.tar.zst alone`);
		}
		writeFileSync(join(resources, `${hash}.tar.zst`), payload);
		sign(selfExtracting, entitlements, identity, account);

		// The .dmg Electrobun makes: the bundle beside a link to /Applications, compressed with LZFSE (ULFO).
		const staging = join(work, "dmg");
		mkdirSync(staging);
		run("ditto", [selfExtracting, join(staging, basename(selfExtracting))]);
		symlinkSync("/Applications", join(staging, "Applications"));
		const image = join(work, dmg);
		run("hdiutil", ["create", "-volname", volumeName(channel), "-srcfolder", staging, "-ov", "-format", "ULFO", image]);
		if (identity) {
			run("codesign", ["--force", "--timestamp", "--sign", identity, image]);
			if (account) {
				notarize(image, account);
				run("xcrun", ["stapler", "staple", image]);
				run("xcrun", ["stapler", "validate", image]);
			}
		}
		copyFileSync(image, join(artifacts, dmg));
		console.log(`[dmg] ${dmg}`);
		rmSync(join(artifacts, SELF_EXTRACTING_BUNDLE));
	} finally {
		rmSync(work, { recursive: true, force: true });
	}
}

if (import.meta.main) {
	const channel = process.argv[2];
	if (channel !== "stable" && channel !== "canary") throw new Error("usage: notarize-macos.ts stable|canary");
	const identity = process.env.ELECTROBUN_DEVELOPER_ID || undefined;
	const { ELECTROBUN_APPLEID: appleId, ELECTROBUN_APPLEIDPASS: password, ELECTROBUN_TEAMID: team } = process.env;
	const account = identity && appleId && password && team ? { appleId, password, team } : undefined;
	// Only a signed and notarized build reaches desktop-stable (PLAN-E2E-PLATAFORMAS.md).
	if (channel === "stable" && !account) throw new Error("a stable build is signed and notarized, or not made");
	if (process.platform !== "darwin") throw new Error("a macOS build is signed on macOS");
	notarizeBuild(join(import.meta.dir, "..", "artifacts"), channel, identity, account);
}
