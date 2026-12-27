// The right-click menus of #445 (#423's part 3) for what has actions of its own, beside the default menu
// (lib/default-menu.ts) and the member menu (lib/member-menu.ts): what each one offers where it opens. An item the user
// can't use isn't there, rather than greyed out, and an item does what the thing's own button or click does, by the
// same name. Each component draws its menu from ui/ContextMenu.svelte and these rules.

import { quoteJump } from "$lib/jumps";
import { customEmojiId } from "$lib/recent-emoji";
import { canViewRoom, hasPermission, hasSpacePermission, Permission } from "$lib/permissions";
import {
	isEphemeral,
	isNotice,
	MessageType,
	messageText,
	type GatewayRoom,
	type GatewaySpace,
	type Message,
	type MessageReaction,
	type SpaceEmoji,
	type SpaceSticker,
} from "$lib/types";
import type { DuvetLink, MessageLink } from "$lib/urls";
import { pictureOf, shownOf } from "$lib/still-images";

// ── Chat and messages ────────────────────────────────────────────────────────

/** A notice's menu: a pin's jump to the message it pinned and its chat's pins, a call's call button, and Delete. */
export interface NoticeMenu {
	jump: boolean;
	pins: boolean;
	/** What the call history's button does for the notice's conversation (callBackAction): call it, or join its call. */
	call: "call" | "join" | null;
	delete: boolean;
}

/**
 * What a notice's right-click offers: a pin notice its message (while it names one) and the chat's pinned messages; a
 * call notice the call history's Call or Join, as `can.callBack` says; any notice Delete, for whoever may delete it
 * (`can.delete`: ManageMessages in a room, a group's owner, either member of a DM). Null where nothing is left.
 */
export function noticeMenu(
	message: Pick<Message, "type" | "referenced_message">,
	can: { delete: boolean; callBack: "call" | "join" | null },
): NoticeMenu | null {
	const pin = message.type === MessageType.PinNotice;
	const menu: NoticeMenu = {
		jump: pin && !!message.referenced_message?.message_id,
		pins: pin,
		call: message.type === MessageType.Call ? can.callBack : null,
		delete: can.delete,
	};
	return menu.jump || menu.pins || menu.call || menu.delete ? menu : null;
}

/** A message that didn't send: Retry, unless its Dismiss alone can take it on (unsent_note), and Copy text when it has
 * any; Dismiss always. */
export function failedMenu(message: Pick<Message, "unsent_note" | "flags" | "content" | "components">): {
	retry: boolean;
	copyText: boolean;
} {
	return { retry: !message.unsent_note, copyText: messageText(message) !== "" };
}

/** Whether a message of a thread is replied to from it, as its Reply button is there: not a notice, a bot's ephemeral
 * one, nor one still being sent (its ID is its nonce). */
export function repliedInThread(message: Pick<Message, "id" | "nonce" | "type" | "flags">): boolean {
	return !isNotice(message) && !isEphemeral(message) && message.id !== message.nonce;
}

// ── Message parts ────────────────────────────────────────────────────────────

/**
 * A reaction's menu: React with it, or Remove reaction when the user's is among it, as its click does; and what Copy
 * puts on the clipboard: a Unicode emoji itself, or a custom one's name as :name:, as a custom emoji is written.
 */
export function reactionMenu(
	reaction: Pick<MessageReaction, "emoji_name" | "emoji_id" | "users">,
	me: string | null | undefined,
): { toggle: "react" | "remove"; copy: { custom: boolean; text: string } } {
	const custom = !!reaction.emoji_id;
	return {
		toggle: me && reaction.users.includes(me) ? "remove" : "react",
		copy: { custom, text: custom ? `:${reaction.emoji_name}:` : reaction.emoji_name },
	};
}

/**
 * A custom emoji in a message, as the page draws it (renderMarkdown): what Copy puts on the clipboard, its :name: as its
 * title says it, its ID, for the favourites, and the Space it comes from, when it's one of the user's Spaces' emojis.
 * Its picture is its attachment at /attachments/<id>, or, for an emoji the user's Spaces don't have, the API's
 * /emojis/<id>.
 */
export function emojiOf(
	img: { src: string; title: string },
	emojis: Record<string, Pick<SpaceEmoji, "id" | "attachment_id" | "space_id">[]>,
): { text: string; id: string | null; spaceId: string | null } {
	const [, kind, id] = /\/(attachments|emojis)\/([0-9a-f-]{36})(?:[?#]|$)/i.exec(img.src) ?? [];
	const found =
		id === undefined
			? undefined
			: Object.values(emojis)
					.flat()
					.find((e) => (kind === "emojis" ? e.id : e.attachment_id) === id);
	return {
		text: img.title,
		id: found?.id ?? (kind === "emojis" && id ? id.toLowerCase() : null),
		spaceId: found?.space_id ?? null,
	};
}

/** A Space's sticker a message shows, by its attachment: its ID, its name and its Space, when it's one of the user's
 * Spaces'. */
export function stickerOf(
	attachmentId: string,
	stickers: Record<string, Pick<SpaceSticker, "id" | "name" | "attachment_id" | "space_id">[]>,
): { id: string; name: string; spaceId: string } | null {
	const found = Object.values(stickers)
		.flat()
		.find((s) => s.attachment_id === attachmentId);
	return found ? { id: found.id, name: found.name, spaceId: found.space_id } : null;
}

/**
 * The message a reply's quote, a forward's label or a command's line jumps to, as its click does, for Jump to message
 * and Copy message link: the quoted message while it's there (a deleted one's quote has no date), the message a forward
 * was copied from while the user can view its room (viewable, by room ID, as the roomNames store has them), or the
 * message whose component was used, in the room. Null for none of them.
 */
export function referenceLink(
	message: Pick<Message, "referenced_message" | "interaction_metadata" | "forwarded_from">,
	list: { spaceId: string; channelId: string },
	viewable: Record<string, string> = {},
): MessageLink | null {
	const from = message.forwarded_from;
	if (from) {
		if (!Object.hasOwn(viewable, from.room_id)) return null;
		return { spaceId: from.space_id, roomId: from.room_id, messageId: from.message_id };
	}
	const ref = message.referenced_message;
	if (ref) return ref.created_at ? quoteJump(ref, list) : null;
	const used = message.interaction_metadata?.interacted_message_id;
	return used ? { spaceId: list.spaceId, roomId: list.channelId, messageId: used } : null;
}

/** What renderMarkdown draws that has a menu of its own in a message's text: a member's mention, a room's, one of
 * Duvet's own links as a chip, a custom emoji and a code block. */
export type MessagePart =
	| { kind: "member"; userId: string; chip: PartElement }
	| { kind: "room"; roomId: string }
	| { kind: "link"; link: DuvetLink }
	| { kind: "emoji"; src: string; title: string }
	| { kind: "code"; code: string };

/** An element as partAt reads it. A DOM element is one. */
export interface PartElement {
	closest(selector: string): PartElement | null;
	getAttribute(name: string): string | null;
	querySelector(selector: string): PartElement | null;
	querySelectorAll(selector: string): Iterable<PartElement>;
	getBoundingClientRect(): { left: number; top: number; right: number; bottom: number };
}

/**
 * The part of a message's text a right-click at `point` on `el` is on, by the markup renderMarkdown gives it. Not inside
 * a link, whose menu is the default one, nor a custom emoji inside a button (a bot's, or a reply's quote), which is that
 * button's. An emoji takes no pointer (app.css's .emoji-img): the right-click lands on the text around it, and the emoji
 * is the one of that text's under the point.
 */
export function partAt(pointed: PartElement, point: { x: number; y: number }): MessagePart | null {
	// A picture kept still shows as its frame (lib/still-images.ts): what's on that is on the picture.
	const el = pictureOf(pointed);
	if (el.closest("a[href]")) return null;
	const mention = el.closest(".msg-mention[data-user-id]");
	const userId = mention?.getAttribute("data-user-id");
	if (mention && userId) return { kind: "member", userId, chip: mention };
	const roomId = el.closest(".msg-room-mention[data-room-id]")?.getAttribute("data-room-id");
	if (roomId) return { kind: "room", roomId };
	const chip = el.closest(".msg-duvet-link");
	const link = chip ? chipLink(chip) : null;
	if (link) return { kind: "link", link };
	const emoji = el.closest("img.custom-emoji") ?? under(el.querySelectorAll("img.custom-emoji"), point);
	if (emoji && !emoji.closest("button")) {
		return { kind: "emoji", src: emoji.getAttribute("src") ?? "", title: emoji.getAttribute("title") ?? "" };
	}
	const code = el.closest("pre.msg-code-block")?.querySelector(".msg-code-copy")?.getAttribute("data-code");
	return code ? { kind: "code", code } : null;
}

// The first of `elements` whose box holds the point, edges included: a picture kept still by its frame's, as it's hidden.
function under(elements: Iterable<PartElement>, { x, y }: { x: number; y: number }): PartElement | null {
	for (const el of elements) {
		const r = shownOf(el).getBoundingClientRect();
		if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return el;
	}
	return null;
}

/** One of Duvet's own links drawn as a chip (renderMarkdown's duvetLinkHtml), by its data: a message's, a bot's invite,
 * a Space's invite. */
export function chipLink(chip: Pick<PartElement, "getAttribute">): DuvetLink | null {
	const messageId = chip.getAttribute("data-message");
	const conversationId = chip.getAttribute("data-conversation");
	if (messageId && conversationId) return { message: { spaceId: "", roomId: "", messageId, conversationId } };
	if (messageId) {
		const spaceId = chip.getAttribute("data-space") ?? "";
		return { message: { spaceId, roomId: chip.getAttribute("data-room") ?? "", messageId } };
	}
	const bot = chip.getAttribute("data-bot");
	if (bot) return { bot };
	const code = chip.getAttribute("data-invite");
	return code ? { code } : null;
}

/** The part a right-click is on, when it has a menu: a room's mention only while the user can still view the room. */
export function menuPart(el: PartElement, point: { x: number; y: number }, spaces: GatewaySpace[]): MessagePart | null {
	const part = partAt(el, point);
	return part?.kind === "room" && !viewableRoom(spaces, part.roomId) ? null : part;
}

/** A room a mention names, with its Space, while the user can view it (as its click opens it); null once it's gone or
 * out of sight since the message was drawn. */
export function viewableRoom(
	spaces: GatewaySpace[],
	roomId: string,
): { space: GatewaySpace; room: GatewayRoom } | null {
	const space = spaces.find((s) => s.rooms.some((r) => r.id === roomId));
	const room = space?.rooms.find((r) => r.id === roomId);
	return space && room && canViewRoom(space, room) ? { space, room } : null;
}

// ── Voice and calls ──────────────────────────────────────────────────────────

/**
 * A voice tile's own items, after its person's member menu: Focus, or Back to grid for the tile on the stage, as its
 * click does; on someone else's screen, Watch stream or Stop watching, as its buttons, from the voice the user is in and
 * while their incoming video is on. `watched`: the screen is among the streams the user opened (watchedStreams).
 */
export function tileMenu(
	tile: { screen: boolean; own: boolean },
	now: { staged: boolean; connected: boolean; incomingVideo: boolean; watched: boolean },
): { focus: "focus" | "grid"; stream: "watch" | "stop" | null } {
	const stream = tile.screen && !tile.own && now.connected && now.incomingVideo;
	return { focus: now.staged ? "grid" : "focus", stream: stream ? (now.watched ? "stop" : "watch") : null };
}

// ── The sidebar, the panes and the emoji picker (#753) ───────────────────────

/**
 * An open chat's menu, in the spaces column's list of them: its tab's, as the title bar's strip has it (TabBar.svelte),
 * without what would do nothing. In a split, Separate split view stands in Split with's place, as there; else Split
 * with lists the pane's other tabs. Close other tabs, and those to the left or to the right, close the tabs there are
 * (their IDs), and are there only while there are some.
 */
export function openChatMenu<T extends { channelId: string }>(
	tabs: readonly T[],
	channelId: string,
	split: boolean,
): { separate: boolean; splitWith: T[]; others: string[]; left: string[]; right: string[] } {
	const at = tabs.findIndex((tab) => tab.channelId === channelId);
	const ids = (list: readonly T[]) => list.map((tab) => tab.channelId);
	const others = tabs.filter((tab) => tab.channelId !== channelId);
	return {
		separate: split,
		splitWith: split ? [] : others,
		others: ids(others),
		left: at > 0 ? ids(tabs.slice(0, at)) : [],
		right: at === -1 ? [] : ids(tabs.slice(at + 1)),
	};
}

/**
 * A Space's menu, from its row in the spaces column, beside what it always has (Pin to top or Unpin, Space settings,
 * Mark all as read, Notifications): Create room for ManageChannels in it, as the API creates a room for it, and Leave
 * Space for anyone but its owner, who can only delete it.
 */
export function spaceMenu(
	space: GatewaySpace | undefined,
	me: string | undefined,
): { createRoom: boolean; leave: boolean } {
	return {
		createRoom: !!space && hasSpacePermission(space, Permission.ManageChannels),
		leave: !space || space.owner_id !== me,
	};
}

/**
 * A room's own items after what opens it, as its row in the spaces column has them: Copy room ID always; Invite people
 * for CreateInvites in it, as the API creates an invite for it; Notifications for a text room, the only kind that holds
 * messages to notify of; Room settings for ManageChannels in it.
 */
export function roomMenu(
	space: GatewaySpace,
	room: GatewayRoom,
): { invite: boolean; notifications: boolean; settings: boolean } {
	return {
		invite: hasPermission(space, room, Permission.CreateInvites),
		notifications: room.type === 1,
		settings: hasPermission(space, room, Permission.ManageChannels),
	};
}

/**
 * An emoji of the emoji picker, by what a pick of it gives (a Unicode emoji, or <:id:> for a custom one) and the custom
 * emoji that is, when it's one of the user's Spaces': what Copy puts on the clipboard, a Unicode emoji itself or a
 * custom one's :name:, as a reaction's Copy does, and the Space a custom one comes from. A favourite of a Space the user
 * left goes by its name alone (`left`), and a deleted one, which has none, leaves nothing to copy.
 */
export function pickerEmojiMenu(
	code: string,
	custom: Pick<SpaceEmoji, "name" | "space_id"> | undefined,
	left: string | null = null,
): { custom: boolean; text: string | null; spaceId: string | null } {
	if (custom) return { custom: true, text: `:${custom.name}:`, spaceId: custom.space_id };
	if (customEmojiId(code) === null) return { custom: false, text: code, spaceId: null };
	return { custom: true, text: left && `:${left}:`, spaceId: null };
}
