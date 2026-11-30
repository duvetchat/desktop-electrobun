import { t, type MessageKey } from "$lib/i18n";
import type { GatewaySpace, GatewayRoom } from "$lib/types";

// Permission flags — mirror the Go constants (1 << iota starting at 0)
export const Permission = {
	Administrator: 1 << 0, // 1
	ViewChannels: 1 << 1, // 2
	SendMessages: 1 << 2, // 4
	ManageMessages: 1 << 3, // 8
	ManageChannels: 1 << 4, // 16
	ChangeNickname: 1 << 5, // 32
	JoinVoice: 1 << 6, // 64
	SpeakInVoice: 1 << 7, // 128
	ManageRoles: 1 << 8, // 256
	ManageInvites: 1 << 9, // 512
	CreateInvites: 1 << 10, // 1024
	ManageSpaceEmojis: 1 << 11, // 2048
	ManageSpaceBuckets: 1 << 12, // 4096
	ManageSpaceStickers: 1 << 13, // 8192
	ManageBots: 1 << 14, // 16384
	ManageSpaceAttachments: 1 << 15, // 32768
	ManageSpaceWebhooks: 1 << 16, // 65536
	PinMessages: 1 << 17, // 131072
	Video: 1 << 18, // 262144: turning on a camera and sharing the screen in voice
	KickMembers: 1 << 19, // 524288: removing from the space a member ranked below one's highest role (canModerate)
	BanMembers: 1 << 20, // 1048576: banning users (a member ranked below is removed), listing the bans and lifting them
	MuteMembers: 1 << 21, // 2097152: muting and deafening in voice a member ranked below one's highest role (canModerate)
	MoveMembers: 1 << 22, // 4194304: moving to another voice room, or disconnecting, a member ranked below (canModerate)
} as const;

export type PermissionFlag = (typeof Permission)[keyof typeof Permission];

/**
 * A permission a role can hold, as the role editor lists it: its name, and a line on what it allows. The keys are the
 * app's words (messages/en.json); `name` and `description` give them in the language of the moment, read when drawn.
 */
export interface PermissionInfo {
	flag: PermissionFlag;
	nameKey: MessageKey;
	descriptionKey: MessageKey;
	readonly name: string;
	readonly description: string;
}

function permissionInfo(flag: PermissionFlag, nameKey: MessageKey, descriptionKey: MessageKey): PermissionInfo {
	return {
		flag,
		nameKey,
		descriptionKey,
		get name() {
			return t(nameKey);
		},
		get description() {
			return t(descriptionKey);
		},
	};
}

/** Every permission a role can hold, as the role editor lists them, in the flags' order. */
export const ALL_PERMISSIONS: readonly PermissionInfo[] = [
	permissionInfo(Permission.Administrator, "perm_administrator", "perm_administrator_description"),
	permissionInfo(Permission.ViewChannels, "perm_view_rooms", "perm_view_rooms_description"),
	permissionInfo(Permission.SendMessages, "perm_send_messages", "perm_send_messages_description"),
	permissionInfo(Permission.ManageMessages, "perm_manage_messages", "perm_manage_messages_description"),
	permissionInfo(Permission.ManageChannels, "perm_manage_rooms", "perm_manage_rooms_description"),
	permissionInfo(Permission.ChangeNickname, "perm_change_nickname", "perm_change_nickname_description"),
	permissionInfo(Permission.JoinVoice, "perm_join_voice", "perm_join_voice_description"),
	permissionInfo(Permission.SpeakInVoice, "perm_speak_in_voice", "perm_speak_in_voice_description"),
	permissionInfo(Permission.ManageRoles, "perm_manage_roles", "perm_manage_roles_description"),
	permissionInfo(Permission.ManageInvites, "perm_manage_invites", "perm_manage_invites_description"),
	permissionInfo(Permission.CreateInvites, "perm_create_invites", "perm_create_invites_description"),
	permissionInfo(Permission.ManageSpaceEmojis, "perm_manage_emojis", "perm_manage_emojis_description"),
	permissionInfo(Permission.ManageSpaceBuckets, "perm_manage_buckets", "perm_manage_buckets_description"),
	permissionInfo(Permission.ManageSpaceStickers, "perm_manage_stickers", "perm_manage_stickers_description"),
	permissionInfo(Permission.ManageBots, "perm_manage_bots", "perm_manage_bots_description"),
	permissionInfo(Permission.ManageSpaceAttachments, "perm_manage_attachments", "perm_manage_attachments_description"),
	permissionInfo(Permission.ManageSpaceWebhooks, "perm_manage_webhooks", "perm_manage_webhooks_description"),
	permissionInfo(Permission.PinMessages, "perm_pin_messages", "perm_pin_messages_description"),
	permissionInfo(Permission.Video, "perm_video", "perm_video_description"),
	permissionInfo(Permission.KickMembers, "perm_kick_members", "perm_kick_members_description"),
	permissionInfo(Permission.BanMembers, "perm_ban_members", "perm_ban_members_description"),
	permissionInfo(Permission.MuteMembers, "perm_mute_members", "perm_mute_members_description"),
	permissionInfo(Permission.MoveMembers, "perm_move_members", "perm_move_members_description"),
];

// target_type values for RoomOverwrite
const OVERWRITE_ROLE = 0;
const OVERWRITE_MEMBER = 1;

/**
 * The current member's permissions in the space as a whole, as the API computes them for its space-level checks
 * (ComputeSpacePermissions, which checkSpacePermission reads): the owner and Administrators have them all, and anyone
 * else what their roles give, @everyone's included when they hold it. Room overwrites don't count here.
 */
export function computeSpacePermissions(space: GatewaySpace): number {
	const { member, member_roles, roles, id: spaceId, owner_id } = space;

	// No member loaded yet: @everyone's only, as computeRoomPermissions does
	if (!member) {
		return roles.find((r) => r.id === spaceId)?.permissions ?? 0;
	}
	if (member.user_id === owner_id) {
		return ~0 >>> 0;
	}

	let perms = 0;
	const myRoles = member_roles[member.user_id] ?? [];
	for (const role of roles) {
		if (myRoles.includes(role.id)) {
			perms |= role.permissions;
		}
	}
	if (perms & Permission.Administrator) {
		return ~0 >>> 0;
	}
	return perms;
}

/** Returns true if the current member has ALL of the given permission flags in the space as a whole. */
export function hasSpacePermission(space: GatewaySpace, permission: number): boolean {
	return (computeSpacePermissions(space) & permission) === permission;
}

/** The position of the highest role the current member holds (@everyone's is 0), or -1 when they hold none. */
export function highestRolePosition(space: GatewaySpace): number {
	const { member, member_roles, roles } = space;
	if (!member) return -1;
	const myRoles = member_roles[member.user_id] ?? [];
	let highest = -1;
	for (const role of roles) {
		if (myRoles.includes(role.id) && role.position > highest) {
			highest = role.position;
		}
	}
	return highest;
}

/**
 * Whether the current member may manage a role at this position, as the API's checkRoleHierarchy allows: edit or
 * delete it, assign it to a member or take it from one, or move a role there. Only roles below their highest one, or
 * any for the space's owner; unlike the permissions, Administrator doesn't change it. ManageRoles is checked apart.
 */
export function canManageRoleAt(space: GatewaySpace, position: number): boolean {
	if (space.member && space.member.user_id === space.owner_id) {
		return true;
	}
	return position < highestRolePosition(space);
}

/**
 * Where a member ranks for kicks and bans, as the API ranks them (highestRole in duvet-api's services/moderation.go): the
 * position of the highest role they hold, a higher position ranking higher. @everyone, whose ID is the space's, doesn't
 * count whatever its position, so a member who holds no other role is at -1, below every role. Unlike
 * highestRolePosition (the current member's, for managing roles, where @everyone counts), it takes any member by their
 * user ID.
 */
export function moderationRank(space: GatewaySpace, userId: string): number {
	const held = space.member_roles[userId] ?? [];
	let highest = -1;
	for (const role of space.roles) {
		if (role.id !== space.id && held.includes(role.id) && role.position > highest) {
			highest = role.position;
		}
	}
	return highest;
}

/** Whether a member who ranks at `actor` (moderationRank) may kick or ban one who ranks at `target`: only from strictly
 * above, so two members at one place can't act on each other (outranks, in the API). */
export function outranks(actor: number, target: number): boolean {
	return actor > target;
}

/**
 * Whether the current member may kick (KickMembers) or ban (BanMembers) the member `targetId` (their user ID), as the API
 * lets them: never the space's owner, nor themselves; the owner anyone else; anyone else, an Administrator too, with the
 * permission (Administrator gives it) and only a member who ranks below them (outranks).
 */
export function canModerate(space: GatewaySpace, targetId: string, permission: number): boolean {
	const actor = space.member?.user_id;
	if (!actor || targetId === actor || targetId === space.owner_id) return false;
	if (!hasSpacePermission(space, permission)) return false;
	return actor === space.owner_id || outranks(moderationRank(space, actor), moderationRank(space, targetId));
}

/**
 * Whether an edit may set a permission flag on a role, or as an overwrite's allow or deny: the API takes a newly set
 * flag only from someone who has it (`granted`: computeSpacePermissions for a role, computeRoomPermissions for an
 * overwrite), and keeping one already set (`saved`), or removing it, from anyone who may edit it.
 */
export function canSetPermission(granted: number, saved: number, flag: number): boolean {
	return ((granted | saved) & flag) === flag;
}

/**
 * Computes the effective permissions for the current member in a given room,
 * applying the standard overwrite cascade:
 *   1. Base permissions from the member's roles (OR'd together)
 *   2. Administrators bypass everything
 *   3. @everyone role overwrite  (deny → allow)
 *   4. Member's role overwrites  (deny → allow)
 *   5. Member-specific overwrite (deny → allow)
 *   6. Without ViewChannels in the room, no permission at all there
 */
export function computeRoomPermissions(space: GatewaySpace, room: GatewayRoom): number {
	const { member, member_roles, roles, room_overwrites, id: spaceId, owner_id } = space;

	// No member loaded yet — fall back to @everyone role permissions only, and to none without ViewChannels (6)
	if (!member) {
		const everyone = roles.find((r) => r.id === spaceId)?.permissions ?? 0;
		return everyone & Permission.ViewChannels ? everyone : 0;
	}
	// 0. Server owner bypasses all permissions
	if (member.user_id === owner_id) {
		return ~0 >>> 0;
	}

	// 1. Base permissions: OR all roles the member belongs to
	let perms = 0;
	const myRoles = member_roles[member.user_id] ?? [];

	for (const role of roles) {
		if (myRoles.includes(role.id)) {
			perms |= role.permissions;
		}
	}

	// 2. Administrators bypass all further checks
	if (perms & Permission.Administrator) {
		return ~0 >>> 0; // all bits set
	}

	// Filter overwrites that belong to this specific room
	const overwrites = room_overwrites.filter((o) => o.room_id === room.id);

	const apply = (deny: number, allow: number) => {
		perms &= ~deny;
		perms |= allow;
	};

	// 3. @everyone overwrite — the everyone role shares the space ID. Same rules as the server copies
	// (duvet-api and duvet-gateway ComputePermissionsForRoom): it only applies if the member holds the
	// role, and duplicate overwrites for it are combined.
	let everyoneAllow = 0;
	let everyoneDeny = 0;
	if (myRoles.includes(spaceId)) {
		for (const ow of overwrites) {
			if (ow.target_type === OVERWRITE_ROLE && ow.target_id === spaceId) {
				everyoneAllow |= ow.allow_flags;
				everyoneDeny |= ow.deny_flags;
			}
		}
	}
	apply(everyoneDeny, everyoneAllow);

	// 4. Role-specific overwrites for the member's roles (skip @everyone)
	// Aggregate all role overwrites first, then apply once (matches Discord model)
	let roleAllow = 0;
	let roleDeny = 0;
	for (const ow of overwrites) {
		if (ow.target_type === OVERWRITE_ROLE && ow.target_id !== spaceId && myRoles.includes(ow.target_id)) {
			roleAllow |= ow.allow_flags;
			roleDeny |= ow.deny_flags;
		}
	}
	apply(roleDeny, roleAllow);

	// 5. Member-specific overwrite
	const memberOw = overwrites.find((o) => o.target_type === OVERWRITE_MEMBER && o.target_id === member.user_id);
	apply(memberOw?.deny_flags ?? 0, memberOw?.allow_flags ?? 0);

	// 6. A member left without ViewChannels has no other permission in the room either, as the server copies
	// (and the mobile app's canInRoom) have it; the owner and Administrators returned above keep every one.
	return perms & Permission.ViewChannels ? perms : 0;
}

/** Returns true if the current member can view the given room. */
export function canViewRoom(space: GatewaySpace, room: GatewayRoom): boolean {
	const perms = computeRoomPermissions(space, room);
	return (perms & Permission.ViewChannels) !== 0;
}

/**
 * The rooms of a space its sidebar shows: those the current member can view, and each category holding any of them,
 * whether the member can view the category or not, with only those rooms. A category with no rooms in it shows when
 * the member can view it.
 */
export function shownRooms(space: GatewaySpace): GatewayRoom[] {
	const visible = new Set(space.rooms.filter((r) => r.type !== 3 && canViewRoom(space, r)).map((r) => r.id));
	return space.rooms.filter((room) => {
		if (room.type !== 3) return visible.has(room.id);
		const inside = space.rooms.filter((r) => r.parent_id === room.id);
		return inside.length === 0 ? canViewRoom(space, room) : inside.some((r) => visible.has(r.id));
	});
}

/** The rooms of a space a message can mention (`<#id>`): those the current member can view, categories aside. */
export function mentionableRooms(space: GatewaySpace): GatewayRoom[] {
	return space.rooms.filter((r) => r.type !== 3 && !r.deleted_at && canViewRoom(space, r));
}

/**
 * The name a mention of each room shows, by ID, over all the user's spaces. Only the rooms they can view have one, so
 * a mention of any other room, or of one that's gone, can't give its name away.
 */
export function roomNamesOf(spaces: GatewaySpace[]): Record<string, string> {
	const names: Record<string, string> = {};
	for (const space of spaces) for (const room of mentionableRooms(space)) names[room.id] = room.name;
	return names;
}

/** Whether the member `userId` may join a voice room, after the overwrites (JoinVoice, which takes ViewChannels): as
 * the API checks a move, which takes a room both the moderator and the member can join. */
export function canJoinVoiceAs(space: GatewaySpace, room: GatewayRoom, userId: string): boolean {
	const member = {
		id: "",
		space_id: space.id,
		alias: null,
		created_at: "",
		updated_at: "",
		...space.member,
		user_id: userId,
	};
	return (computeRoomPermissions({ ...space, member }, room) & Permission.JoinVoice) !== 0;
}

/** Returns true if the current member has ALL of the given permission flags in a room. */
export function hasPermission(space: GatewaySpace, room: GatewayRoom, permission: number): boolean {
	const perms = computeRoomPermissions(space, room);
	return (perms & permission) === permission;
}
