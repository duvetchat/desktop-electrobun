import { describe, expect, test } from "bun:test";
import { builtinModules } from "node:module";
import { join } from "node:path";

// .github/workflows/release.yml (#456, #590): each system's stable build, published on a tag, and the test channel, by
// hand. Electrobun builds only for the system it runs on, so each system has a job of its own on its runner, and a job
// after it on the same runner that signs and publishes what it built (#458).
const workflow: unknown = Bun.YAML.parse(
	await Bun.file(new URL("../../.github/workflows/release.yml", import.meta.url)).text(),
);
const field = (of: unknown, name: string): unknown =>
	typeof of === "object" && of !== null ? Reflect.get(of, name) : undefined;
const jobs = field(workflow, "jobs");
const job = (name: string): Record<string, unknown> => {
	const found = field(jobs, name);
	if (typeof found !== "object" || found === null) throw new Error(`release.yml has no ${name} job`);
	return Object.fromEntries(Object.entries(found));
};
const secrets = (of: unknown) => [...new Set(JSON.stringify(of).match(/secrets\.\w+/g))].sort();
type Step = { name?: string; run?: string; env?: Record<string, string> } & Record<string, unknown>;
const steps = (name: string): Step[] => {
	const found = job(name).steps;
	if (!Array.isArray(found)) throw new Error(`release.yml's ${name} job has no steps`);
	return found;
};
/** A job's step by its name, or by its command when it has none. */
const step = (name: string, called: string): Step => {
	const found = steps(name).find((each) => (each.name ?? each.run) === called);
	if (!found) throw new Error(`release.yml's ${name} job has no step ${called}`);
	return found;
};

// The macOS job's own steps, around the windows job's (#619).
const GATE = "Apple's secrets, or no build";
const KEYCHAIN = "Duvet's Developer ID, in a keychain of this job's own";
const APPLE_SECRETS = [
	"MACOS_CERTIFICATE",
	"MACOS_CERTIFICATE_PASSWORD",
	"APPLE_ID",
	"APPLE_APP_PASSWORD",
	"APPLE_TEAM_ID",
];
// Each stable build's job, and the job after it that signs and publishes what it built (#458).
const SYSTEMS = ["windows", "linux", "macos"];

/** What a file imports, itself and through this repository's files, from outside them but Node's and Bun's own
 *  modules: what Bun, with no node_modules and its auto-install off, can't load. */
async function packagesOf(file: string): Promise<string[]> {
	const built = await Bun.build({
		entrypoints: [join(import.meta.dir, "..", "..", file)],
		target: "bun",
		packages: "external",
	});
	if (!built.success) throw new AggregateError(built.logs, `${file} doesn't build`);
	const [output] = built.outputs;
	if (!output) throw new Error(`${file} built nothing`);
	const imports = new Bun.Transpiler({ loader: "js" }).scanImports(await output.text());
	// Bun lists its own (bun, bun:ffi) and Node's by their bare names (fs).
	return imports.map((each) => each.path).filter((path) => !path.startsWith("node:") && !builtinModules.includes(path));
}

describe("the release workflow", () => {
	test("Linux's stable job runs Windows' steps, on GitHub's Ubuntu runner, for a tag alone, once Linux is turned on", () => {
		const { "runs-on": windowsRunner, if: windowsIf, ...windows } = job("windows");
		const { "runs-on": linuxRunner, if: linuxIf, ...linux } = job("linux");
		expect(windowsRunner).toBe("windows-latest");
		expect(linuxRunner).toBe("ubuntu-24.04");
		expect(linux).toEqual(windows);
		expect(windowsIf).toBe("github.event_name == 'push'");
		// A Linux build carries the core, which no frame may reach before RM1 (#588): no tag publishes one until the
		// repository's RELEASE_LINUX says Linux is on (PLAN-E2E-PLATAFORMAS.md).
		expect(linuxIf).toBe("github.event_name == 'push' && vars.RELEASE_LINUX == 'true'");
	});

	test("the signing key and the releases' token reach the sign jobs alone, and Apple's the macOS build", () => {
		// A build's `bun install` runs its dependencies' install scripts (#458).
		expect(secrets(job("windows"))).toEqual([]);
		expect(secrets(job("linux"))).toEqual([]);
		expect(secrets(job("macos"))).toEqual(APPLE_SECRETS.map((name) => `secrets.${name}`).sort());
		for (const system of SYSTEMS) {
			expect(secrets(job(`${system}-sign`))).toEqual(["secrets.DESKTOP_UPDATE_SIGNING_KEY", "secrets.RELEASES_TOKEN"]);
		}
		// Nor any other way in: no workflow-wide env, no secrets by index or whole.
		expect(field(workflow, "env")).toBeUndefined();
		expect(JSON.stringify(workflow)).not.toMatch(/secrets\s*\[|toJSON\(\s*secrets\s*\)/);
		// The test channel builds any branch it's given.
		expect(secrets(job("test-channel"))).toEqual([]);
		expect(secrets(job("test-channel-publish"))).toEqual([]);
		expect(Object.keys(typeof jobs === "object" && jobs !== null ? jobs : {}).sort()).toEqual([
			"linux",
			"linux-sign",
			"macos",
			"macos-sign",
			"test-channel",
			"test-channel-publish",
			"windows",
			"windows-sign",
		]);
		// Each of Apple's in the steps that need it alone: the gate, the certificate's keychain, the build's notarization.
		const holding = (secret: string) =>
			steps("macos")
				.filter((each) => JSON.stringify(each).includes(`secrets.${secret}`))
				.map((each) => each.name ?? each.run);
		expect(holding("MACOS_CERTIFICATE")).toEqual([GATE, KEYCHAIN]);
		expect(holding("MACOS_CERTIFICATE_PASSWORD")).toEqual([GATE, KEYCHAIN]);
		for (const secret of ["APPLE_ID", "APPLE_APP_PASSWORD", "APPLE_TEAM_ID"]) {
			expect(holding(secret)).toEqual([GATE, "bun run build:stable"]);
		}
	});

	// The key and the token are in a job that installs nothing (#458), on its build's runner, as the scripts name the files
	// after the system they run on and the artifact is named after the runner's.
	test("each stable build hands its artifacts to a job on its system that signs and publishes them, and installs nothing", () => {
		const action = (of: string, name: string) =>
			steps(of).find((each) => typeof each.uses === "string" && each.uses.startsWith(`${name}@`));
		for (const system of SYSTEMS) {
			expect(steps(system).at(-1)).toEqual({
				name: "The build, to its sign job",
				uses: expect.stringMatching(/^actions\/upload-artifact@/),
				with: {
					name: "stable-${{ runner.os }}",
					path: "artifacts/",
					"if-no-files-found": "error",
					"retention-days": 1,
				},
			});
			const { needs, "runs-on": runner, if: when, ...sign } = job(`${system}-sign`);
			expect(needs).toBe(system);
			expect(runner).toBe(job(system)["runs-on"]);
			expect(when).toBe(job(system).if);
			expect(sign).toEqual({
				"timeout-minutes": 15,
				steps: [
					{ uses: action(system, "actions/checkout")?.uses },
					// The Bun the build ran.
					action(system, "oven-sh/setup-bun"),
					{
						name: "The build, from its job",
						uses: expect.stringMatching(/^actions\/download-artifact@/),
						with: { name: "stable-${{ runner.os }}", path: "artifacts" },
					},
					{
						name: "Sign the update",
						run: "bun --no-install scripts/sign-update.ts",
						env: { DESKTOP_UPDATE_SIGNING_KEY: "${{ secrets.DESKTOP_UPDATE_SIGNING_KEY }}" },
					},
					{
						name: "Publish to duvetchat/releases",
						run: "bun --no-install scripts/publish-release.ts",
						env: { GH_TOKEN: "${{ secrets.RELEASES_TOKEN }}" },
					},
				],
			});
		}
	});

	// The sign jobs run them with no node_modules and Bun's auto-install off, so a package one of them came to import
	// would stop a release once it's built: CI stops it first.
	test("the scripts the sign jobs run import no package", async () => {
		expect(await packagesOf("scripts/sign-update.ts")).toEqual([]);
		expect(await packagesOf("scripts/publish-release.ts")).toEqual([]);
		// The check sees a package where there's one.
		expect(await packagesOf("src/bun/native-library.ts")).toEqual(["electrobun/bun"]);
	});

	// A Bun from Actions' cache could be one a build or a branch left there, which a sign job would run with the key.
	test("every job downloads its own Bun, from no cache", () => {
		const setups = Object.keys(typeof jobs === "object" && jobs !== null ? jobs : {}).flatMap((name) =>
			steps(name).filter((each) => typeof each.uses === "string" && each.uses.startsWith("oven-sh/setup-bun@")),
		);
		expect(setups.length).toBe(7);
		for (const each of setups) expect(each.with).toEqual({ "bun-version": "1.4.3", "no-cache": true });
	});

	// What the release builds is signed: a tag moved upstream can't change what runs.
	test("every action is pinned by commit", () => {
		const uses = Object.keys(typeof jobs === "object" && jobs !== null ? jobs : {}).flatMap((name) =>
			steps(name).flatMap((each) => (each.uses === undefined ? [] : [each.uses])),
		);
		expect(uses.length).toBeGreaterThan(0);
		for (const each of uses) expect(each).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
	});

	// It builds any branch it's given, whose code, and its dependencies' install scripts, run in its build job alone
	// (#458).
	test("the test channel's build gets no token that writes, and the job that publishes it runs nothing of the branch", () => {
		expect(field(workflow, "permissions")).toEqual({ contents: "read" });
		expect(job("test-channel").permissions).toBeUndefined();
		expect(steps("test-channel").at(-1)).toEqual({
			name: "The build, to test-channel-publish",
			uses: expect.stringMatching(/^actions\/upload-artifact@/),
			with: { name: "canary", path: "artifacts/", "if-no-files-found": "error", "retention-days": 1 },
		});
		const { needs, permissions, "runs-on": runner } = job("test-channel-publish");
		expect(needs).toBe("test-channel");
		expect(permissions).toEqual({ contents: "write" });
		expect(runner).toBe("ubuntu-24.04");
		// The build it's handed, and gh: no checkout, no Bun.
		const [download, publish, ...more] = steps("test-channel-publish");
		expect(more).toEqual([]);
		expect(download).toEqual({
			name: "The build, from test-channel",
			uses: expect.stringMatching(/^actions\/download-artifact@/),
			with: { name: "canary", path: "artifacts" },
		});
		expect(publish?.name).toBe("Into a prerelease of this repository");
	});

	test.skipIf(process.platform === "win32")(
		"test-channel-publish takes a commit's full SHA from test-channel, or publishes nothing",
		() => {
			const publish = step("test-channel-publish", "Into a prerelease of this repository");
			expect(publish.env?.SHA).toBe("${{ needs.test-channel.outputs.sha }}");
			// gh and ls as bash functions: the step stops before gh, or gets to the stand-in.
			const run = (sha: string) =>
				Bun.spawnSync(["bash", "-c", `gh() { exit 99; }; ls() { :; }; ${publish.run ?? ""}`], {
					env: { PATH: process.env.PATH ?? "", SHA: sha },
				});
			expect(run("0de2e86e0de2e86e0de2e86e0de2e86e0de2e86e").exitCode).toBe(99);
			for (const sha of ["", "dev", "0de2e86", `$(exit 99)${"a".repeat(40)}`, `${"a".repeat(40)}\n`]) {
				const refused = run(sha);
				expect(refused.exitCode).toBe(1);
				expect(refused.stdout.toString()).toContain("test-channel named no commit");
			}
		},
	);

	// Only a signed and notarized build reaches desktop-stable (PLAN-E2E-PLATAFORMAS.md, «Restricciones globales»).
	test("macOS's stable job runs Windows' steps with Apple's among them, on GitHub's macOS runner, for a tag alone, once macOS is turned on", () => {
		const { "runs-on": runner, if: when, "timeout-minutes": minutes, steps: _, ...macos } = job("macos");
		const { "runs-on": _runner, if: _when, "timeout-minutes": _minutes, steps: __, ...windows } = job("windows");
		expect(runner).toBe("macos-latest");
		// Apple notarizes the app, its self-extracting bundle and the .dmg, each waited for.
		expect(minutes).toBe(90);
		expect(macos).toEqual(windows);
		// A macOS build carries the core, which no frame may reach before RM1 (#588), as RELEASE_LINUX holds Linux's.
		expect(when).toBe("github.event_name == 'push' && vars.RELEASE_MACOS == 'true'");

		const build = step("macos", "bun run build:stable");
		const { env: notarization, ...plainBuild } = build;
		const ownSteps = steps("macos")
			.filter((each) => each.name !== GATE && each.name !== KEYCHAIN)
			.map((each) => (each === build ? plainBuild : each));
		expect(ownSteps).toEqual(steps("windows"));
		expect(notarization).toEqual({
			ELECTROBUN_APPLEID: "${{ secrets.APPLE_ID }}",
			ELECTROBUN_APPLEIDPASS: "${{ secrets.APPLE_APP_PASSWORD }}",
			ELECTROBUN_TEAMID: "${{ secrets.APPLE_TEAM_ID }}",
		});
		// The gate before anything installs or builds, and the Developer ID in place before the build.
		const order = steps("macos").map((each) => each.name ?? each.run);
		expect(order.indexOf(GATE)).toBeLessThan(order.indexOf("bun install --frozen-lockfile"));
		expect(order.indexOf(KEYCHAIN)).toBeLessThan(order.indexOf("bun run build:stable"));
		expect(step("macos", KEYCHAIN).run).toContain('echo "ELECTROBUN_DEVELOPER_ID=$identity" >> "$GITHUB_ENV"');
	});

	test.skipIf(process.platform === "win32")("without Apple's secrets, macOS's job stops before it builds", () => {
		const gate = step("macos", GATE);
		expect(gate.shell).toBe("bash");
		expect(Object.keys(gate.env ?? {}).sort()).toEqual([...APPLE_SECRETS].sort());
		const run = (env: Record<string, string>) =>
			Bun.spawnSync(["bash", "-c", gate.run ?? ""], { env: { PATH: process.env.PATH ?? "", ...env } });
		const all = Object.fromEntries(APPLE_SECRETS.map((name) => [name, "set"]));
		expect(run(all).exitCode).toBe(0);
		for (const name of APPLE_SECRETS) {
			const missing = run({ ...all, [name]: "" });
			expect(missing.exitCode).toBe(1);
			expect(missing.stdout.toString()).toContain(name);
		}
		expect(run({}).exitCode).toBe(1);
	});
});

// What Electrobun's build reads of electrobun.config.ts, given the macOS job's environment: it signs with the Developer
// ID when there's one, and has Apple notarize when it also has Apple's account; with none, nothing (#619).
describe("macOS's signing, by what the build is given", () => {
	const mac = (env: Record<string, string>) => {
		const read = Bun.spawnSync(
			[
				process.execPath,
				"-e",
				`const { build } = (await import(${JSON.stringify(join(import.meta.dir, "..", "..", "electrobun.config.ts"))})).default;
				console.log(JSON.stringify({ codesign: build.mac.codesign, notarize: build.mac.notarize }));`,
			],
			{ env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", ...env } },
		);
		if (read.exitCode !== 0) throw new Error(read.stderr.toString());
		return JSON.parse(read.stdout.toString());
	};
	const identity = { ELECTROBUN_DEVELOPER_ID: "0123456789ABCDEF0123456789ABCDEF01234567" };
	const apple = { ELECTROBUN_APPLEID: "a@example.com", ELECTROBUN_APPLEIDPASS: "x", ELECTROBUN_TEAMID: "TEAM123456" };

	test("signs and notarizes with the Developer ID and Apple's account, signs alone with the ID, and does nothing without", () => {
		expect(mac({ ...identity, ...apple })).toEqual({ codesign: true, notarize: true });
		expect(mac(identity)).toEqual({ codesign: true, notarize: false });
		expect(mac(apple)).toEqual({ codesign: false, notarize: false });
		expect(mac({})).toEqual({ codesign: false, notarize: false });
		for (const name of Object.keys(apple)) {
			expect(mac({ ...identity, ...apple, [name]: "" })).toEqual({ codesign: true, notarize: false });
		}
	});
});
