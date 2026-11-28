import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { runInNewContext } from "node:vm";

// What Electrobun 1.15.1 hands a webview's documents of the main window's RPC, as patches/electrobun@1.15.1.patch has
// it: a player's frame (EmbedPlayer.svelte) gets the trusted preload too, as WebView2 runs it in every frame, and with
// the RPC's port and key it could ask what the page asks, the end-to-end encryption's boundary included (#556).

/** Electrobun's Bun API, as the app imports it. */
const bunApi = dirname(Bun.resolveSync("electrobun/bun", import.meta.dir));

/** The preload native.ts writes before Electrobun's own in a trusted webview, for a webview of the test's. */
function trustedPreload(): string {
	const source = readFileSync(join(bunApi, "proc/native.ts"), "utf8");
	const written = [...source.matchAll(/dynamicPreload = `([^`]*)`;/g)].map((match) => match[1] ?? "");
	const trusted = written.filter((preload) => preload.includes("__electrobunBunBridge"));
	expect(trusted).toHaveLength(1);
	const values: Record<string, string> = { id: "7", windowId: "1", rpcPort: "50123", secretKey: "1,2,3" };
	const preload = (trusted[0] ?? "").replace(/\$\{(\w+)\}/g, (_, name: string) => values[name] ?? "");
	expect(preload).not.toContain("${");
	return preload;
}

/** What the preload leaves on a window, the top one or a frame in it. */
function windowAfter(preload: string, top: boolean): Record<string, unknown> {
	const window: Record<string, unknown> = {};
	window.top = top ? window : {};
	runInNewContext(preload, { window });
	return window;
}

test("the RPC's port and key reach the top window alone, never a frame in it", () => {
	const preload = trustedPreload();
	const top = windowAfter(preload, true);
	expect(top.__electrobunRpcSocketPort).toBe(50123);
	expect(top.__electrobunSecretKeyBytes).toEqual([1, 2, 3]);

	const frame = windowAfter(preload, false);
	expect(frame).not.toHaveProperty("__electrobunRpcSocketPort");
	expect(frame).not.toHaveProperty("__electrobunSecretKeyBytes");
	// What Electrobun's events need of a frame stays.
	expect(frame.__electrobunWebviewId).toBe(7);
});

// #559: Electrobun's RPC server, its socket.ts as the app runs it, in a Bun of its own with a webview of the test's
// (BrowserView, which would need the native library, stands in) and on 127.0.0.1 alone, as the test listens nowhere
// else. A client that doesn't have the window's key connects after the page.
test("only a socket that proved the window's key gets Bun's messages for it", () => {
	const script = `
		import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
		Bun.plugin({
			setup(build) {
				build.onLoad({ filter: /[\\\\/]core[\\\\/]BrowserView\\.ts$/ }, () => ({
					loader: "js",
					contents: "export const BrowserView = { getById: (id) => globalThis.views[id] };",
				}));
			},
		});
		const serve = Bun.serve;
		Bun.serve = (options) => serve({ ...options, hostname: "127.0.0.1" });
		const key = new Uint8Array(randomBytes(32));
		const handled = [];
		globalThis.views = { 1: { secretKey: key, rpcHandler: (message) => handled.push(message) } };
		const { rpcPort, sendMessageToWebviewViaSocket } = await import(${JSON.stringify(join(bunApi, "core/Socket.ts"))});
		const seal = (value) => {
			const iv = randomBytes(12);
			const cipher = createCipheriv("aes-256-gcm", key, iv);
			const sealed = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
			const tag = cipher.getAuthTag();
			return JSON.stringify({ encryptedData: sealed.toString("base64"), iv: iv.toString("base64"), tag: tag.toString("base64") });
		};
		const open = (text) => {
			const packet = JSON.parse(text);
			const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(packet.iv, "base64"));
			decipher.setAuthTag(Buffer.from(packet.tag, "base64"));
			return JSON.parse(Buffer.concat([decipher.update(Buffer.from(packet.encryptedData, "base64")), decipher.final()]).toString());
		};
		const client = async () => {
			const got = [];
			const socket = new WebSocket("ws://127.0.0.1:" + rpcPort + "/socket?webviewId=1");
			socket.addEventListener("message", (event) => got.push(String(event.data)));
			await new Promise((opened) => socket.addEventListener("open", opened, { once: true }));
			return { socket, got };
		};
		const page = await client();
		page.socket.send(seal({ from: "the page" }));
		for (let n = 0; n < 100 && handled.length === 0; n++) await Bun.sleep(10);
		const other = await client();
		other.socket.send("nothing the key opens");
		await Bun.sleep(50);
		const first = sendMessageToWebviewViaSocket(1, { to: "the page" });
		await Bun.sleep(100);
		other.socket.close();
		await Bun.sleep(50);
		const after = sendMessageToWebviewViaSocket(1, { to: "the page, the other gone" });
		await Bun.sleep(100);
		console.log(JSON.stringify({ handled, first, after, page: page.got.map(open), other: other.got.length }));
		process.exit(0);
	`;
	const run = Bun.spawnSync([process.execPath, "-e", script], { stdout: "pipe", stderr: "pipe", timeout: 30_000 });
	const result = JSON.parse(run.stdout.toString().trim().split("\n").at(-1) ?? "null");
	expect(result).toEqual({
		handled: [{ from: "the page" }],
		first: true,
		// Its close leaves the page's socket the window's.
		after: true,
		page: [{ to: "the page" }, { to: "the page, the other gone" }],
		other: 0,
	});
});

// #588: on macOS and Linux every frame of the window gets Electrobun's bridges to Bun, a player's page included, and its
// postMessage reaches Bun as the page's does. So Bun serves nothing of the bun bridge, and of the internal bridge only
// the window's drag and the webview's events, and the page talks to Bun over its keyed socket alone.

/** How long each test below may take: its script's waits come to 8 s at most, so a failure shows its diff. */
const SCRIPT_TIME = 15_000;

/** What a script run in a Bun of its own prints last, as JSON: the tests below load Electrobun's files with stand-ins,
 * which would stay in this process's module registry. Its Bun.serve throws, so it listens nowhere. */
function inBun(script: string): unknown {
	const guarded = `Bun.serve = () => { throw new Error("the test listens nowhere"); };${script}`;
	const run = Bun.spawnSync([process.execPath, "-e", guarded], { stdout: "pipe", stderr: "pipe", timeout: 12_000 });
	const output = run.stdout.toString().trim();
	try {
		return JSON.parse(output.split("\n").at(-1) ?? "");
	} catch {
		throw new Error(`The script gave no result: ${output} ${run.stderr.toString()}`);
	}
}

/**
 * Electrobun's native.ts as the app runs it: its native library a stand-in that keeps each call Bun makes of it, and
 * what it looks up stand-ins too (webview 7, its window 1, a wgpu view 8). The callbacks it hands the native side for a
 * webview's bridges are kept as the functions they wrap, and bridge(callback, text) calls one as the native side does
 * when a document posts text, with a pointer to it as a C string. did lists what reached Bun's side: a call of the
 * native library, the webview's RPC handler, an answer to the page, an event.
 */
function bunSide(steps: string): unknown {
	return inBun(`
		const { ptr } = await import("bun:ffi");
		const did = [];
		globalThis.nativeLibrary = () => ({
			symbols: new Proxy({}, { get: (_, name) => () => void did.push("native " + String(name)) }),
			close() {},
		});
		globalThis.KeptCallback = class {
			constructor(run) {
				this.run = run;
			}
		};
		globalThis.stand = {
			BrowserView: {
				7: {
					id: 7,
					ptr: 70,
					rpcHandler: (message) => did.push("rpc " + JSON.stringify(message)),
					sendInternalMessageViaExecute: (answer) => did.push("answer " + JSON.stringify(answer)),
				},
			},
			BrowserWindow: { 1: { ptr: 10 } },
			GpuWindow: {},
			WGPUView: { 8: { id: 8, ptr: 80, remove: () => did.push("wgpu view removed") } },
			Tray: {},
		};
		const edits = [
			["return dlopen(nativeWrapperPath,", "return globalThis.nativeLibrary(nativeWrapperPath,"],
			["new JSCallback(", "new globalThis.KeptCallback("],
			[
				"export const internalRpcHandlers = {",
				"export { bunBridgePostmessageHandler, internalBridgeHandler }; export const internalRpcHandlers = {",
			],
		];
		Bun.plugin({
			setup(build) {
				build.onLoad({ filter: /proc.native.ts$/ }, async ({ path }) => {
					let source = await Bun.file(path).text();
					for (const [from, to] of edits) {
						if (!source.includes(from)) throw new Error("native.ts has no " + from);
						source = source.replaceAll(from, to);
					}
					return { loader: "ts", contents: source };
				});
				for (const name of Object.keys(globalThis.stand)) {
					build.onLoad({ filter: new RegExp("core." + name + ".ts$") }, () => ({
						loader: "js",
						contents: "export const " + name + " = { getById: (id) => globalThis.stand." + name + "[id] };",
					}));
				}
			},
		});
		const exit = process.exit.bind(process);
		const native = await import(${JSON.stringify(join(bunApi, "proc/native.ts"))});
		const { electrobunEventEmitter } = await import(${JSON.stringify(join(bunApi, "events/eventEmitter.ts"))});
		electrobunEventEmitter.on("dom-ready-7", (event) => did.push("event dom-ready " + event.data.detail));
		const bridge = (callback, text) => callback.run(7, ptr(Buffer.concat([Buffer.from(text), Buffer.alloc(1)])));
		// What native.ts asks of the library as it loads.
		did.length = 0;
		${steps}
		console.log(JSON.stringify(result));
		exit(0);
	`);
}

test(
	"a message on the bun bridge reaches no handler",
	() => {
		const result = bunSide(`
			bridge(native.bunBridgePostmessageHandler, JSON.stringify({ type: "message", id: "e2e", payload: { id: "1" } }));
			bridge(
				native.bunBridgePostmessageHandler,
				JSON.stringify({ type: "request", id: 1, method: "copySecret", params: { text: "a secret" } }),
			);
			await Bun.sleep(20);
			const bunBridge = did.splice(0);
			// The same webview's internal bridge, to show what reaching Bun looks like.
			bridge(native.internalBridgeHandler, JSON.stringify([JSON.stringify({ type: "message", id: "stopWindowMove" })]));
			await Bun.sleep(20);
			const result = { bunBridge, internalBridge: did };
		`);
		expect(result).toEqual({ bunBridge: [], internalBridge: ["native stopWindowMove"] });
	},
	SCRIPT_TIME,
);

test(
	"the internal bridge takes a window move and nothing else",
	() => {
		const result = bunSide(`
			const { message, request } = native.internalRpcHandlers;
			const served = ["startWindowMove", "stopWindowMove", "webviewEvent"];
			const params = {
				id: 7,
				url: "https://example.com/",
				html: "<p>a page</p>",
				preload: "",
				rules: [],
				masks: "[]",
				frame: { x: 0, y: 0, width: 1, height: 1 },
				hostWebviewId: 7,
				windowId: 1,
				transparent: true,
				enablePassthrough: true,
				passthrough: true,
				hidden: true,
				searchText: "a",
				forward: true,
				matchCase: false,
			};
			const refused = [
				...Object.keys(message)
					.filter((id) => !served.includes(id))
					.map((id) => ({ type: "message", id, payload: { ...params, id: id.startsWith("wgpu") ? 8 : 7 } })),
				...Object.keys(request).map((method, n) => ({ type: "request", method, id: "req_" + n, params, hostWebviewId: 7 })),
			];
			const reached = {};
			for (const sent of refused) {
				bridge(native.internalBridgeHandler, JSON.stringify([JSON.stringify(sent)]));
				await Bun.sleep(1);
				const what = did.splice(0);
				if (what.length) reached[sent.type + " " + (sent.method ?? sent.id)] = what;
			}
			bridge(
				native.internalBridgeHandler,
				JSON.stringify([
					JSON.stringify({ type: "message", id: "startWindowMove", payload: { id: 1 } }),
					JSON.stringify({ type: "message", id: "stopWindowMove", payload: { id: 1 } }),
				]),
			);
			const event = { id: 7, eventName: "dom-ready", detail: "views://mainview/app.html" };
			bridge(native.internalBridgeHandler, JSON.stringify({ id: "webviewEvent", type: "message", payload: event }));
			await Bun.sleep(20);
			const result = { refused: refused.map((sent) => sent.method ?? sent.id), reached, served: did };
		`);
		expect(result).toEqual({
			// Among them what would load a page in the window or clear its rules, and every request.
			refused: expect.arrayContaining([
				"webviewTagUpdateSrc",
				"webviewTagUpdateHtml",
				"webviewTagSetNavigationRules",
				"webviewTagInit",
				"webviewTagCanGoBack",
				"wgpuTagInit",
				"wgpuTagRemove",
			]),
			reached: {},
			served: ["native startWindowMove", "native stopWindowMove", "event dom-ready views://mainview/app.html"],
		});
	},
	SCRIPT_TIME,
);

/** The page's side of the RPC, electrobun/view as the app bundles it. */
const view = Bun.resolveSync("electrobun/view", import.meta.dir);

/**
 * electrobun/view in a Bun of its own, with the globals the preload leaves on the top window: its socket to Bun a
 * stand-in that opens and closes when the test says (sockets, each as it was made), the bun bridge one that keeps what's
 * posted to it (posted), and the key a stand-in seal. transport is what the app's RPC sends through, sentOn(socket) the
 * messages that went over a socket, and until(done) waits up to 2 s for done().
 */
function pageSide(steps: string): unknown {
	return inBun(`
		const sockets = [];
		globalThis.WebSocket = class extends EventTarget {
			static CONNECTING = 0;
			static OPEN = 1;
			static CLOSING = 2;
			static CLOSED = 3;
			readyState = 0;
			sent = [];
			constructor(url) {
				super();
				this.url = url;
				sockets.push(this);
			}
			send(data) {
				this.sent.push(data);
			}
			opens() {
				this.readyState = 1;
				this.dispatchEvent(new Event("open"));
			}
			closes() {
				this.readyState = 3;
				this.dispatchEvent(new Event("close"));
			}
		};
		const posted = [];
		const seal = async (message) => ({ encryptedData: btoa(message), iv: "iv", tag: "tag" });
		globalThis.window = {
			__electrobunWebviewId: 7,
			__electrobunRpcSocketPort: 50123,
			__electrobun: {},
			__electrobunBunBridge: { postMessage: (message) => posted.push(message) },
			__electrobun_encrypt: seal,
		};
		const { Electroview } = await import(${JSON.stringify(view)});
		let transport;
		new Electroview({ rpc: { setTransport: (it) => (transport = it) } });
		const sentOn = (socket) => socket.sent.map((packet) => JSON.parse(atob(JSON.parse(packet).encryptedData)));
		const until = async (done) => {
			for (let n = 0; n < 200 && !done(); n++) await Bun.sleep(10);
		};
		${steps}
		console.log(JSON.stringify(result));
		process.exit(0);
	`);
}

test(
	"the page's transport waits for its socket and never posts to the bridge",
	() => {
		const result = pageSide(`
			// The preload imports the key as the page starts: not yet.
			delete window.__electrobun_encrypt;
			transport.send({ first: "before the socket opens" });
			await Bun.sleep(50);
			const beforeOpen = { posted: posted.length, sent: sockets[0].sent.length };
			sockets[0].opens();
			await Bun.sleep(50);
			const beforeKey = { posted: posted.length, sent: sockets[0].sent.length };
			window.__electrobun_encrypt = seal;
			await until(() => sockets[0].sent.length > 0);
			transport.send({ second: "once it's open" });
			await until(() => sockets[0].sent.length > 1);
			const result = { beforeOpen, beforeKey, posted, sockets: sockets.length, sent: sentOn(sockets[0]) };
		`);
		expect(result).toEqual({
			beforeOpen: { posted: 0, sent: 0 },
			beforeKey: { posted: 0, sent: 0 },
			posted: [],
			sockets: 1,
			// In the order they were sent.
			sent: [{ first: "before the socket opens" }, { second: "once it's open" }],
		});
	},
	SCRIPT_TIME,
);

test(
	"a closed socket opens again",
	() => {
		const result = pageSide(`
			sockets[0].opens();
			transport.send({ n: 1 });
			await until(() => sockets[0].sent.length > 0);
			sockets[0].closes();
			transport.send({ n: 2 });
			await until(() => sockets.length > 1);
			// One that closes before it opens, as when nothing answers, opens again too.
			sockets[1].closes();
			await until(() => sockets.length > 2);
			sockets[2].opens();
			await until(() => sockets[2].sent.length > 0);
			await Bun.sleep(20);
			const result = { urls: sockets.map((socket) => socket.url), posted, sent: sockets.map(sentOn) };
		`);
		const url = "ws://localhost:50123/socket?webviewId=7";
		expect(result).toEqual({ urls: [url, url, url], posted: [], sent: [[{ n: 1 }], [], [{ n: 2 }]] });
	},
	SCRIPT_TIME,
);
