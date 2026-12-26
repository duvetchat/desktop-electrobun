// Forwarding a message (#375): what can be forwarded and where, who an original's author is, and the forwards of one
// message to several chats, each with its own way on. What each forward sends is forward-send.ts's, and the dialog's
// sends, retries and close are forwarding.svelte.ts's.
import { writable } from "svelte/store";
import type { Conversation } from "$lib/api/conversations";
import type { Friend } from "$lib/api/friends";
import { isSticker } from "$lib/default-stickers";
import { friendUser } from "$lib/friends";
import { newestKnownIn } from "$lib/jumps";
import { rankByQuery } from "$lib/nav";
import { conversationTitle } from "$lib/pane";
import { hasPermission, Permission } from "$lib/permissions";
import {
	isComponentsV2,
	isEphemeral,
	isLoading,
	isNotice,
	type Attachment,
	type ForwardOrigin,
	type GatewaySpace,
	type GatewayUser,
	type Message,
} from "$lib/types";

/** A message to forward, as its list shows it. */
export interface ForwardRequest {
	message: Message;
	/** Its Space, "" in a conversation, and its room or conversation. */
	spaceId: string;
	channelId: string;
}

/** The message whose Forward was picked, for the app's one dialog (ForwardDialog.svelte), which takes it. */
export const forwardRequest = writable<ForwardRequest | null>(null);

/** A message's files there are to forward: not those deleted from its sender's storage. */
export function forwardedFiles(message: Pick<Message, "attachments">): Attachment[] {
	return (message.attachments ?? []).filter((file) => !file.deleted && !file.deleted_at && !file.pending);
}

/**
 * Whether a copy of the message can go to a conversation: its text, its sticker and its files can. An embed alone
 * can't, as an encrypted message has none.
 */
export function copiesToConversations(message: Message): boolean {
	return !!message.content?.trim() || isSticker(message) || forwardedFiles(message).length > 0;
}

/**
 * Whether a message can be forwarded, as the API has it (forwards.go): not a notice, nor one of components v2, nor one
 * with nothing to copy. Nor what isn't the chat's yet, or isn't whole here: a bot's to this user alone or still being
 * answered, one being sent, and a conversation's this device doesn't hold.
 */
export function canForward(message: Message): boolean {
	if (isNotice(message) || isEphemeral(message) || isLoading(message) || isComponentsV2(message)) return false;
	if (message.id === message.nonce || message.waiting || message.loading) return false;
	return copiesToConversations(message) || !!message.embeds?.length;
}

/**
 * Where a message can't be forwarded: a conversation's to any room, where what its members alone can read would be in
 * the clear, and one of embeds alone to a conversation. Null when both take it.
 */
export function refusedPlaces({ message, spaceId }: ForwardRequest): "rooms" | "conversations" | null {
	if (!spaceId) return "rooms";
	return copiesToConversations(message) ? null : "conversations";
}

/** A chat a message can be forwarded to. */
export type ForwardTarget = { id: string; name: string } & (
	| { kind: "room"; spaceName: string }
	| { kind: "conversation"; conversation: Conversation }
);

/**
 * The chats a message can be forwarded to, the one with the newest message first: the text rooms the user can send in,
 * and their direct messages and groups.
 */
export function forwardTargets(
	request: ForwardRequest,
	spaces: GatewaySpace[],
	conversations: Conversation[],
	meId: string | undefined,
): ForwardTarget[] {
	const refused = refusedPlaces(request);
	const targets: ForwardTarget[] = [];
	if (refused !== "conversations") {
		for (const conversation of conversations) {
			targets.push({
				...{ kind: "conversation", id: conversation.id, name: conversationTitle(conversation, meId) },
				conversation,
			});
		}
	}
	if (refused !== "rooms") {
		for (const space of spaces) {
			for (const room of space.rooms) {
				if (room.type !== 1 || room.deleted_at) continue;
				if (!hasPermission(space, room, Permission.ViewChannels | Permission.SendMessages)) continue;
				targets.push({ kind: "room", id: room.id, name: room.name, spaceName: space.name });
			}
		}
	}
	// Message IDs sort by time. A chat with none known keeps its place, after the others.
	const newest = new Map(targets.map((target) => [target.id, newestKnownIn(target.id)]));
	return targets.sort((a, b) => {
		const [x, y] = [newest.get(a.id) ?? "", newest.get(b.id) ?? ""];
		return x === y ? 0 : x < y ? 1 : -1;
	});
}

/** The most chats the picker lists at once: past them, a search finds the rest. */
export const TARGETS_SHOWN = 50;

/** The chats the picker lists: the latest ones, or those whose name matches what was typed, the best first. */
export function searchTargets(targets: ForwardTarget[], query: string): ForwardTarget[] {
	return (query.trim() ? rankByQuery(targets, query, (target) => target.name) : targets).slice(0, TARGETS_SHOWN);
}

/** What the app knows of people and messages, for a forward's label. */
export interface KnownPeople {
	messages: Record<string, Message[] | undefined>;
	spaces: GatewaySpace[];
	conversations: Conversation[];
	friends: Friend[];
	me: GatewayUser | null | undefined;
}

/**
 * The name of who wrote the message a forward was copied from, or null when the app doesn't know them: the API gives
 * their ID alone. As the original shows it where it's loaded, a webhook's too; else the person's in its Space, or
 * wherever else the app knows them from.
 */
export function originalAuthor(from: ForwardOrigin, known: KnownPeople): string | null {
	const original = known.messages[from.room_id]?.find((message) => message.id === from.message_id);
	if (original?.author_name) return original.author_name;
	const id = from.author_id;
	if (!id) return null;
	const its = known.spaces.find((space) => space.id === from.space_id);
	const alias = its?.members.find((member) => member.user_id === id)?.alias;
	if (alias) return alias;
	for (const { users } of its ? [its, ...known.spaces] : known.spaces) {
		const user = users.find((one) => one.id === id);
		if (user) return user.alias ?? user.username;
	}
	const others = [
		...known.conversations.flatMap((conversation) => conversation.members.flatMap((member) => member.user ?? [])),
		...known.friends.map((friend) => friendUser(friend, known.me?.id)),
		...(known.me ? [known.me] : []),
	];
	const other = others.find((one) => one.id === id);
	return other ? (other.alias ?? other.username) : null;
}

/** A message's forward to one chat, and the user's note after it. */
export interface Delivery {
	target: ForwardTarget;
	/** The nonces its two messages are sent with, kept for a retry, which then posts neither twice. */
	nonce: string;
	noteNonce: string;
	/** Whether the message went: a retry then sends the note alone. */
	forwarded: boolean;
	status: "waiting" | "sending" | "sent" | "failed";
	/** Why it failed, in the app's words. */
	error: string;
}

export function deliveryTo(target: ForwardTarget): Delivery {
	return {
		...{ target, nonce: crypto.randomUUID(), noteNonce: crypto.randomUUID() },
		...{ forwarded: false, status: "waiting", error: "" },
	};
}

/**
 * What stopped a forward, its message the app's words on it, which can name a file this device decrypted: they're the
 * dialog's alone, and what's logged is the error's cause.
 */
export class NotForwarded extends Error {}

/** What sends a forward to a chat (forward-send.ts). `signal` is the user's Cancel. */
export interface ForwardSender {
	forward(delivery: Delivery, signal: AbortSignal): Promise<void>;
	/** The user's note, a message of its own; null without one. */
	note: ((delivery: Delivery, signal: AbortSignal) => Promise<void>) | null;
	/** Why one failed, in the app's words. */
	words(error: unknown, delivery: Delivery, signal: AbortSignal): string;
	/** Lets go of what one that didn't end left on this device, which only a retry would send. Whether it had gone after
	 * all, its answer lost. */
	letGo(delivery: Delivery): Promise<boolean>;
}

/** How many chats a message goes to at once. */
const AT_ONCE = 3;

/**
 * Forwards a message to each chat it hasn't gone to yet, three at a time: the message, then the note once it went. One
 * that fails says why and holds up none of the others, and what a Cancel finds not gone fails too. Called again with
 * the same deliveries, it retries only those that failed, from where each one stopped.
 */
export async function deliverAll(deliveries: Delivery[], sender: ForwardSender, signal: AbortSignal): Promise<void> {
	const left = deliveries.filter((delivery) => delivery.status !== "sent");
	for (const delivery of left) {
		delivery.status = "waiting";
		delivery.error = "";
	}
	const work = async () => {
		for (let delivery = left.shift(); delivery; delivery = left.shift()) await deliver(delivery, sender, signal);
	};
	await Promise.all(Array.from({ length: AT_ONCE }, work));
}

async function deliver(delivery: Delivery, sender: ForwardSender, signal: AbortSignal) {
	delivery.status = "sending";
	try {
		if (!delivery.forwarded) {
			signal.throwIfAborted();
			await sender.forward(delivery, signal);
			delivery.forwarded = true;
		}
		if (sender.note) {
			signal.throwIfAborted();
			await sender.note(delivery, signal);
		}
		delivery.status = "sent";
	} catch (error) {
		const cause = error instanceof NotForwarded ? error.cause : error;
		if (cause !== undefined && !signal.aborted) console.error("[forward] A message wasn't forwarded:", cause);
		delivery.error = sender.words(error, delivery, signal);
		delivery.status = "failed";
	}
}
