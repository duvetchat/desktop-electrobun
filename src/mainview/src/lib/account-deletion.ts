// Deleting the account (#379, api#323): its password first, with no leave statement; then this device's statement of
// each group the API names, signed only once it asks. What the API asks of the person stops it, for the dialog to say:
// the Spaces and Teams they own, to hand on or delete first, and a group this device can't leave. Once the account is
// gone, this device's data goes and the person is signed out.
import { deletionRefusal, type LeaveStatement, type OwnedPlace } from "$lib/api/user";
import { CoreError } from "$lib/e2e/errors";

export interface DeletionSteps {
	/** The deletion, with these statements: settles once the account is gone, rejects with the API's refusal. */
	send: (statements: LeaveStatement[]) => Promise<void>;
	/** This device's leave statements of these groups (the engine's leaveStatements). */
	sign: (conversationIds: string[]) => Promise<LeaveStatement[]>;
	/** Once the account is gone: this device's data goes, and the person is signed out. */
	gone: () => Promise<void>;
}

/** Why a deletion stopped: what the person is to do first, or the refusal that says why it didn't go. */
export type DeletionStop =
	| { kind: "owned"; spaces: OwnedPlace[]; teams: OwnedPlace[] }
	| { kind: "group"; conversationId: string }
	| { kind: "refused"; error: unknown };

/** How many times the groups the API names are signed for: those it names first, then those made meanwhile, once. */
export const SIGNING_ROUNDS = 2;

/**
 * Deletes the account: no statement until the API asks for some, then those of the groups it names, SIGNING_ROUNDS
 * times at most, each kept for the next request. Null once the account is gone, and `gone` ran.
 */
export async function deleteAccountWith({ send, sign, gone }: DeletionSteps): Promise<DeletionStop | null> {
	const signed = new Map<string, string>();
	for (let round = 0; ; round++) {
		try {
			await send([...signed].map(([conversation_id, statement]) => ({ conversation_id, statement })));
		} catch (error) {
			const refusal = deletionRefusal(error);
			if (refusal?.kind === "owned" || refusal?.kind === "group") return refusal;
			if (refusal?.kind !== "statements" || round === SIGNING_ROUNDS) return { kind: "refused", error };
			// One group at a time, so one this device can't leave is named.
			for (const conversationId of refusal.conversations) {
				try {
					for (const made of await sign([conversationId])) signed.set(made.conversation_id, made.statement);
				} catch (failure) {
					if (failure instanceof CoreError && failure.code === "not_in_group") return { kind: "group", conversationId };
					return { kind: "refused", error: failure };
				}
			}
			continue;
		}
		await gone();
		return null;
	}
}
