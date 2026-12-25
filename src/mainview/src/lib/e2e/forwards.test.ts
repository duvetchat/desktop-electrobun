import { afterEach, describe, expect, test } from "bun:test";
import type { Message } from "$lib/types";
import type { EnginePlatform } from "./engine.svelte";
import { filesOn, firstDevice, testHost, until, useFake } from "./testing/engines";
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

describe.skipIf(!coreLibrary)("a conversation's message forwarded to another", () => {
	test(
		"is read there, its text and its file, by who never saw the first one, and mentions nobody",
		async () => {
			const fake = new FakeApi();
			const posted: Promise<{ path: string; body: string }>[] = [];
			useFake(fake, (request) => {
				if (request.method !== "POST" || !request.url.endsWith("/messages")) return;
				posted.push(request.text().then((body) => ({ path: new URL(request.url).pathname, body })));
			});
			const [ana, bo, cleo] = [fake.addUser(), fake.addUser(), fake.addUser()];
			localStorage.setItem("duvet_session_token", fake.signIn(ana).token);
			const b = await firstDevice(fake, bo);
			const c = await firstDevice(fake, cleo);
			const host = testHost();
			await page.startEngine(ana, platform({ desktopHost: async () => host }));
			await page.makeIdentity();
			await page.keySaved();
			const withBo = fake.addConversation({ type: "dm", members: [ana, bo] });
			const withCleo = fake.addConversation({ type: "dm", members: [ana, cleo] });
			const api = e2eApi(sessionApi({ token: localStorage.getItem("duvet_session_token")!, sessionToken: null }));
			conversations.set(await api.conversations());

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

			const target = (await api.conversations()).find((conv) => conv.id === withCleo)!;
			const delivery = deliveryTo({ kind: "conversation", id: withCleo, name: "Cleo", conversation: target });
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
});
