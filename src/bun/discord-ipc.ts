// The activity games and apps send to Discord's Rich Presence pipe (#600, DISENO-PRESENCIA-DISCORD.md). Discord's SDK
// connects to the first of discord-ipc-0 to -9 that's there, so Duvet holds discord-ipc-0 while Settings → Activity
// privacy lets it, and each connection's activity shows as an IPC app's does (IpcActivities). With Discord running, it
// takes the next free pipe: each connection is relayed to it byte for byte and its activity copied, so both show it.
// Without Discord, Duvet answers as Discord would, and once Discord comes up it ends those connections, so their games
// reconnect through the relay: Duvet then sends Discord the activity each one had, which its game may not send again
// (#609). An activity comes without a name: it's its application's, which Discord's public API gives by client_id, with
// the IDs of its images.
import { rmSync } from "node:fs";
import type { Socket, SocketHandler, UnixSocketListener } from "bun";
import { fitActivity, type ActivityPayload } from "./activities";
import { fetchImageBytes } from "./activity-images";

/** The opcodes of Discord's IPC. A frame is its opcode and its JSON's length in bytes, each a little-endian u32, then
 * the JSON. */
export const Op = { Handshake: 0, Frame: 1, Close: 2, Ping: 3, Pong: 4 } as const;
/** The most bytes a frame's JSON may have: a connection that sends a longer one is closed. */
export const MAX_FRAME_BYTES = 64 << 10;

export interface Frame {
	op: number;
	message: unknown;
}

export function encodeFrame(op: number, payload: unknown): Uint8Array {
	const json = new TextEncoder().encode(JSON.stringify(payload) ?? "null");
	const bytes = new Uint8Array(8 + json.length);
	const head = new DataView(bytes.buffer);
	head.setUint32(0, op, true);
	head.setUint32(4, json.length, true);
	bytes.set(json, 8);
	return bytes;
}

/** One connection's bytes as frames, however its writes were cut. push() gives the frames it completed, leaving out
 * those whose JSON doesn't parse, or null once a frame is longer than MAX_FRAME_BYTES: the connection is closed then. */
export class FrameReader {
	private buffer = new Uint8Array(1024);
	private size = 0;
	private readonly decoder = new TextDecoder();

	/** Whether part of a frame waits for the rest. */
	get pending(): boolean {
		return this.size > 0;
	}

	push(chunk: Uint8Array): Frame[] | null {
		// Grown by doubling, so a frame that comes a byte at a time is copied a few times, not once per byte.
		if (this.size + chunk.length > this.buffer.length) {
			const grown = new Uint8Array(Math.max(this.buffer.length * 2, this.size + chunk.length));
			grown.set(this.buffer.subarray(0, this.size));
			this.buffer = grown;
		}
		this.buffer.set(chunk, this.size);
		this.size += chunk.length;
		const frames: Frame[] = [];
		let at = 0;
		while (this.size - at >= 8) {
			const head = new DataView(this.buffer.buffer, this.buffer.byteOffset + at, 8);
			const length = head.getUint32(4, true);
			if (length > MAX_FRAME_BYTES) return null;
			if (this.size - at < 8 + length) break;
			try {
				const json = this.decoder.decode(this.buffer.subarray(at + 8, at + 8 + length));
				frames.push({ op: head.getUint32(0, true), message: JSON.parse(json) });
			} catch {
				// Not JSON: dropped.
			}
			at += 8 + length;
		}
		this.buffer.copyWithin(0, at, this.size);
		this.size -= at;
		return frames;
	}
}

/** What Discord's public API says of an application: its name, and its images' IDs by their keys (null when the API
 * didn't list them: its keys then show no image). */
export interface DiscordApp {
	name: string;
	assets: Map<string, string> | null;
}

/** Discord's public API, which names an application and lists its images. */
export const DISCORD_API = "https://discord.com/api/v10";
// How long each of an application's two lookups may take, and how many bytes each answer may have.
const APP_FETCH_MS = 10_000;
const APP_MAX_BYTES = 256 << 10;
// How many applications are kept, the most recently used.
const KEPT_APPS = 64;
/** How long an application the API didn't name, or whose images it didn't list, waits before it's asked again. */
export const RETRY_APP_MS = 2 * 60_000;

/** A Discord ID as its SDK sends one: a string of digits, the only thing that goes into the API's paths. */
export const isSnowflake = (value: unknown): value is string => typeof value === "string" && /^\d{1,20}$/.test(value);

/** The applications activities come from, each asked of Discord's public API once and kept. */
export class DiscordApps {
	private readonly kept = new Map<string, { app: Promise<DiscordApp | null>; failedAt?: number }>();

	constructor(
		private readonly fetchBytes: (url: string) => Promise<Uint8Array | null> = (url) =>
			fetchImageBytes(url, undefined, APP_FETCH_MS, APP_MAX_BYTES),
		private readonly now: () => number = Date.now,
	) {}

	/** clientId's application, or null when the API doesn't name it. */
	lookup(clientId: string): Promise<DiscordApp | null> {
		let entry = this.kept.get(clientId);
		this.kept.delete(clientId);
		if (!entry || (entry.failedAt !== undefined && this.now() - entry.failedAt >= RETRY_APP_MS)) {
			const asked: { app: Promise<DiscordApp | null>; failedAt?: number } = { app: this.ask(clientId) };
			const failed = () => (asked.failedAt = this.now());
			void asked.app.then((app) => {
				if (!app?.assets) failed();
			}, failed);
			entry = asked;
		}
		// The most recently used goes last, so it's the last to go.
		this.kept.set(clientId, entry);
		if (this.kept.size > KEPT_APPS) this.kept.delete(this.kept.keys().next().value!);
		return entry.app;
	}

	private async ask(clientId: string): Promise<DiscordApp | null> {
		const [rpc, assets] = await Promise.all([
			this.json(`${DISCORD_API}/applications/${clientId}/rpc`),
			this.json(`${DISCORD_API}/oauth2/applications/${clientId}/assets`),
		]);
		const name = isObject(rpc) && typeof rpc.name === "string" && rpc.name.trim() ? rpc.name : null;
		if (!name) return null;
		if (!Array.isArray(assets)) return { name, assets: null };
		const ids = new Map<string, string>();
		for (const asset of assets) {
			if (isObject(asset) && typeof asset.name === "string" && isSnowflake(asset.id)) ids.set(asset.name, asset.id);
		}
		return { name, assets: ids };
	}

	private async json(url: string): Promise<unknown> {
		const bytes = await this.fetchBytes(url);
		if (!bytes) return null;
		try {
			return JSON.parse(new TextDecoder().decode(bytes));
		} catch {
			return null;
		}
	}
}

/** An activity's image as a URL: one by URL as it is, one of Discord's media proxy (mp:…) at its address, or one of
 * the application's own, by its key or its ID. Anything else shows no image. */
export function assetImage(key: unknown, clientId: string, app: DiscordApp): string | undefined {
	if (typeof key !== "string" || !key) return undefined;
	if (/^https?:\/\//i.test(key)) return key;
	if (key.startsWith("mp:")) return `https://media.discordapp.net/${key.slice(3)}`;
	const id = app.assets?.get(key) ?? app.assets?.get(key.toLowerCase()) ?? (isSnowflake(key) ? key : undefined);
	return id ? `https://cdn.discordapp.com/app-assets/${clientId}/${id}.png` : undefined;
}

/** A SET_ACTIVITY's activity as Duvet shows it (fitActivity): with its application's name, its times in milliseconds
 * and its images by URL, which IpcActivities makes inline. null without an application or an activity. */
export function duvetActivity(activity: unknown, clientId: string, app: DiscordApp | null): ActivityPayload | null {
	if (!app || !isObject(activity)) return null;
	const { timestamps, assets } = activity;
	return fitActivity({
		type: activity.type,
		name: app.name,
		details: activity.details,
		state: activity.state,
		timestamps: isObject(timestamps) ? { start: millis(timestamps.start), end: millis(timestamps.end) } : undefined,
		assets: isObject(assets)
			? {
					large_image: assetImage(assets.large_image, clientId, app),
					large_text: assets.large_text,
					small_image: assetImage(assets.small_image, clientId, app),
					small_text: assets.small_text,
				}
			: undefined,
	});
}

// Discord's SDK sends Unix seconds and some libraries milliseconds: below 10¹² (2001, in milliseconds) it's seconds.
const millis = (time: unknown) => (typeof time === "number" && time < 1e12 ? time * 1000 : time);

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

/** Where each connection's activity goes: the IPC apps' (IpcActivities), each connection a client of its own. */
export interface ActivitySink {
	set(client: object, activity: ActivityPayload | null): void;
	clear(client: object): void;
}

export interface DiscordPipeOptions {
	/** Where Duvet listens: discord-ipc-0. */
	path: string;
	/** Where Discord listens when it runs, the lowest first: discord-ipc-1 to -9. The first that answers is Discord. */
	discordPaths: string[];
	activities: ActivitySink;
	apps?: Pick<DiscordApps, "lookup">;
	/** Whether the path is a file, a Unix socket: one a process that ended left is removed before listening, and Duvet's
	 * own once it lets go. */
	socketFile?: boolean;
	retryMs?: number;
	/** How long an activity whose application wasn't named, or whose images weren't listed, waits to be looked up again. */
	appRetryMs?: number;
	discordCheckMs?: number;
	handshakeMs?: number;
	log?: (line: string) => void;
}

/** How long Duvet waits to try discord-ipc-0 again, while something else holds it. */
export const RETRY_PIPE_MS = 30_000;
/** How often Duvet looks for Discord while it answers connections itself. */
export const DISCORD_CHECK_MS = 5_000;
/** How long a connection may go without its handshake. */
export const HANDSHAKE_MS = 10_000;
// How long an activity whose lookup failed waits to be looked up again: just past the lookup's own wait, before which it
// answers from what it kept.
const APP_RETRY_MS = RETRY_APP_MS + 1_000;
// How long the activity of a connection Duvet ended (Discord came up, or Discord's side ended) waits for the game's
// next connection, which a game that sends its activity only when it changes, as osu! does, doesn't send again: Duvet
// shows it from then on, and sends it to Discord (GameLink.sendAgain).
const CARRY_MS = 60_000;
// How long a connection to one of Discord's pipes may take to open.
const CONNECT_MS = 1_000;
/** The most bytes that may wait to go out on a socket that doesn't read them: past it, the connection is closed. */
export const MAX_WAITING_BYTES = 1 << 20;

// What Discord answers a handshake with: its user stands for no account.
const READY = {
	cmd: "DISPATCH",
	evt: "READY",
	nonce: null,
	data: {
		v: 1,
		config: { cdn_host: "cdn.discordapp.com", api_endpoint: "//discord.com/api", environment: "production" },
		user: {
			id: "1000000000000000000",
			username: "duvet",
			discriminator: "0",
			global_name: "Duvet",
			avatar: null,
			bot: false,
			flags: 0,
			premium_type: 0,
		},
	},
};

/**
 * Discord's IPC pipe, held by Duvet: start() takes it, or tries again every retryMs while something else holds it, and
 * stop() lets go of it, ending its connections and their activities, so that Discord can take it. Both may be called
 * again, in any order, as the switch is turned.
 */
export class DiscordPipe {
	readonly apps: Pick<DiscordApps, "lookup">;
	readonly activities: ActivitySink;
	readonly handshakeMs: number;
	readonly appRetryMs: number;
	readonly log: (line: string) => void;
	private readonly links = new Set<GameLink>();
	private readonly answered = new Set<GameLink>();
	// The activities of the connections Duvet ended, by application, for each game's next connection (carry): each as
	// its SET_ACTIVITY's arguments, and whether Discord is to be sent it.
	private readonly carried = new Map<string, Carried & { until: number }>();
	// The connections Bun has open on the pipe, until each one's close: one still open keeps the pipe's name.
	private readonly sockets = new Set<Socket<GameLink>>();
	private released: Promise<void> = Promise.resolve();
	private release: (() => void) | null = null;
	private server: UnixSocketListener<GameLink> | null = null;
	private taking: Promise<boolean> | null = null;
	private wanted = false;
	private saidTaken = false;
	private retry: ReturnType<typeof setTimeout> | undefined;
	private watch: ReturnType<typeof setInterval> | undefined;
	private looking = false;
	private nextId = 1;

	constructor(private readonly options: DiscordPipeOptions) {
		this.apps = options.apps ?? new DiscordApps();
		this.activities = options.activities;
		this.handshakeMs = options.handshakeMs ?? HANDSHAKE_MS;
		this.appRetryMs = options.appRetryMs ?? APP_RETRY_MS;
		this.log = options.log ?? ((line) => console.log(`[Discord IPC] ${line}`));
	}

	/** Whether Duvet listens on the pipe now. */
	get listening(): boolean {
		return this.server !== null;
	}

	/** Takes the pipe, or tries again later: whether Duvet listens on it now. */
	start(): Promise<boolean> {
		this.wanted = true;
		return this.attempt();
	}

	stop() {
		this.wanted = false;
		clearTimeout(this.retry);
		clearInterval(this.watch);
		this.watch = undefined;
		this.carried.clear();
		for (const link of [...this.links]) link.close();
		if (!this.server) return;
		// In the Bun the app ships (1.3.9), stop(true) leaves a connected pipe open, and listening again while one is
		// open kills the process: each one is closed here, and the pipe is taken again only once all of them have.
		this.server.stop();
		this.server = null;
		if (this.sockets.size) this.released = new Promise((resolve) => (this.release = resolve));
		for (const socket of this.sockets) socket.terminate();
		if (this.options.socketFile) this.removeFile();
		this.log(`let go of ${this.options.path}`);
	}

	private attempt(): Promise<boolean> {
		return (this.taking ??= this.take().finally(() => (this.taking = null)));
	}

	private async take(): Promise<boolean> {
		await this.released;
		if (!this.wanted || this.server) return this.server !== null;
		const { path } = this.options;
		const free = await freeToListen(path, this.options.socketFile ?? false);
		if (!this.wanted) return false;
		if (free && this.listen()) return true;
		if (!free && !this.saidTaken) {
			this.saidTaken = true;
			const every = (this.options.retryMs ?? RETRY_PIPE_MS) / 1000;
			this.log(`${path} is taken (Discord, or another Duvet): trying again every ${every} s`);
		}
		// One try waiting at a time, however often the page turns the switch on meanwhile.
		clearTimeout(this.retry);
		this.retry = setTimeout(() => void this.attempt(), this.options.retryMs ?? RETRY_PIPE_MS);
		return false;
	}

	private listen(): boolean {
		const { path } = this.options;
		if (this.options.socketFile) this.removeFile();
		try {
			this.server = Bun.listen<GameLink>({
				unix: path,
				socket: {
					open: (socket) => {
						this.sockets.add(socket);
						const link = new GameLink(socket, this, this.nextId++);
						socket.data = link;
						this.links.add(link);
						this.findDiscord(link).then(
							(discord) => link.decide(discord),
							() => link.decide(null),
						);
					},
					data: (socket, chunk) => socket.data.fromGame(chunk),
					drain: (socket) => socket.data.drainGame(),
					close: (socket) => {
						this.sockets.delete(socket);
						socket.data?.close();
						if (!this.sockets.size) this.release?.();
					},
					error: (_socket, err) => this.log(`a connection failed: ${err.message}`),
				},
			});
		} catch (err) {
			this.log(`can't listen on ${path}: ${err}`);
			return false;
		}
		this.saidTaken = false;
		this.log(`listening on ${path}`);
		return true;
	}

	private removeFile() {
		try {
			rmSync(this.options.path, { force: true });
		} catch (err) {
			this.log(`couldn't remove ${this.options.path}: ${err}`);
		}
	}

	/** The first of Discord's pipes that answers, connected to for link's relay, or null when none does. */
	private async findDiscord(link?: GameLink): Promise<Socket | null> {
		const handlers: SocketHandler<undefined> = {
			data: (socket, chunk) => link?.fromDiscord(socket, chunk),
			drain: (socket) => link?.drainDiscord(socket),
			close: (socket) => link?.discordClosed(socket),
			error: (_socket, err) => this.log(`Discord's pipe failed: ${err.message}`),
		};
		for (const path of this.options.discordPaths) {
			const socket = await connectWithin(path, handlers, CONNECT_MS);
			if (socket) return socket;
		}
		return null;
	}

	/** link is answered here, as Discord isn't running: it's ended once Discord is. */
	answeredHere(link: GameLink) {
		this.answered.add(link);
		const every = this.options.discordCheckMs ?? DISCORD_CHECK_MS;
		this.watch ??= setInterval(() => {
			this.lookForDiscord().catch((err: unknown) => this.log(`looking for Discord failed: ${err}`));
		}, every);
	}

	forget(link: GameLink) {
		this.links.delete(link);
		this.answered.delete(link);
	}

	/** The last activity of a connection Duvet ended, for the game's next connection with clientId, CARRY_MS at most. */
	carry(clientId: string, activity: Carried) {
		const now = performance.now();
		for (const [id, kept] of this.carried) if (kept.until <= now) this.carried.delete(id);
		this.carried.set(clientId, { ...activity, until: now + CARRY_MS });
	}

	/** The activity carried for clientId's new connection, once: null when there's none, or it's too old. */
	takeCarried(clientId: string): Carried | null {
		const kept = this.carried.get(clientId);
		this.carried.delete(clientId);
		return kept && kept.until > performance.now() ? kept : null;
	}

	private async lookForDiscord() {
		if (this.looking) return;
		if (!this.answered.size) {
			clearInterval(this.watch);
			this.watch = undefined;
			return;
		}
		this.looking = true;
		try {
			const discord = await this.findDiscord();
			discord?.end();
			if (!discord || !this.server) return;
			this.log(`Discord is up: ending ${this.answered.size} connection(s) answered here, to reconnect through it`);
			// Their activities wait for their games' next connections, through Discord.
			for (const link of [...this.answered]) link.close(undefined, true);
		} finally {
			this.looking = false;
		}
	}
}

/** An activity on its way to its game's next connection. */
interface Carried {
	/** Its SET_ACTIVITY's arguments as the game sent them: its pid and its activity. */
	args: Record<string, unknown>;
	/** Whether Discord is sent it: not one Discord didn't take from Duvet before. */
	forDiscord: boolean;
}

// What a peer said, for the log: a number, or a string's start with nothing but printable ASCII.
function printable(said: unknown): string {
	if (typeof said === "number") return String(said);
	return typeof said === "string" ? said.slice(0, 200).replace(/[^\x20-\x7e]/g, "?") : "?";
}

/** One game's connection to Duvet's pipe: relayed to Discord's, or answered here when Discord doesn't run. */
class GameLink {
	closed = false;
	private mode: "deciding" | "relayed" | "answered" = "deciding";
	// The game's bytes before Duvet knows whether Discord runs.
	private early: Uint8Array[] = [];
	private earlyBytes = 0;
	private readonly frames = new FrameReader();
	private clientId: string | null = null;
	private activityChanges = 0;
	// The arguments of the game's last SET_ACTIVITY as it sent them, its pid and its activity: to look up again, or to
	// carry to its next connection. null when it has no activity.
	private lastActivity: Record<string, unknown> | null = null;
	// The arguments carried to this connection, until Discord is sent them or the game sends its own (sendAgain).
	private again: Record<string, unknown> | null = null;
	// The arguments Discord was sent by Duvet and hasn't taken: it answered nothing yet, refused them, or ended the
	// connection, perhaps over them. They're carried on for Duvet to show, and not for Discord, which a game's every
	// connection would send them to, and end over them, otherwise.
	private untaken: Record<string, unknown> | null = null;
	// Discord's bytes while its answer to the frame Duvet sent it is awaited: that answer isn't the game's.
	private ownAnswer: AnswerFilter | null = null;
	private appRetry: ReturnType<typeof setTimeout> | undefined;
	private discord: Socket | null = null;
	private toDiscord: Outbox | null = null;
	// What Discord sent the game: read to know whether Duvet can answer it once Discord's side ends.
	private readonly discordFrames = new FrameReader();
	private discordSpoke = false;
	private discordReady = false;
	private discordUnclear = false;
	private readonly toGame: Outbox;
	private readonly handshakeTimer: ReturnType<typeof setTimeout>;

	constructor(
		private readonly game: Socket<GameLink>,
		private readonly pipe: DiscordPipe,
		private readonly id: number,
	) {
		this.toGame = new Outbox(game, () => this.close("it doesn't read what it's sent"));
		this.handshakeTimer = setTimeout(() => this.close("no handshake"), pipe.handshakeMs);
	}

	/** Whether Discord runs, which the game's bytes so far waited for: its connection, or null. */
	decide(discord: Socket | null) {
		if (this.closed) {
			discord?.end();
			return;
		}
		if (discord) {
			this.discord = discord;
			this.toDiscord = new Outbox(discord, () => this.close("Discord doesn't read what it's sent"));
			this.mode = "relayed";
		} else {
			this.mode = "answered";
			this.pipe.answeredHere(this);
		}
		const early = this.early;
		this.early = [];
		for (const chunk of early) this.fromGame(chunk);
	}

	fromGame(chunk: Uint8Array) {
		if (this.closed) return;
		if (this.mode === "deciding") {
			this.early.push(chunk.slice());
			this.earlyBytes += chunk.length;
			if (this.earlyBytes > MAX_WAITING_BYTES) this.close("too much before Discord was looked for");
			return;
		}
		this.toDiscord?.send(chunk);
		const frames = this.frames.push(chunk);
		if (!frames) return this.close(`a frame over ${MAX_FRAME_BYTES} bytes`);
		for (const frame of frames) {
			if (this.closed) return;
			this.handle(frame);
		}
		this.sendAgain();
	}

	fromDiscord(socket: Socket, chunk: Uint8Array) {
		if (socket !== this.discord || this.closed) return;
		const forGame = this.ownAnswer ? this.withoutOwnAnswer(this.ownAnswer, chunk) : chunk;
		if (forGame.length) this.toGame.send(forGame);
		if (this.discordUnclear) return;
		const frames = this.discordFrames.push(chunk);
		// One too long to follow, or Discord's own close of the connection: the game isn't Duvet's to answer then.
		if (!frames) this.discordUnclear = true;
		for (const frame of frames ?? []) {
			this.discordSpoke = true;
			if (frame.op === Op.Close) this.discordUnclear = true;
			else if (frame.op === Op.Frame && isObject(frame.message) && frame.message.evt === "READY")
				this.discordReady = true;
		}
		this.sendAgain();
	}

	/** Sends Discord the activity carried to this connection, which the game may not send again (#609): as the game
	 * sent it, with its pid, under a nonce of Duvet's own, whose answer is kept from the game. Once Discord said READY,
	 * and between two frames each way, so that neither side's bytes are cut; never once the game sent an activity
	 * itself, which is newer. */
	private sendAgain() {
		if (!this.again || !this.toDiscord || this.closed || !this.discordReady || this.discordUnclear) return;
		if (this.frames.pending || this.discordFrames.pending) return;
		const nonce = `duvet-${crypto.randomUUID()}`;
		const args = this.again;
		const frame = encodeFrame(Op.Frame, { cmd: "SET_ACTIVITY", args, nonce });
		this.again = null;
		// Written out again, with Duvet's nonce, it may be longer than the game's frame was: no frame goes over the most
		// a game's own may have.
		if (frame.length > 8 + MAX_FRAME_BYTES) {
			return this.pipe.log(`#${this.id} (${this.clientId}): its last activity is too long to send Discord again`);
		}
		this.toDiscord.send(frame);
		this.untaken = args;
		this.ownAnswer = new AnswerFilter(nonce);
		this.pipe.log(`#${this.id} (${this.clientId}): sent Discord the activity its last connection had`);
	}

	// chunk of Discord's without its answer to Duvet's frame. Once that came, Discord's bytes go as they come again.
	private withoutOwnAnswer(filter: AnswerFilter, chunk: Uint8Array): Uint8Array {
		const forGame = filter.push(chunk);
		if (!filter.done) return forGame;
		this.ownAnswer = null;
		// No answer when the filter gave up on a frame too long to follow.
		if (!isObject(filter.answer)) return forGame;
		const { evt, data } = filter.answer;
		if (evt !== "ERROR") {
			this.untaken = null;
			return forGame;
		}
		const { code, message } = isObject(data) ? data : ({} as Record<string, unknown>);
		const why = `${printable(code)} ${printable(message)}`;
		this.pipe.log(`#${this.id} (${this.clientId}): Discord refused the activity sent again: ${why}`);
		return forGame;
	}

	drainGame() {
		this.toGame.flush();
	}

	drainDiscord(socket: Socket) {
		if (socket === this.discord) this.toDiscord?.flush();
	}

	/** Discord ended its side: it quit, or is restarting. Duvet answers the game from then on, which keeps its connection
	 * and its activity, once the game has had Discord's READY and Discord's bytes stopped between two frames. Otherwise
	 * the game's connection ends, and its activity waits for its next one. */
	discordClosed(socket: Socket) {
		if (socket !== this.discord || this.closed) return;
		if (!this.clientId || !this.discordSpoke || this.discordUnclear || this.discordFrames.pending) {
			return this.close("Discord ended it", true);
		}
		this.discord = null;
		this.toDiscord = null;
		this.again = null;
		this.ownAnswer = null;
		this.mode = "answered";
		this.pipe.answeredHere(this);
		this.pipe.log(`#${this.id} (${this.clientId}): Discord ended its side, so it's answered here from now on`);
	}

	/** Ends the connection, and its activity: carried to the game's next connection when Duvet is the one ending it. */
	close(why?: string, carry = false) {
		if (this.closed) return;
		this.closed = true;
		clearTimeout(this.handshakeTimer);
		clearTimeout(this.appRetry);
		this.pipe.forget(this);
		if (carry && this.clientId && this.lastActivity) {
			const forDiscord = this.lastActivity !== this.untaken;
			this.pipe.carry(this.clientId, { args: this.lastActivity, forDiscord });
		}
		if (this.activityChanges) this.pipe.activities.clear(this);
		if (why) this.pipe.log(`#${this.id} (${this.clientId ?? "before its handshake"}) closed: ${why}`);
		this.game.end();
		this.discord?.end();
	}

	// What the game sends, relayed or not: its handshake names its application, and its activities are copied. Answered
	// here, it gets Discord's answers too.
	private handle({ op, message }: Frame) {
		const body = isObject(message) ? message : {};
		if (op === Op.Handshake) {
			if (this.clientId) return;
			if (!isSnowflake(body.client_id)) {
				if (this.mode !== "answered") return;
				this.send(Op.Close, { code: 4000, message: "Invalid Client ID" });
				return this.close("a handshake without a client ID");
			}
			this.clientId = body.client_id;
			clearTimeout(this.handshakeTimer);
			// Its name and images, ahead of its first activity.
			void this.pipe.apps.lookup(this.clientId);
			if (this.mode === "answered") this.send(Op.Frame, READY);
			// The activity its last connection had, when Duvet ended that one: the game may not send it again, so Duvet
			// shows it, and sends it to Discord when this connection goes through it.
			const carried = this.pipe.takeCarried(this.clientId);
			if (!carried) return;
			this.copyActivity(this.clientId, carried.args);
			if (!carried.forDiscord) this.untaken = carried.args;
			else if (this.mode === "relayed") this.again = carried.args;
			return;
		}
		if (op === Op.Frame && this.clientId && body.cmd === "SET_ACTIVITY") {
			// The game's own, which Discord has from it: the one carried is older.
			this.again = null;
			this.copyActivity(this.clientId, body.args);
		}
		if (this.mode === "answered") this.answer(op, message, body);
	}

	private answer(op: number, message: unknown, body: Record<string, unknown>) {
		if (op === Op.Ping) return this.send(Op.Pong, message);
		if (op === Op.Close) return this.close();
		if (op !== Op.Frame) return;
		if (!this.clientId) return this.close("a command before its handshake");
		const { cmd, evt } = body;
		const nonce = body.nonce ?? null;
		const args = isObject(body.args) ? body.args : {};
		if (cmd === "SET_ACTIVITY") this.send(Op.Frame, { cmd, data: args.activity ?? null, evt: null, nonce });
		// With the event, as Discord answers: answered with none, osu!'s library (Lachee's DiscordRPC) sends nothing more.
		else if (cmd === "SUBSCRIBE" || cmd === "UNSUBSCRIBE")
			this.send(Op.Frame, { cmd, data: { evt }, evt: null, nonce });
		// Anything else takes Discord itself.
		else this.send(Op.Frame, { cmd, data: { code: 4002, message: "Invalid command" }, evt: "ERROR", nonce });
	}

	private copyActivity(clientId: string, args: unknown) {
		const change = ++this.activityChanges;
		clearTimeout(this.appRetry);
		const activity = isObject(args) ? args.activity : undefined;
		this.lastActivity = isObject(args) && isObject(activity) ? args : null;
		if (!isObject(activity)) return this.pipe.activities.clear(this);
		this.pipe.apps.lookup(clientId).then(
			(app) => {
				// A newer one came meanwhile, or the connection ended.
				if (this.closed || change !== this.activityChanges) return;
				this.pipe.activities.set(this, duvetActivity(activity, clientId, app));
				// Looked up again later when its application wasn't named or its images weren't listed: the game may
				// never send it again.
				if (!app?.assets) {
					this.appRetry = setTimeout(() => this.copyActivity(clientId, args), this.pipe.appRetryMs);
				}
			},
			(err: unknown) => this.pipe.log(`#${this.id} (${clientId}): its application wasn't looked up: ${err}`),
		);
	}

	private send(op: number, payload: unknown) {
		this.toGame.send(encodeFrame(op, payload));
	}
}

/** Discord's bytes on their way to a game while Discord's answer to a frame of Duvet's own, by its nonce, is awaited:
 * whole frames only, and not that one, which the game never asked for. Once it came, or a frame is over
 * MAX_FRAME_BYTES, too long to follow, the bytes go as they come. It starts between two of Discord's frames. */
export class AnswerFilter {
	/** Whether the bytes go as they come from now on: nothing is held then. */
	done = false;
	/** Discord's answer, once it came. */
	answer: unknown;
	// Part of a frame, at most 8 + MAX_FRAME_BYTES of it.
	private held = new Uint8Array(0);
	private readonly decoder = new TextDecoder();

	constructor(private readonly nonce: string) {}

	/** The bytes for the game that chunk completes: those held before it go first. */
	push(chunk: Uint8Array): Uint8Array {
		if (this.done) return chunk;
		const all = new Uint8Array(this.held.length + chunk.length);
		all.set(this.held);
		all.set(chunk, this.held.length);
		let at = 0;
		while (all.length - at >= 8) {
			const length = new DataView(all.buffer, at + 4, 4).getUint32(0, true);
			if (length > MAX_FRAME_BYTES) return this.finish(all);
			const end = at + 8 + length;
			if (end > all.length) break;
			if (this.isAnswer(all.subarray(at, end))) {
				all.copyWithin(at, end);
				return this.finish(all.subarray(0, all.length - (end - at)));
			}
			at = end;
		}
		this.held = all.slice(at);
		return all.subarray(0, at);
	}

	private finish(rest: Uint8Array): Uint8Array {
		this.done = true;
		this.held = new Uint8Array(0);
		return rest;
	}

	private isAnswer(frame: Uint8Array): boolean {
		if (new DataView(frame.buffer, frame.byteOffset, 4).getUint32(0, true) !== Op.Frame) return false;
		try {
			const message: unknown = JSON.parse(this.decoder.decode(frame.subarray(8)));
			if (!isObject(message) || message.nonce !== this.nonce) return false;
			this.answer = message;
			return true;
		} catch {
			return false;
		}
	}
}

/** What goes out on a socket, in order: Bun's sockets take what they can and leave the rest to their caller. */
export class Outbox {
	private waiting: Uint8Array[] = [];
	private bytes = 0;

	constructor(
		private readonly socket: { write(data: Uint8Array): number },
		private readonly tooMuch: () => void,
	) {}

	send(data: Uint8Array) {
		let rest = data;
		if (!this.waiting.length) {
			const wrote = this.socket.write(data);
			if (wrote < 0 || wrote === data.length) return; // closed, or all of it went
			rest = data.subarray(wrote);
		}
		this.waiting.push(rest.slice());
		this.bytes += rest.length;
		if (this.bytes > MAX_WAITING_BYTES) this.tooMuch();
	}

	flush() {
		while (this.waiting.length) {
			const next = this.waiting[0];
			const wrote = this.socket.write(next);
			if (wrote < 0) {
				this.waiting = [];
				this.bytes = 0;
				return;
			}
			this.bytes -= wrote;
			if (wrote < next.length) {
				this.waiting[0] = next.subarray(wrote);
				return;
			}
			this.waiting.shift();
		}
	}
}

/**
 * Whether Duvet may listen on path, as it asks of every pipe it listens on (index.ts's IPC and notification pipes too):
 * a connection to it fails because it isn't there (ENOENT), or, for a socket file, because nothing listens on it
 * (ECONNREFUSED: a process that ended left it). A Windows pipe that refuses still has connections open, with no one
 * listening (its owner letting go of it): in the Bun the app ships (1.3.9), listening there, as on a pipe that answers,
 * kills the process past any try (#188). Anything else, no answer included (#604), is taken for held.
 */
export function freeToListen(path: string, socketFile: boolean): Promise<boolean> {
	const answer = Bun.connect({ unix: path, socket: { data() {} } }).then(
		(socket) => {
			socket.end();
			return false;
		},
		(err: unknown) => {
			const code = err instanceof Error && "code" in err ? err.code : undefined;
			return code === "ENOENT" || (socketFile && code === "ECONNREFUSED");
		},
	);
	// Such a pipe also keeps the connection waiting for one of its instances, 30 s at most: it's taken all the same.
	return Promise.race([answer, Bun.sleep(CONNECT_MS).then(() => false)]);
}

// A connection to path, or null when it fails or doesn't open within ms. One that opens after that is ended.
async function connectWithin(path: string, socket: SocketHandler<undefined>, ms: number): Promise<Socket | null> {
	const attempt = Bun.connect({ unix: path, socket }).catch(() => null);
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), ms)));
	const first = await Promise.race([attempt, late]);
	clearTimeout(timer);
	if (!first) void attempt.then((opened) => opened?.end());
	return first;
}
