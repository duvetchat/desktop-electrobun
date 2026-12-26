// What a message on its way to a conversation asks and says, whatever sends it: the conversation's own view, and a
// forward to it (lib/forward-send.ts).
import { FetchError, getApiError, PausedError } from "$lib/api/api";
import type { Conversation } from "$lib/api/conversations";
import { confirmKeyChanges, keyChangesIn } from "$lib/e2e/engine.svelte";
import { waitingForYes } from "$lib/e2e/engine/contacts";
import { FilesGone } from "$lib/e2e/engine/files";
import { CoreError } from "$lib/e2e/errors";
import { t } from "$lib/i18n";
import { formatList } from "$lib/i18n/format";
import { confirmAction } from "$lib/stores/confirm.svelte";

type WithMembers = Pick<Conversation, "id" | "members">;

/** A member's name as the app shows it, by their user ID. */
export function memberNameIn(conversation: WithMembers, userId: string): string {
	const member = conversation.members.find((m) => m.user_id === userId)?.user;
	return member?.alias ?? member?.username ?? userId;
}

/** What waits for the person's yes says, naming whom it waits for. */
const heldFor = (conversation: WithMembers, users: string[]) =>
	t("e2e_key_changed_verified", { name: formatList(users.map((user) => memberNameIn(conversation, user))) });

/**
 * A verified contact's changed key (Task 28, decision 25): before what goes to the conversation next, the person is
 * asked, naming them; their yes, to the changes they were shown, lets it go, and what waited with it. True when nothing
 * waits.
 */
export async function askBeforeSending(conversation: WithMembers): Promise<boolean> {
	const changes = await keyChangesIn(conversation.id);
	const waiting = waitingForYes(changes, Object.keys(changes));
	if (!waiting.length) return true;
	let yes = false;
	await confirmAction(heldFor(conversation, waiting), t("e2e_send_anyway"), async () => {
		await confirmKeyChanges(waiting.map((user) => ({ user, change: changes[user]?.change ?? "" })));
		yes = true;
	});
	return yes;
}

/** What the person reads of a message that didn't send: the pause's and the size's own words, else the API's. */
export function unsentWords(err: unknown, conversation: WithMembers): string {
	if (err instanceof PausedError) return t("e2e_paused");
	if (err instanceof FilesGone) return t("e2e_files_gone");
	if (err instanceof CoreError && err.code === "not_ready") return t("e2e_not_ready");
	if (err instanceof CoreError && err.code === "too_many_waiting") return t("e2e_too_many_waiting");
	if (err instanceof CoreError && err.code === "too_large") return t("e2e_too_long");
	if (err instanceof CoreError && err.code === "key_changed") return heldFor(conversation, err.users ?? []);
	if (err instanceof CoreError && err.code === "other_members") return t("e2e_members_changed");
	if (err instanceof CoreError && err.code === "other_tab") return t("e2e_other_tab");
	return err instanceof FetchError ? getApiError(err, t("people_dm_send_failed")) : t("people_dm_send_failed");
}
