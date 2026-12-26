import { afterEach, describe, expect, test } from "bun:test";
import type { ForwardTarget } from "$lib/forward";
import type { Message } from "$lib/types";
import type { EnginePlatform } from "./engine.svelte";
import { toEngine, type EngineEvent } from "./events";
import { filesOn, firstDevice, rejection, testHost, until, useFake } from "./testing/engines";
import { FakeApi } from "./testing/fake-api";
import { coreLibrary } from "./testing/host-bun";
import { useXHR } from "./testing/xhr";

// The engine's module and the stores it reaches are .svelte.ts modules whose $state only Svelte's compiler knows: here
// it's the value itself, set before they load.
Object.assign(globalThis, { $state: <T>(value: T) => value });
const page = await import("./engine.svelte");
const { e2eApi } = await import("$lib/api/e2e");
const { sessionApi } = await import("$lib/api/api");
const { deliverAll, deliveryTo } = await import("$lib/forward");
const { forwardSender } = await import("$lib/forward-send");
const { Forwarding } = await import("$lib/forwarding.svelte");
const { conversations } = await import("$lib/stores.svelte");

// A forward from one conversation to another (#375), through the page's real engine on the fake API: decrypted here,
// sealed again for the other conversation, and read there by its members, its file under a key of its own.
const SLOW = 180_000;
const platform = (given: Partial<EnginePlatform>): EnginePlatform => ({
	desktop: true,
	desktopHost: () => Promise.reject(new Error("no desktop host here")),
	webHost: () => Promise.reject(new Error("no web host here")),
	missing: () => [],
	persist: () => undefined,
	...given,
});
useXHR();
afterEach(() => page.stopEngine());

/**
 * Ana's page, its engine on the fake API with its gateway's events, in a DM with Bo and another with Cleo, whose devices
 * are engines of their own. What the page posts is kept, by its path.
 */
async function anasPage() {
	const fake = new FakeApi();
	const posted: Promise<{ path: string; body: string }>[] = [];
	useFake(fake, (request) => {
		if (request.method !== "POST" || !request.url.endsWith("/messages")) return;
		posted.push(request.text().then((body) => ({ path: new URL(request.url).pathname, body })));
	});
	const [ana, bo, cleo] = [fake.addUser(), fake.addUser(), fake.addUser()];
	const { token } = fake.signIn(ana);
	localStorage.setItem("duvet_session_token", token);
	const b = await firstDevice(fake, bo);
	const c = await firstDevice(fake, cleo);
	const host = testHost();
	await page.startEngine(ana, platform({ desktopHost: async () => host }));
	await page.makeIdentity();
	await page.keySaved();
	const { device_id } = await host.handle<{ device_id: string }>({ cmd: "status" });
	let hangUp = () => {};
	/** A gateway session of the page's, whose READY comes first, as each one's after a cut does. */
	const ready = () => {
		hangUp();
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the fake's events are the API's, as the gateway hands them on
		hangUp = fake.connect(token, device_id, (event) => toEngine(event as EngineEvent));
	};
	ready();
	const withBo = fake.addConversation({ type: "dm", members: [ana, bo] });
	const withCleo = fake.addConversation({ type: "dm", members: [ana, cleo] });
	const api = e2eApi(sessionApi({ token, sessionToken: null }));
	conversations.set(await api.conversations());
	const conversation = (await api.conversations()).find((conv) => conv.id === withCleo)!;
	/** A message of Ana's to Bo, as its view draws it, and what forwards it to Cleo. */
	const say = async (text: string) => {
		const sent = await page.sendEncrypted({ conversation_id: withBo, nonce: crypto.randomUUID(), text });
		if (!sent) throw new Error("the first message wasn't sent");
		const message: Message = {
			...{ id: sent.id, content: text, type: 0, author_id: ana, author_name: "ana" },
			...{ author_avatar_url: null, author_is_bot: false, created_at: sent.created_at, updated_at: sent.created_at },
		};
		return message;
	};
	const toCleo: ForwardTarget = { kind: "conversation", id: withCleo, name: "Cleo", conversation };
	/** The texts Cleo's device reads in the DM, in its order, once it has read them all. */
	const cleoReads = async () => {
		const entries = (await c.api.queue(withCleo, 0)).entries.filter((entry) => entry.kind === "message");
		const ids = entries.map((entry) => entry.message_id!);
		let rows: Awaited<ReturnType<typeof c.engine.messages>> = [];
		await until(async () => {
			rows = await c.engine.messages(withCleo, ids);
			return ids.every((id) => rows.find((row) => row.message_id === id)?.status === "ok");
		});
		return ids.map((id) => rows.find((row) => row.message_id === id)?.text);
	};
	const messages = { method: "POST", path: `/api/users/@me/conversations/${withCleo}/messages` };
	return { fake, ana, bo, b, c, withBo, withCleo, api, posted, ready, say, toCleo, messages, cleoReads };
}

describe.skipIf(!coreLibrary)("a conversation's message forwarded to another", () => {
	test(
		"is read there, its text and its file, by who never saw the first one, and mentions nobody",
		async () => {
			const { ana, bo, b, c, withBo, withCleo, api, posted, toCleo } = await anasPage();

			// The message in the DM with Bo, as its view draws it: its text and its file, which this device can open.
			const text = `the plan, <@${bo}>`;
			const bytes = new TextEncoder().encode("what we agreed on");
			const sent = await page.sendEncrypted({
				...{ conversation_id: withBo, nonce: crypto.randomUUID(), text },
				files: [{ file: new Blob([bytes]), name: "plan.txt" }],
			});
			if (!sent) throw new Error("the first message wasn't sent");
			const [first] = await filesOn(b, withBo, sent.id);
			const { attachments } = await api.message(withBo, sent.id);
			const { url, ...listed } = attachments![0]!;
			const message: Message = {
				...{ id: sent.id, content: text, type: 0, author_id: ana, author_name: "ana" },
				...{ author_avatar_url: null, author_is_bot: false, created_at: sent.created_at, updated_at: sent.created_at },
				attachments: [{ ...listed, filename: "plan.txt", sealed: { ...first!, url: url ?? null } }],
			};

			const delivery = deliveryTo(toCleo);
			const sender = forwardSender({ message, spaceId: "", channelId: withBo }, "for you");
			await deliverAll([delivery], sender, new AbortController().signal);
			expect([delivery.status, delivery.error]).toEqual(["sent", ""]);

			await until(
				async () => (await c.api.queue(withCleo, 0)).entries.filter((e) => e.kind === "message").length === 2,
			);
			const ids = (await c.api.queue(withCleo, 0)).entries
				.filter((e) => e.kind === "message")
				.map((e) => e.message_id!);
			const [copied] = await filesOn(c, withCleo, ids[0]!);
			const reads = async (id: string) => {
				const [row] = await c.engine.messages(withCleo, [id]);
				return row?.status === "ok" ? row.text : null;
			};
			await until(async () => (await reads(ids[1]!)) !== null);
			// The message, then the note.
			expect([await reads(ids[0]!), await reads(ids[1]!)]).toEqual([text, "for you"]);
			// Its file is another, under a key of its own, with the bytes and the name the first one had.
			expect(copied).toMatchObject({ name: "plan.txt", size: bytes.length, sha256: first!.sha256 });
			expect([copied!.id === first!.id, copied!.key === first!.key]).toEqual([false, false]);
			const theirs = await c.api.message(withCleo, ids[0]!);
			const sealed = await c.api.sealedFile(theirs.attachments![0]!.url!, bytes.length + 4096);
			const plain = await c.engine.openFile(copied!.key, copied!.id, new Blob([new Uint8Array(sealed)]));
			expect(new Uint8Array(await plain.arrayBuffer())).toEqual(bytes);

			// Nothing went in the clear, and the copy told nobody they were mentioned, as the first one told Bo.
			const bodies = await Promise.all(posted);
			for (const { body } of bodies) expect(body).not.toMatch(/the plan|for you|plan\.txt|agreed/);
			const naming = bodies.filter(({ body }) => body.includes(bo)).map(({ path }) => path);
			expect(naming).toEqual([expect.stringContaining(withBo)]);
		},
		SLOW,
	);

	// The engine keeps a message that fails and sends it with the next one there, a READY or the pause's end: the chat
	// says so of its own, and a forward's row says it wasn't sent.
	test(
		"goes only when it's asked for once it failed, whatever the chat sends meanwhile",
		async () => {
			const { fake, withBo, withCleo, ready, say, toCleo, messages, cleoReads } = await anasPage();
			const sender = forwardSender({ message: await say("the plan"), spaceId: "", channelId: withBo }, "for you");
			const forwarding = new Forwarding([toCleo], sender);
			fake.cutRequest(messages);
			expect(await forwarding.send()).toBe(false);
			// The chat's own, cut on its way too, goes with the next READY.
			fake.cutRequest(messages);
			await rejection(
				page.sendEncrypted({ conversation_id: withCleo, nonce: crypto.randomUUID(), text: "the chat's" }),
			);
			ready();
			await until(async () => (await page.pendingEncrypted(withCleo)).length === 0);
			expect(await cleoReads()).toEqual(["the chat's"]);
			// Try again sends it, then its note.
			expect(await forwarding.send()).toBe(true);
			expect(await cleoReads()).toEqual(["the chat's", "the plan", "for you"]);
		},
		SLOW,
	);

	test(
		"goes no more once its dialog closes, which tells of one the API had taken",
		async () => {
			const { fake, withBo, withCleo, ready, say, toCleo, messages, cleoReads } = await anasPage();
			const request = { message: await say("the plan"), spaceId: "", channelId: withBo };
			const unsent = new Forwarding([toCleo], forwardSender(request, ""));
			fake.cutRequest(messages);
			expect(await unsent.send()).toBe(false);
			expect(await unsent.close()).toEqual([]);
			// Its answer is lost: its row says it failed too, and Cleo has it.
			const taken = new Forwarding([toCleo], forwardSender(request, "for you"));
			fake.loseAnswer(messages);
			expect(await taken.send()).toBe(false);
			expect(await taken.close()).toEqual([toCleo]);
			ready();
			await page.sendEncrypted({ conversation_id: withCleo, nonce: crypto.randomUUID(), text: "the chat's" });
			expect(await cleoReads()).toEqual(["the plan", "the chat's"]);
		},
		SLOW,
	);

	test(
		"goes as the message is by then: edited since the dialog opened, as edited; deleted, not at all",
		async () => {
			const { withBo, say, toCleo, cleoReads } = await anasPage();
			const message = await say("the plan");
			const forward = async () => {
				const forwarding = new Forwarding([toCleo], forwardSender({ message, spaceId: "", channelId: withBo }, ""));
				await forwarding.send();
				return forwarding.deliveries.map(({ status, error }) => [status, error]);
			};
			await page.editEncrypted(withBo, message.id, "another plan");
			expect(await forward()).toEqual([["sent", ""]]);
			// Gone from this device at once, and from the API with its answer.
			await page.deleteEncrypted(withBo, message.id);
			expect(await forward()).toEqual([["failed", "Message not found"]]);
			expect(await cleoReads()).toEqual(["another plan"]);
		},
		SLOW,
	);

	test(
		"is cancelled at once while the engine is busy with something else, and doesn't go after it",
		async () => {
			const { fake, c, withBo, withCleo, say, toCleo, cleoReads } = await anasPage();
			const sender = forwardSender({ message: await say("the plan"), spaceId: "", channelId: withBo }, "for you");
			await page.sendEncrypted({ conversation_id: withCleo, nonce: crypto.randomUUID(), text: "the chat's" });
			// The engine's turn waits for an answer that doesn't come until another request does.
			fake.gather({ method: "GET", path: `/api/users/@me/conversations/${withCleo}/mls/queue` }, 2);
			const busy = page.discardEncrypted(withCleo, crypto.randomUUID());
			const forwarding = new Forwarding([toCleo], sender);
			const sent = forwarding.send();
			await new Promise((resolve) => setTimeout(resolve, 200));
			const closed = forwarding.close();
			expect(await Promise.race([sent, new Promise((resolve) => setTimeout(resolve, 2_000, "waiting"))])).toBe(false);
			await c.api.queue(withCleo, 0);
			await busy;
			expect(await closed).toEqual([]);
			expect(await cleoReads()).toEqual(["the chat's"]);
		},
		SLOW,
	);
});
