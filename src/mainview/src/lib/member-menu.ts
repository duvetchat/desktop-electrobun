// A member's menu (#423): one for every list of people (the members column and its popover, a group's members, Space
// settings → Members, a voice room's people in the sidebar, a message's author), drawn by MemberMenu.svelte. What it
// offers is worked out here, as the API allows it; an item the user can't use isn't there, rather than greyed out.

import type { Conversation } from "$lib/api/conversations";
import type { Friend, FriendRequest } from "$lib/api/friends";
import { moderationOf } from "$lib/moderation";
import { canJoinVoiceAs, canManageRoleAt, canModerate, hasSpacePermission, Permission } from "$lib/permissions";
import type { GatewayRole, GatewayRoom, GatewaySpace, MemberOnSidebar } from "$lib/types";

/** Whom a member's menu is about, as its list knows them. */
export interface MenuPerson {
	/** Their user's ID. */
	id: string;
	/** Their member ID in the Space, which a role given or taken and a kick go by; "" where the list doesn't know it. */
	memberId: string;
	/** Their name as the list shows it. */
	name: string;
	isBot: boolean;
	/** Their flags and badges, where the list has their user (a Space's); null where it doesn't. */
	flags: { flags: number; badges: number } | null;
}

/** Where the user stands with them. */
export interface Ties {
	friend: boolean;
	/** They sent the user a friend request, which waits. */
	askedMe: boolean;
	/** The user sent them one, which waits. */
	askedThem: boolean;
	/** The user has a direct conversation with them. */
	dm: boolean;
	/** The user shares a conversation with them, a DM or a group: the API serves the user their identity. */
	shared: boolean;
}

export interface MemberMenuInput {
	/** The user, and whether they're Duvet staff. */
	me: { id: string; staff: boolean } | null;
	person: MenuPerson;
	/** The Space the list is of; null for a conversation's. */
	space: GatewaySpace | null;
	ties: Ties;
	/** The user is in a call, places one, or one rings them: no other one starts (startConversationCall). */
	busy: boolean;
	/** They're in the voice the user is in, a voice room or a call, wherever the list is of. */
	inMyVoice: boolean;
	/** What the list does with a member: opens their profile beside them, mentions them in its chat's box, takes them out
	 * of its group (for the group's owner), shares its encrypted conversation's history with them (Task 30). */
	can: { profile: boolean; mention: boolean; removeFromGroup: boolean; shareHistory?: boolean };
	/** This device's encrypted conversations are ready: a contact's security number can be shown (Task 28). */
	encrypted: boolean;
}

export interface MemberMenuItems {
	profile: boolean;
	mention: boolean;
	/** Their direct conversation, which a DM opens. */
	message: boolean;
	/** A call in their direct conversation. */
	call: boolean;
	friend: "add" | "accept" | "remove" | null;
	/** The roles the user may give them or take from them, the highest first, and whether they hold each. */
	roles: { role: GatewayRole; held: boolean }[];
	/** The user's own display name, on their own row. */
	displayName: boolean;
	/** Transfer ownership of the Space to them (canTransferSpace). */
	transfer: boolean;
	/** How loud they play for the user alone, and Mute for me (lib/voice-volume.ts). */
	sound: boolean;
	/** In a voice room of the Space, what the user may do to them there (voiceModerationOf). */
	voice: VoiceModerationItems | null;
	/** Kick and Ban, as today (moderationOf). */
	moderation: ReturnType<typeof moderationOf>;
	removeFromGroup: boolean;
	/** The list's conversation's history, shared with them (Task 30). */
	shareHistory: boolean;
	/** Duvet staff's flags and badges editor. */
	staff: boolean;
	/** Their security number, to compare and verify (Task 28). */
	verify: boolean;
}

/**
 * Whether the user (`me`) can open a direct conversation with someone: someone else, a person and not a bot, with whom
 * they have one already or can start one, which takes a friendship (the API's rule). A member's menu offers Message
 * and Call by it, and their profile Send direct message.
 */
export function canChatWith(
	me: string | null | undefined,
	person: Pick<MenuPerson, "id" | "isBot">,
	ties: Pick<Ties, "friend" | "dm">,
): boolean {
	return !!me && me !== person.id && !person.isBot && (ties.dm || ties.friend);
}

/**
 * Whether the user (`me`) can verify someone's security number (PLAN-E2E-CLIENTES.md, Task 28): someone else, a person
 * and not a bot, whose identity the API serves them, a friend's or that of someone they share a conversation with (its
 * rule for reading one).
 */
export function canVerify(
	me: string | null | undefined,
	person: Pick<MenuPerson, "id" | "isBot">,
	ties: Pick<Ties, "friend" | "shared">,
): boolean {
	return !!me && me !== person.id && !person.isBot && (ties.friend || ties.shared);
}

/**
 * Whether the user (`me`) can hand the Space on to someone (Transfer ownership): only its owner can, an Administrator
 * neither (the API's rule), to another member the Space has loaded (their member ID) who is a person, as a bot can't
 * own a Space. A member's menu offers it by this, and so do their details in Space settings → Members.
 */
export function canTransferSpace(
	me: string | null | undefined,
	space: Pick<GatewaySpace, "owner_id"> | null,
	person: Pick<MenuPerson, "id" | "memberId" | "isBot">,
): boolean {
	return !!me && space?.owner_id === me && person.id !== me && !!person.memberId && !person.isBot;
}

/**
 * What a member's menu offers, besides Copy user ID, which it always has:
 * - Profile and Mention where its list does them;
 * - for someone else: Message and Call in a direct conversation the user has with them, or can start, which takes a
 *   friendship (the API's rule), Call while no call is the user's; Add friend, Accept friend request or Remove friend;
 *   none of these for a bot, which takes no friend request (the friend routes are a person's) and no call;
 * - in a Space, the roles the user may give or take (Manage Roles, a role below their highest, any for the owner: the
 *   API's checkRoleHierarchy), for a member whose member ID the list knows, Transfer ownership for its owner
 *   (canTransferSpace), and Kick and Ban, as the API allows them;
 * - their volume and Mute for me, on anyone else in the user's voice (#696);
 * - Remove from group, for the group's owner, on anyone else;
 * - Share history, in an encrypted conversation's list, on anyone else who is a person;
 * - the user's display name, on their own row;
 * - Duvet staff's editor, for someone whose flags the list has;
 * - Verify security number, for whom canVerify says, while this device's encrypted conversations are ready.
 */
export function memberMenuItems({
	me,
	person,
	space,
	ties,
	busy,
	inMyVoice,
	can,
	encrypted,
}: MemberMenuInput): MemberMenuItems {
	const self = me?.id === person.id;
	const other = !!me && !self;
	// Someone else who is a person, not a bot.
	const human = other && !person.isBot;
	const chats = canChatWith(me?.id, person, ties);
	const managesRoles = !!space && !!person.memberId && hasSpacePermission(space, Permission.ManageRoles);
	const held = new Set(space?.member_roles[person.id] ?? []);
	return {
		profile: can.profile,
		mention: can.mention,
		message: chats,
		call: chats && !busy,
		friend: !human ? null : ties.friend ? "remove" : ties.askedMe ? "accept" : ties.askedThem ? null : "add",
		roles: managesRoles
			? space.roles
					.filter((role) => role.id !== space.id && canManageRoleAt(space, role.position))
					.sort((a, b) => b.position - a.position)
					.map((role) => ({ role, held: held.has(role.id) }))
			: [],
		displayName: self,
		transfer: canTransferSpace(me?.id, space, person),
		sound: other && inMyVoice,
		voice: other && me ? voiceModerationOf(me.id, person, space) : null,
		moderation: other
			? moderationOf(space, { id: person.id, member_id: person.memberId, username: person.name })
			: null,
		removeFromGroup: can.removeFromGroup && other,
		shareHistory: !!can.shareHistory && human,
		staff: !!me?.staff && person.flags !== null,
		verify: encrypted && canVerify(me?.id, person, ties),
	};
}

/** What a moderator may do to someone in a voice room of the Space, as the API lets them (canModerate). */
export interface VoiceModerationItems {
	/** The voice room they're in. */
	roomId: string;
	/** A moderator muted or deafened them: the items read Unmute and Undeafen. */
	muted: boolean;
	deafened: boolean;
	/** Mute and Deafen (MuteMembers, one permission for both). */
	mute: boolean;
	/** The Space's other voice rooms both the user and they can join, in its column's order (MoveMembers). */
	moveTo: GatewayRoom[];
	/** Disconnect (MoveMembers). */
	disconnect: boolean;
}

/**
 * The voice items of someone's menu (#672): only while they're in a voice room of the Space and the list knows their
 * member ID, which the API's route goes by. Mute and Deafen take MuteMembers, Move to… and Disconnect MoveMembers, each
 * on someone the user may act on (canModerate: never the owner nor themselves, and below them unless they own the Space).
 * Move to… lists the other voice rooms both of them can join (canJoinVoiceAs), as the API takes no other.
 */
export function voiceModerationOf(
	me: string,
	person: Pick<MenuPerson, "id" | "memberId">,
	space: GatewaySpace | null,
): VoiceModerationItems | null {
	const state = space?.voice_states?.find((v) => v.user_id === person.id);
	if (!space || !state || !person.memberId) return null;
	const mute = canModerate(space, person.id, Permission.MuteMembers);
	const move = canModerate(space, person.id, Permission.MoveMembers);
	if (!mute && !move) return null;
	const moveTo = move
		? inColumnOrder(space.rooms)
				.filter((room) => room.type === 2 && room.id !== state.room_id && !room.deleted_at)
				.filter((room) => canJoinVoiceAs(space, room, me) && canJoinVoiceAs(space, room, person.id))
		: [];
	return {
		roomId: state.room_id,
		muted: state.server_muted ?? false,
		deafened: state.server_deafened ?? false,
		mute,
		moveTo,
		disconnect: move,
	};
}

/**
 * A Space's rooms in the order its column lists them (lib/nav.ts's roomColumn, on the rooms the gateway sends): those in no
 * category, then each category's, each by position, as a level's positions start again at 0. A room whose category isn't
 * among them shows nowhere, so it's left out.
 */
function inColumnOrder(rooms: GatewayRoom[]): GatewayRoom[] {
	const byPosition = (a: GatewayRoom, b: GatewayRoom) => a.position - b.position;
	return [
		...rooms.filter((room) => room.type !== 3 && !room.parent_id).sort(byPosition),
		...rooms
			.filter((room) => room.type === 3)
			.sort(byPosition)
			.flatMap((category) => rooms.filter((room) => room.parent_id === category.id).sort(byPosition)),
	];
}

/**
 * A member of a list as its menu takes them: a Space's, with their member ID and their flags from the Space's user; a
 * conversation's (no Space), whose member ID isn't a Space's. The gateway's own row for the user carries their user ID
 * as its member ID until a page of the Space's members brings theirs: no member ID, then.
 */
export function personOf(
	member: Pick<MemberOnSidebar, "id" | "member_id" | "username" | "is_bot">,
	space: GatewaySpace | null,
): MenuPerson {
	const user = space?.users.find((u) => u.id === member.id);
	return {
		id: member.id,
		memberId: space && member.member_id !== member.id ? member.member_id : "",
		name: member.username,
		isBot: member.is_bot,
		flags: user ? { flags: user.flags ?? 0, badges: user.badges ?? 0 } : null,
	};
}

type Between = Pick<Friend | FriendRequest, "sender_id" | "recipient_id">;

/** Where the user (`me`) stands with `userId`, from the friends, the requests each way and the conversations. */
export function tiesOf(
	userId: string,
	me: string,
	lists: {
		friends: Between[];
		received: Between[];
		sent: Between[];
		conversations: { type: Conversation["type"]; members: { user_id: string }[] }[];
	},
): Ties {
	return {
		friend: lists.friends.some(
			(f) => (f.sender_id === me && f.recipient_id === userId) || (f.sender_id === userId && f.recipient_id === me),
		),
		askedMe: lists.received.some((r) => r.sender_id === userId),
		askedThem: lists.sent.some((r) => r.recipient_id === userId),
		dm: lists.conversations.some((c) => c.type === 1 && c.members.some((m) => m.user_id === userId)),
		shared: lists.conversations.some((c) => c.members.some((m) => m.user_id === userId)),
	};
}
