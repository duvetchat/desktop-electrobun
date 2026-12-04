import type { Conversation } from "$lib/api/conversations";
import { MAX_MEMBERS } from "$lib/e2e/engine/members";
import type { MessageKey } from "$lib/i18n";

/**
 * What the user can do to a conversation, as the API has it: any member of a group leaves it, and its owner renames it.
 * A DM offers neither: the API refuses both there.
 */
export function groupActions(
	conv: Pick<Conversation, "type" | "owner_id">,
	me: string | undefined,
): { rename: boolean; leave: boolean } {
	const group = conv.type === 2;
	return { rename: group && conv.owner_id === me, leave: group };
}

/**
 * What the new group dialog opens for. `group`, as it always did: any number of friends, one of them being the DM with
 * them. `chat`, from the Create chooser's Chat (#771): a direct message, so one friend, the one pressed last.
 */
export type NewChatKind = "chat" | "group";

/** The friends picked once `userId` is pressed: for a group, they join the others or leave them; for a direct message,
 * they're the one picked, or nobody when pressed again. */
export function pickFriend(picked: ReadonlySet<string>, userId: string, kind: NewChatKind): Set<string> {
	if (kind === "chat") return picked.has(userId) ? new Set() : new Set([userId]);
	const next = new Set(picked);
	if (next.has(userId)) next.delete(userId);
	else next.add(userId);
	return next;
}

/** Whether the dialog says it starts a direct message (its title and its button): always for a chat, and for a group
 * while one friend is picked, which is the DM with them. */
export function startsDirectMessage(kind: NewChatKind, picked: number): boolean {
	return kind === "chat" || picked === 1;
}

/**
 * What the new group dialog does with the friends picked and the name typed. A refusal says why as a key, for the dialog
 * to draw in the app's language of the moment.
 */
export type NewConversation =
	| { kind: "dm"; userId: string }
	| { kind: "group"; name: string; userIds: string[] }
	| { kind: "refused"; why: MessageKey };

/**
 * One friend picked is the DM with them, which the API opens if they have one, whatever name was typed: a group is two
 * friends or more, 20 members at most with its owner (decision 17), and its name is the one thing it asks for. Nobody
 * picked is refused in the words of what the dialog was opened for.
 */
export function newConversation(
	picked: Iterable<string>,
	typedName: string,
	kind: NewChatKind = "group",
): NewConversation {
	const userIds = [...picked];
	if (userIds.length === 0) {
		return { kind: "refused", why: kind === "chat" ? "people_new_chat_pick_friend" : "people_new_group_pick_friend" };
	}
	if (userIds.length === 1) return { kind: "dm", userId: userIds[0]! };
	if (userIds.length + 1 > MAX_MEMBERS) return { kind: "refused", why: "e2e_group_full" };
	const name = typedName.trim();
	if (!name) return { kind: "refused", why: "people_new_group_name_missing" };
	return { kind: "group", name, userIds };
}
