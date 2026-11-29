// The gateway of the live tests (live.test.ts, interop.test.ts), as the app's connection is to its engine: identified
// with no device, then again with the one the engine registers (Ruling 30's reopen), its events handed to the engine.
import { identifyData } from "$lib/api/ws/identify";
import { getWSHostURL } from "$lib/common/common";
import type { EngineEvent, EngineEvents } from "../events";

/**
 * How often the connection says it's there, as the app's does (every 45 s there): the gateway closes a socket it hears
 * nothing from for 90 s (its wsReadTimeout), and nothing opens this one again, so its engine would hear no more events
 * (duvetchat/api#431).
 */
export const HEARTBEAT_MS = 30_000;

/** A connection to the gateway with the session's access token. `readies` says which device each READY came for. */
export function liveGateway(token: string) {
	const listeners = new Set<(event: EngineEvent) => void>();
	const readies: (string | null)[] = [];
	let socket: WebSocket | null = null;
	let beat: ReturnType<typeof setInterval> | undefined;
	/** How the last socket ended, when this side didn't close it. */
	let ended: string | null = null;
	const close = () => {
		clearInterval(beat);
		const closing = socket;
		socket = null;
		closing?.close();
	};
	const connect = (device: string | null) => {
		close();
		ended = null;
		const opened = new WebSocket(`${getWSHostURL()}/gateway?token=${encodeURIComponent(token)}`);
		socket = opened;
		let reason = "";
		opened.onopen = () => {
			if (socket !== opened) return;
			const data = { ...identifyData(token, null), ...(device ? { device_id: device } : {}) };
			opened.send(JSON.stringify({ type: "identify", data }));
			beat = setInterval(() => {
				if (opened.readyState === WebSocket.OPEN) opened.send(JSON.stringify({ type: "heartbeat", data: {} }));
			}, HEARTBEAT_MS);
		};
		opened.onmessage = (event) => {
			const message = JSON.parse(String(event.data));
			if (message.event === "close-with-reason") reason = ` (${message.code}: ${message.reason})`;
			if (message.event !== "payload" || typeof message.d?.type !== "string") return;
			if (message.d.type === "READY") readies.push(device);
			for (const listener of listeners) listener(message.d);
		};
		opened.onclose = (event) => {
			if (socket !== opened) return;
			clearInterval(beat);
			socket = null;
			ended = `closed with ${event.code}${reason}`;
			console.warn(`[live gateway] the socket of device ${device ?? "(none yet)"} ${ended}: its engine hears no more`);
		};
	};
	const events: EngineEvents = {
		listen(listener) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
	};
	/** Whether the connection is up, or how its socket ended: for what a failed wait prints. */
	const state = () => ended ?? (socket?.readyState === WebSocket.OPEN ? "open" : "not open");
	return { events, connect, readies, close, state };
}
