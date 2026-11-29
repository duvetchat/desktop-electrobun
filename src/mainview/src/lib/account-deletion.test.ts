import { describe, expect, test } from "bun:test";
import { deleteAccountWith, SIGNING_ROUNDS, type DeletionSteps } from "$lib/account-deletion";
import { FetchError } from "$lib/api/api";
import type { LeaveStatement } from "$lib/api/user";
import { CoreError } from "$lib/e2e/errors";

const GROUP = "01920000-0000-7000-8000-00000000c0a1";
const LATER = "01920000-0000-7000-8000-00000000c0a2";
const SPACE = "01920000-0000-7000-8000-0000000005a0";

/** The API's refusal, as the client's requests fail with it. */
const refusal = (status: number, data: unknown) =>
	new FetchError(`Request failed with status ${status}`, {}, { data, status, statusText: "", headers: new Headers() });
const asks = (...conversations: string[]) =>
	refusal(409, { error: "sign a leave statement for each of these groups with this session's device", conversations });

const statementOf = (conversation_id: string): LeaveStatement => ({
	conversation_id,
	statement: `left ${conversation_id}`,
});

/** A deletion whose API answers each request in turn (`answers`: a refusal, or nothing for the 204), recording it all. */
function deletion(answers: (Error | null)[], sign: DeletionSteps["sign"] = async (ids) => ids.map(statementOf)) {
	const sent: LeaveStatement[][] = [];
	const signed: string[][] = [];
	let gone = 0;
	const steps: DeletionSteps = {
		send: async (statements) => {
			sent.push(statements);
			const answer = answers.shift();
			if (answer === undefined) throw new Error("no more answers");
			if (answer) throw answer;
		},
		sign: (ids) => {
			signed.push(ids);
			return sign(ids);
		},
		gone: async () => void gone++,
	};
	return { run: () => deleteAccountWith(steps), sent, signed, gone: () => gone };
}

describe("deleting the account", () => {
	test("sends the password alone first, and with no group asked for, the account goes and the person is signed out", async () => {
		const run = deletion([null]);
		expect(await run.run()).toBeNull();
		expect(run.sent).toEqual([[]]);
		expect(run.signed).toEqual([]);
		expect(run.gone()).toBe(1);
	});

	test("signs only the groups the API asks for, after it asks, and sends again with their statements", async () => {
		const run = deletion([asks(GROUP), null]);
		expect(await run.run()).toBeNull();
		expect(run.sent).toEqual([[], [statementOf(GROUP)]]);
		expect(run.signed).toEqual([[GROUP]]);
		expect(run.gone()).toBe(1);
	});

	test("signs a group made meanwhile once more, keeping the statements it signed, then says the groups kept changing", async () => {
		const run = deletion([asks(GROUP), asks(LATER), asks(LATER)]);
		const stopped = await run.run();
		expect(run.sent).toEqual([[], [statementOf(GROUP)], [statementOf(GROUP), statementOf(LATER)]]);
		expect(run.signed).toEqual([[GROUP], [LATER]]);
		expect(run.signed).toHaveLength(SIGNING_ROUNDS);
		expect(stopped?.kind).toBe("refused");
		expect(run.gone()).toBe(0);
	});

	test("lists the Spaces and Teams the person owns, and sends nothing more", async () => {
		const owned = refusal(409, { error: "…", spaces: [{ id: SPACE, name: "Book club" }], teams: null });
		const run = deletion([owned]);
		expect(await run.run()).toEqual({ kind: "owned", spaces: [{ id: SPACE, name: "Book club" }], teams: [] });
		expect(run.sent).toHaveLength(1);
		expect(run.gone()).toBe(0);
	});

	test("names a group this device can't leave, whether the engine or the API says so, and goes no further", async () => {
		const outside = deletion([asks(GROUP, LATER)], async (ids) => {
			if (ids.includes(LATER)) throw new CoreError("not_in_group", "this device isn't in the conversation's group");
			return ids.map(statementOf);
		});
		expect(await outside.run()).toEqual({ kind: "group", conversationId: LATER });
		expect(outside.sent).toHaveLength(1);
		const refused = deletion([
			asks(GROUP),
			refusal(400, { error: "the statement doesn't verify", conversation_id: GROUP }),
		]);
		expect(await refused.run()).toEqual({ kind: "group", conversationId: GROUP });
		expect(outside.gone() + refused.gone()).toBe(0);
	});

	test("says any other refusal, the API's or the engine's, and leaves the account and the device as they were", async () => {
		const wrong = refusal(400, { error: "invalid password" });
		const run = deletion([wrong]);
		expect(await run.run()).toEqual({ kind: "refused", error: wrong });
		const notReady = new CoreError("not_ready", "encrypted conversations aren't ready on this device");
		const unready = deletion([asks(GROUP)], async () => {
			throw notReady;
		});
		expect(await unready.run()).toEqual({ kind: "refused", error: notReady });
		expect(unready.sent).toHaveLength(1);
		expect(run.gone() + unready.gone()).toBe(0);
	});
});
