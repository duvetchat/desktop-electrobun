import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { FetchError } from "$lib/api/api";
import type { Delivery, ForwardSender, ForwardTarget } from "$lib/forward";

// The dialog's forwards, whose $state only Svelte's compiler knows: here it's the value itself, set before it loads.
Object.assign(globalThis, { $state: <T>(value: T) => value });
const { Forwarding } = await import("$lib/forwarding.svelte");

// What the dialog does with a message's forwards (#375): sends them, tries again those that failed, and closes, with
// what sends each one standing aside (forward-send.ts's own tests, and e2e/forwards.test.ts' with the real engine).
const chat = (id: string): ForwardTarget => ({ kind: "room", id, name: id, spaceName: "Alpha" });

/** A sender whose forwards and notes wait for the test's word: each asked for as "forward a" or "note a". */
function sending({ note = false, went = [] as string[] } = {}) {
	const asked: string[] = [];
	const words = new Map<string, { go: () => void; fail: () => void }>();
	const letGo: string[] = [];
	const ask = (what: string, signal: AbortSignal, stops: boolean) =>
		new Promise<void>((resolve, reject) => {
			asked.push(what);
			words.set(what, { go: resolve, fail: () => reject(new FetchError("500", {})) });
			if (stops) signal.addEventListener("abort", () => reject(signal.reason), { once: true });
		});
	const sender: ForwardSender = {
		// "c…" are conversations', which a Cancel stops; a room's request goes on to its answer.
		forward: ({ target }, signal) => ask(`forward ${target.id}`, signal, target.id.startsWith("c")),
		note: note ? ({ target }, signal) => ask(`note ${target.id}`, signal, true) : null,
		words: () => "why",
		letGo: async ({ target }: Delivery) => {
			letGo.push(target.id);
			return went.includes(target.id);
		},
	};
	const word = async (what: string, how: "go" | "fail" = "go") => {
		words.get(what)![how]();
		await Bun.sleep(0);
	};
	return { asked, letGo, sender, word };
}
const names = (targets: ForwardTarget[]) => targets.map(({ name }) => name);
const stands = ({ deliveries }: InstanceType<typeof Forwarding>) => deliveries.map(({ status }) => status);

let logged: ReturnType<typeof spyOn<typeof console, "error">>;
beforeEach(() => void (logged = spyOn(console, "error").mockImplementation(() => {})));
afterEach(() => logged.mockRestore());

describe("a message's forwards", () => {
	test("end well once every chat has it, and closing them then tells of nothing", async () => {
		const { asked, sender, word } = sending();
		const forwarding = new Forwarding([chat("a"), chat("b")], sender);
		const sent = forwarding.send();
		expect([forwarding.sending, asked]).toEqual([true, ["forward a", "forward b"]]);
		await word("forward a");
		await word("forward b");
		expect(await sent).toBe(true);
		expect([forwarding.sending, stands(forwarding)]).toEqual([false, ["sent", "sent"]]);
		expect(await forwarding.close()).toEqual([]);
	});

	test("tried again, only what failed is sent, with its nonces, and one at a time", async () => {
		const { asked, sender, word } = sending({ note: true });
		const forwarding = new Forwarding([chat("a"), chat("b"), chat("d")], sender);
		const nonces = forwarding.deliveries.map(({ nonce, noteNonce }) => [nonce, noteNonce]);
		const first = forwarding.send();
		await word("forward a");
		await word("note a");
		await word("forward b", "fail");
		await word("forward d");
		// Not while they're on their way: nothing is asked for twice.
		expect(await forwarding.send()).toBe(false);
		expect(asked).toHaveLength(5);
		await word("note d", "fail");
		expect(await first).toBe(false);
		expect(stands(forwarding)).toEqual(["sent", "failed", "failed"]);

		asked.length = 0;
		const again = forwarding.send();
		await word("forward b");
		await word("note b");
		await word("note d");
		expect(await again).toBe(true);
		expect(asked).toEqual(["forward b", "note d", "note b"]);
		expect(forwarding.deliveries.map(({ nonce, noteNonce }) => [nonce, noteNonce])).toEqual(nonces);
	});

	test("closed where some failed, they're let go of, and one that had gone after all is told of", async () => {
		const { letGo, sender, word } = sending({ went: ["cb"] });
		const forwarding = new Forwarding([chat("a"), chat("cb"), chat("cc")], sender);
		const sent = forwarding.send();
		await word("forward a");
		await word("forward cb", "fail");
		await word("forward cc", "fail");
		expect(await sent).toBe(false);
		// Its row said the first one was sent.
		expect(names(await forwarding.close())).toEqual(["cb"]);
		expect(letGo).toContain("cc");
	});

	test("closed with every one of them on its way, they aren't done, whatever comes of them: the close tells", async () => {
		const { sender, word } = sending();
		const forwarding = new Forwarding([chat("a")], sender);
		const sent = forwarding.send();
		const closed = forwarding.close();
		await word("forward a");
		expect([await sent, names(await closed), stands(forwarding)]).toEqual([false, ["a"], ["sent"]]);
	});

	test("cancelled, what hasn't gone stops, what's on its way ends behind, and every chat it got to is told of", async () => {
		const { asked, letGo, sender, word } = sending({ note: true, went: ["cc"] });
		const forwarding = new Forwarding(["a", "b", "ca", "cc", "e"].map(chat), sender);
		const sent = forwarding.send();
		await word("forward a");
		await word("note a");
		await word("forward ca");
		// On their way: b's message, ca's note, cc's message; and nothing yet to e.
		let told: ForwardTarget[] | null = null;
		const closed = forwarding.close().then((targets) => (told = targets));
		await Bun.sleep(0);
		// The conversations' stop at once; the room's goes on to its answer.
		expect([stands(forwarding), told]).toEqual([["sent", "sending", "failed", "failed", "failed"], null]);
		await word("forward b");
		await closed;
		expect(await sent).toBe(false);
		expect(asked).not.toContain("forward e");
		expect(asked).not.toContain("note b");
		expect(names(told!)).toEqual(["a", "b", "ca", "cc"]);
		expect(letGo).toEqual(["a", "b", "ca", "cc", "e"]);
		expect(logged).not.toHaveBeenCalled();
	});
});
