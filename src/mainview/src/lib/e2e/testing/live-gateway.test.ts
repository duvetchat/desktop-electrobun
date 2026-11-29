import { afterAll, afterEach, beforeEach, describe, expect, jest, spyOn, test } from "bun:test";
import { HEARTBEAT_MS, liveGateway } from "./live-gateway";

/** A socket of the test's: it opens and ends when the test says, and keeps what's sent on it. */
class FakeSocket {
	static readonly CONNECTING = 0;
	static readonly OPEN = 1;
	static readonly CLOSING = 2;
	static readonly CLOSED = 3;
	static made: FakeSocket[] = [];

	readyState = FakeSocket.CONNECTING;
	sent: { type: string; data: { device_id?: string } }[] = [];
	onopen: (() => void) | null = null;
	onmessage: ((event: { data: string }) => void) | null = null;
	onclose: ((event: { code: number }) => void) | null = null;

	constructor() {
		FakeSocket.made.push(this);
	}

	send(raw: string) {
		this.sent.push(JSON.parse(raw));
	}

	/** Closed by the client, which hears of it at once: a check of who closed it can't lean on its event coming late. */
	close() {
		this.end(1005);
	}

	open() {
		this.readyState = FakeSocket.OPEN;
		this.onopen?.();
	}

	end(code: number) {
		this.readyState = FakeSocket.CLOSED;
		this.onclose?.({ code });
	}

	types() {
		return this.sent.map((message) => message.type);
	}
}

const original = globalThis.WebSocket;
Object.assign(globalThis, { WebSocket: FakeSocket });
afterAll(() => void Object.assign(globalThis, { WebSocket: original }));

describe("the live tests' gateway", () => {
	const warned = spyOn(console, "warn").mockImplementation(() => {});
	beforeEach(() => {
		jest.useFakeTimers();
		FakeSocket.made = [];
		warned.mockClear();
	});
	afterEach(() => void jest.useRealTimers());

	test("says it's there well within the gateway's 90 s, which closes a socket it hears nothing from", () => {
		const gateway = liveGateway("token");
		gateway.connect(null);
		const [socket] = FakeSocket.made;
		socket!.open();
		expect(socket!.types()).toEqual(["identify"]);
		expect(HEARTBEAT_MS).toBeLessThan(90_000 / 2);
		jest.advanceTimersByTime(90_000);
		expect(socket!.types()).toEqual(["identify", "heartbeat", "heartbeat", "heartbeat"]);
		expect(gateway.state()).toBe("open");
		gateway.close();
	});

	test("opened again with the device, it identifies with it, and only the new socket says it's there", () => {
		const gateway = liveGateway("token");
		gateway.connect(null);
		FakeSocket.made[0]!.open();
		jest.advanceTimersByTime(HEARTBEAT_MS);
		gateway.connect("device-1");
		const [first, second] = FakeSocket.made;
		expect(first!.readyState).toBe(FakeSocket.CLOSED);
		second!.open();
		expect(second!.sent[0]).toMatchObject({ type: "identify", data: { device_id: "device-1" } });
		jest.advanceTimersByTime(2 * HEARTBEAT_MS);
		expect(first!.types()).toEqual(["identify", "heartbeat"]);
		expect(second!.types()).toEqual(["identify", "heartbeat", "heartbeat"]);
		// Closed here, which says nothing.
		gateway.close();
		expect(warned).not.toHaveBeenCalled();
		expect(gateway.state()).toBe("not open");
	});

	test("a socket the gateway ends is said, with its code and reason, and says nothing more", () => {
		const gateway = liveGateway("token");
		gateway.connect("device-1");
		const [socket] = FakeSocket.made;
		socket!.open();
		const reason = { event: "close-with-reason", code: 4004, reason: "session ended" };
		socket!.onmessage?.({ data: JSON.stringify(reason) });
		socket!.end(1000);
		expect(gateway.state()).toBe("closed with 1000 (4004: session ended)");
		expect(warned).toHaveBeenCalledTimes(1);
		expect(String(warned.mock.calls[0]?.[0])).toContain("device-1 closed with 1000 (4004: session ended)");
		jest.advanceTimersByTime(2 * HEARTBEAT_MS);
		expect(socket!.types()).toEqual(["identify"]);
	});
});
