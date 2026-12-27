import { describe, expect, test } from "bun:test";
import { Permission } from "$lib/permissions";
import type {
	GatewayRole,
	GatewayRoom,
	GatewayRoomOverwrite,
	GatewaySpace,
	GatewayUser,
	GatewayVoiceState,
	RoomType,
} from "$lib/types";

// moderationOf's module has the confirmation and the toasts, .svelte.ts modules whose $state only Svelte's compiler
// knows: here it's the value itself.
Object.assign(globalThis, { $state: <T>(value: T) => value });
const { canChatWith, memberMenuItems, personOf, tiesOf, voiceModerationOf } = await import("$lib/member-menu");
type Input = Parameters<typeof memberMenuItems>[0];

const SPACE = "01920000-0000-7000-8000-0000000005a0";
const OWNER = "01920000-0000-7000-8000-00000000000a";
const ME = "01920000-0000-7000-8000-00000000b0b0";
const CAROL = "01920000-0000-7000-8000-00000000ca01";
const CAROL_MEMBER = "01920000-0000-7000-8000-00000000c0c0";

const role = (id: string, permissions: number, position: number): GatewayRole => ({
	id,
	space_id: SPACE,
	name: id,
	color_from: null,
	color_via: null,
	color_to: null,
	flags: 0,
	permissions,
	created_at: "",
	updated_at: "",
	hoisted: false,
	position,
});
const ROLES = [
	role(SPACE, 0, 0),
	role("helpers", Permission.KickMembers, 1),
	role("mods", Permission.BanMembers, 2),
	role("managers", Permission.ManageRoles, 3),
	role("admins", Permission.Administrator, 4),
];
// The Space as `me` has it, holding @everyone and `mine`; Carol holds @everyone and `hers`.
const space = (mine: string[], me = ME, hers: string[] = []): GatewaySpace => ({
	id: SPACE,
	name: "Alpha",
	description: null,
	banner: null,
	owner_id: OWNER,
	locale: null,
	member: { id: me, space_id: SPACE, user_id: me, alias: null, created_at: "", updated_at: "" },
	member_roles: { [me]: [SPACE, ...mine], [CAROL]: [SPACE, ...hers] },
	room_overwrites: [],
	rooms: [],
	members: [],
	roles: ROLES,
	users: [],
	created_at: "",
	updated_at: "",
});

const STRANGER = { friend: false, askedMe: false, askedThem: false, dm: false, shared: false };
const carol = { id: CAROL, memberId: CAROL_MEMBER, name: "Carol", isBot: false, flags: null };
const input = (change: Partial<Input> = {}): Input => ({
	me: { id: ME, staff: false },
	person: carol,
	space: space([]),
	ties: STRANGER,
	busy: false,
	inMyVoice: false,
	can: { profile: true, mention: true, removeFromGroup: false },
	encrypted: false,
	...change,
});

describe("a member's menu", () => {
	test("someone the user doesn't know: their profile, a mention, Add friend and their ID, nothing more", () => {
		expect(memberMenuItems(input())).toEqual({
			profile: true,
			mention: true,
			message: false,
			call: false,
			friend: "add",
			roles: [],
			displayName: false,
			transfer: false,
			sound: false,
			voice: null,
			moderation: null,
			removeFromGroup: false,
			shareHistory: false,
			staff: false,
			verify: false,
		});
	});

	test("what the list doesn't do isn't there: its profile, a mention in its chat, Remove from group", () => {
		const items = memberMenuItems(input({ can: { profile: false, mention: false, removeFromGroup: false } }));
		expect([items.profile, items.mention, items.removeFromGroup]).toEqual([false, false, false]);
	});

	test("a friend: Message, Call and Remove friend; Call waits for no other call", () => {
		const friend = memberMenuItems(input({ ties: { ...STRANGER, friend: true } }));
		expect([friend.message, friend.call, friend.friend]).toEqual([true, true, "remove"]);
		expect(memberMenuItems(input({ ties: { ...STRANGER, friend: true }, busy: true })).call).toBe(false);
	});

	test("someone the user has a direct conversation with: Message and Call, friends or not", () => {
		const items = memberMenuItems(input({ ties: { ...STRANGER, dm: true } }));
		expect([items.message, items.call, items.friend]).toEqual([true, true, "add"]);
	});

	test("a friend request: theirs is accepted from here; the user's own, waiting, offers nothing", () => {
		expect(memberMenuItems(input({ ties: { ...STRANGER, askedMe: true } })).friend).toBe("accept");
		expect(memberMenuItems(input({ ties: { ...STRANGER, askedThem: true } })).friend).toBeNull();
	});

	// Task 28: their security number, whose identity the API serves to friends and to whoever shares a conversation with
	// them, while this device's encrypted conversations are ready.
	test("Verify security number: for a friend, or someone the user shares a conversation with, once encryption is ready", () => {
		const friend = { ...STRANGER, friend: true };
		expect(memberMenuItems(input({ encrypted: true, ties: friend })).verify).toBe(true);
		expect(memberMenuItems(input({ encrypted: true, ties: { ...STRANGER, shared: true } })).verify).toBe(true);
		// Not a stranger, whose identity the API doesn't serve; not a bot, nor the user; nor before encryption is ready.
		expect(memberMenuItems(input({ encrypted: true })).verify).toBe(false);
		expect(memberMenuItems(input({ encrypted: true, ties: friend, person: { ...carol, isBot: true } })).verify).toBe(
			false,
		);
		expect(memberMenuItems(input({ encrypted: true, ties: friend, me: { id: CAROL, staff: false } })).verify).toBe(
			false,
		);
		expect(memberMenuItems(input({ ties: friend })).verify).toBe(false);
	});

	test("a bot: no friendship, no direct conversation and no call, which a bot can't take", () => {
		const items = memberMenuItems(input({ person: { ...carol, isBot: true }, ties: { ...STRANGER, dm: true } }));
		expect([items.message, items.call, items.friend]).toEqual([false, false, null]);
	});

	test("the user themselves: their display name, and none of what's for someone else", () => {
		// The Space's owner, who may act on anyone but themselves.
		const items = memberMenuItems(
			input({
				me: { id: OWNER, staff: false },
				person: { ...carol, id: OWNER },
				ties: { ...STRANGER, friend: true, dm: true },
				space: space([], OWNER),
			}),
		);
		expect(items).toMatchObject({ message: false, call: false, friend: null, displayName: true, moderation: null });
		const inGroup = input({ person: { ...carol, id: ME }, can: { ...input().can, removeFromGroup: true } });
		expect(memberMenuItems(inGroup).removeFromGroup).toBe(false);
	});

	test("Remove from group for the group's owner, on anyone else", () => {
		expect(
			memberMenuItems(input({ space: null, can: { ...input().can, removeFromGroup: true } })).removeFromGroup,
		).toBe(true);
	});

	// #696: how loud someone plays for the user alone, which nobody needs a permission, a friendship or a Space for.
	test("their volume and Mute for me, on anyone else in the user's voice, in any list", () => {
		expect(memberMenuItems(input({ inMyVoice: true })).sound).toBe(true);
		expect(memberMenuItems(input({ inMyVoice: true, space: null })).sound).toBe(true);
		expect(memberMenuItems(input({ inMyVoice: true, person: { ...carol, isBot: true } })).sound).toBe(true);
		// Not someone who's elsewhere, nor the user, whose own voice doesn't play here.
		expect(memberMenuItems(input()).sound).toBe(false);
		expect(memberMenuItems(input({ inMyVoice: true, person: { ...carol, id: ME } })).sound).toBe(false);
		expect(memberMenuItems(input({ inMyVoice: true, me: null })).sound).toBe(false);
	});

	// Task 30: an encrypted conversation's history, shared with another member who is a person, where the list shares it.
	test("Share history in a conversation's list, on anyone else who is a person", () => {
		const sharing = (change: Partial<Input> = {}) =>
			memberMenuItems(input({ space: null, can: { ...input().can, shareHistory: true }, ...change })).shareHistory;
		expect(sharing()).toBe(true);
		expect(sharing({ person: { ...carol, id: ME } })).toBe(false);
		expect(sharing({ person: { ...carol, isBot: true } })).toBe(false);
		expect(memberMenuItems(input({ space: null })).shareHistory).toBe(false);
	});
});

// The menu's Message and Call, and a profile's Send direct message.
describe("a direct conversation with someone", () => {
	const person = { id: CAROL, isBot: false };

	test("opens with a friend, and with someone the user has one with already", () => {
		expect(canChatWith(ME, person, { friend: true, dm: false })).toBe(true);
		expect(canChatWith(ME, person, { friend: false, dm: true })).toBe(true);
	});

	test("doesn't with a stranger, whom the API refuses, a bot, oneself, or nobody signed in", () => {
		expect(canChatWith(ME, person, { friend: false, dm: false })).toBe(false);
		expect(canChatWith(ME, { ...person, isBot: true }, { friend: true, dm: true })).toBe(false);
		expect(canChatWith(CAROL, person, { friend: true, dm: true })).toBe(false);
		expect(canChatWith(null, person, { friend: true, dm: true })).toBe(false);
	});
});

describe("a member's roles, within the user's reach", () => {
	const roles = (items: ReturnType<typeof memberMenuItems>) =>
		items.roles.map((r) => `${r.role.id}${r.held ? "✓" : ""}`);

	test("with Manage Roles, the roles below the user's highest, the highest first, ticked where the member holds them", () => {
		expect(roles(memberMenuItems(input({ space: space(["managers"], ME, ["helpers"]) })))).toEqual([
			"mods",
			"helpers✓",
		]);
	});

	test("the owner reaches every role; an Administrator those below their highest; never @everyone", () => {
		expect(roles(memberMenuItems(input({ space: space([], OWNER), me: { id: OWNER, staff: false } })))).toEqual([
			"admins",
			"managers",
			"mods",
			"helpers",
		]);
		expect(roles(memberMenuItems(input({ space: space(["admins"]) })))).toEqual(["managers", "mods", "helpers"]);
	});

	test("none without Manage Roles, outside a Space, or for a member whose member ID isn't known yet", () => {
		expect(memberMenuItems(input({ space: space(["mods"]) })).roles).toEqual([]);
		expect(memberMenuItems(input({ space: null })).roles).toEqual([]);
		expect(memberMenuItems(input({ space: space(["managers"]), person: { ...carol, memberId: "" } })).roles).toEqual(
			[],
		);
	});

	test("the user's own roles, as the API lets them change those too", () => {
		const items = memberMenuItems(
			input({ space: space(["managers", "helpers"]), person: { ...carol, id: ME, memberId: "m" } }),
		);
		expect(roles(items)).toEqual(["mods", "helpers✓"]);
	});
});

// #680: the API lets only the Space's owner hand it on, to another member who is a person.
describe("Transfer ownership", () => {
	const owner = { id: OWNER, staff: false };
	const owned = space([], OWNER);
	const transfers = (change: Partial<Input>) => memberMenuItems(input({ me: owner, space: owned, ...change })).transfer;

	test("for the Space's owner, on another member who is a person", () => {
		expect(transfers({})).toBe(true);
	});

	test("never on a bot, on themselves, or on someone whose member ID the list doesn't know", () => {
		expect(transfers({ person: { ...carol, isBot: true } })).toBe(false);
		expect(transfers({ person: { ...carol, id: OWNER } })).toBe(false);
		expect(transfers({ person: { ...carol, memberId: "" } })).toBe(false);
	});

	test("never for anyone but the owner, an Administrator neither, nor outside a Space", () => {
		expect(memberMenuItems(input({ space: space(["admins"]) })).transfer).toBe(false);
		expect(memberMenuItems(input({ space: space(["managers", "mods", "helpers"]) })).transfer).toBe(false);
		expect(transfers({ space: null })).toBe(false);
		expect(transfers({ me: null })).toBe(false);
	});
});

describe("Kick and Ban, as the API allows them", () => {
	test("for whom the user outranks, with the permission", () => {
		expect(memberMenuItems(input({ space: space(["helpers"]) })).moderation).toMatchObject({ kick: true, ban: false });
		expect(memberMenuItems(input({ space: space(["mods"]) })).moderation).toMatchObject({ kick: false, ban: true });
	});

	test("never on someone ranked as high, nor without the permission", () => {
		expect(memberMenuItems(input({ space: space(["helpers"], ME, ["helpers"]) })).moderation).toBeNull();
		expect(memberMenuItems(input({ space: space(["managers"]) })).moderation).toBeNull();
	});
});

// Voice moderation (#672): what a moderator may do to someone in a voice room of the Space, as the API's route takes it.
describe("their voice, for a moderator", () => {
	// @everyone views and joins every room; each of the others has one of the two permissions, or both.
	const VOICE = Permission.ViewChannels | Permission.JoinVoice;
	const VOICE_ROLES = [
		role(SPACE, VOICE, 0),
		role("muters", Permission.MuteMembers, 1),
		role("movers", Permission.MoveMembers, 2),
		role("both", Permission.MuteMembers | Permission.MoveMembers, 3),
	];
	const room = (id: string, position: number, type: RoomType = 2): GatewayRoom => ({
		id,
		space_id: SPACE,
		parent_id: null,
		type,
		name: id,
		description: null,
		position,
		nsfw: false,
		created_at: "",
		updated_at: "",
	});
	// Out of order, with a text room among them: Move to… lists the voice rooms by position.
	const ROOMS = [room("lounge", 3), room("general", 0), room("chat", 1, 1), room("stage", 2)];
	const inVoice = (state: Partial<GatewayVoiceState> = {}): GatewayVoiceState => ({
		room_id: "general",
		user_id: CAROL,
		muted: false,
		deafened: false,
		screen_sharing: false,
		camera: false,
		version: 1,
		...state,
	});
	// The Space as `me` has it, with Carol in its voice room "general" unless told otherwise.
	const voiceSpace = (
		mine: string[],
		change: Partial<GatewaySpace> = {},
		me = ME,
		hers: string[] = [],
	): GatewaySpace => ({
		...space(mine, me, hers),
		roles: VOICE_ROLES,
		rooms: ROOMS,
		voice_states: [inVoice()],
		...change,
	});
	const voiceOf = (of: GatewaySpace | null, me = ME, person: Pick<typeof carol, "id" | "memberId"> = carol) =>
		voiceModerationOf(me, person, of);
	const names = (rooms: GatewayRoom[] | undefined) => rooms?.map((r) => r.name);

	test("Mute and Deafen take Mute Members; Move to… and Disconnect, Move Members", () => {
		expect(voiceOf(voiceSpace(["muters"]))).toEqual({
			roomId: "general",
			muted: false,
			deafened: false,
			mute: true,
			moveTo: [],
			disconnect: false,
		});
		const moves = voiceOf(voiceSpace(["movers"]));
		expect(moves).toMatchObject({ mute: false, disconnect: true });
		expect(names(moves?.moveTo)).toEqual(["stage", "lounge"]);
		expect(voiceOf(voiceSpace(["both"]))).toMatchObject({ mute: true, disconnect: true });
	});

	test("read Unmute and Undeafen while a moderator holds them, by the voice state's own flags", () => {
		const held = voiceSpace(["both"], { voice_states: [inVoice({ server_muted: true, server_deafened: true })] });
		expect(voiceOf(held)).toMatchObject({ muted: true, deafened: true });
		// What they chose themselves isn't a moderator's: the items still read Mute and Deafen.
		const chose = voiceSpace(["both"], { voice_states: [inVoice({ muted: true, deafened: true })] });
		expect(voiceOf(chose)).toMatchObject({ muted: false, deafened: false });
	});

	test("nothing while they aren't in the Space's voice, outside a Space, or without their member ID", () => {
		expect(voiceOf(voiceSpace(["both"], { voice_states: [] }))).toBeNull();
		expect(voiceOf(voiceSpace(["both"], { voice_states: undefined }))).toBeNull();
		expect(voiceOf(null)).toBeNull();
		expect(voiceOf(voiceSpace(["both"]), ME, { ...carol, memberId: "" })).toBeNull();
		expect(voiceOf(voiceSpace([]))).toBeNull();
	});

	test("never on someone ranked as high, nor on the owner; the owner on anyone else", () => {
		expect(voiceOf(voiceSpace(["both"], {}, ME, ["both"]))).toBeNull();
		expect(
			voiceOf(voiceSpace(["both"], { voice_states: [inVoice({ user_id: OWNER })] }), ME, { id: OWNER, memberId: "m" }),
		).toBeNull();
		const owned = voiceSpace([], {}, OWNER, ["both"]);
		expect(voiceOf(owned, OWNER)).toMatchObject({ mute: true, disconnect: true });
		expect(names(voiceOf(owned, OWNER)?.moveTo)).toEqual(["stage", "lounge"]);
	});

	test("Move to… lists only the other voice rooms both of them can join", () => {
		const deny = (room_id: string, target_id: string, deny_flags: number): GatewayRoomOverwrite => ({
			id: `overwrite-${room_id}-${target_id}`,
			room_id,
			target_id,
			target_type: 0,
			allow_flags: 0,
			deny_flags,
			created_at: "",
			updated_at: "",
		});
		const guarded = voiceSpace(["movers"], {
			rooms: [...ROOMS, room("studio", 4)],
			room_overwrites: [
				// Carol holds "guests", which may not join the lounge; the user holds "movers", which may not join the stage.
				deny("lounge", "guests", Permission.JoinVoice),
				deny("stage", "movers", Permission.JoinVoice),
			],
			roles: [...VOICE_ROLES, role("guests", 0, 0)],
			member_roles: { [ME]: [SPACE, "movers"], [CAROL]: [SPACE, "guests"] },
		});
		expect(names(voiceOf(guarded)?.moveTo)).toEqual(["studio"]);
	});

	test("Move to… lists the rooms as the sidebar does: those in no category, then each category's", () => {
		// A category's rooms are numbered from 0 again, so their positions alone would put them first.
		const inCategory = (id: string, position: number): GatewayRoom => ({ ...room(id, position), parent_id: "cat" });
		const ordered = voiceSpace(["movers"], {
			rooms: [
				inCategory("studio", 1),
				room("general", 0),
				inCategory("stage", 0),
				room("cat", 1, 3),
				room("lounge", 2),
			],
		});
		expect(names(voiceOf(ordered)?.moveTo)).toEqual(["lounge", "stage", "studio"]);
	});

	test("are the menu's, for someone else: never on the user's own row", () => {
		expect(memberMenuItems(input({ space: voiceSpace(["both"]) })).voice).toMatchObject({ mute: true });
		const self = { ...carol, id: ME };
		const ownVoice = voiceSpace(["both"], { voice_states: [inVoice({ user_id: ME })] });
		expect(memberMenuItems(input({ space: ownVoice, person: self })).voice).toBeNull();
		expect(memberMenuItems(input({ space: voiceSpace(["both"]), me: null })).voice).toBeNull();
	});
});

describe("Duvet staff", () => {
	test("edit the flags and badges of someone whose flags the list knows", () => {
		const staff = { id: ME, staff: true };
		expect(memberMenuItems(input({ me: staff, person: { ...carol, flags: { flags: 0, badges: 1 } } })).staff).toBe(
			true,
		);
		expect(memberMenuItems(input({ me: staff })).staff).toBe(false);
		expect(memberMenuItems(input({ person: { ...carol, flags: { flags: 0, badges: 1 } } })).staff).toBe(false);
	});
});

describe("a list's member, as the menu takes them", () => {
	const listed = { id: CAROL, member_id: CAROL_MEMBER, username: "Carol", is_bot: false };
	test("a Space's: their member ID, and their flags where the Space has their user", () => {
		const user: GatewayUser = {
			id: CAROL,
			username: "carol",
			email_verified: true,
			alias: "Carol",
			avatar: null,
			banner: null,
			bio: null,
			flags: 1,
			badges: 2,
			is_bot: false,
			created_at: "",
			updated_at: "",
		};
		const withUser = { ...space([]), users: [user] };
		expect(personOf(listed, withUser)).toEqual({ ...carol, flags: { flags: 1, badges: 2 } });
		expect(personOf(listed, space([])).flags).toBeNull();
	});

	test("a conversation's: no Space member ID, which theirs isn't", () => {
		expect(personOf(listed, null)).toEqual({ ...carol, memberId: "", flags: null });
	});

	test("the gateway's own row for the user, whose member ID is their user ID until a page brings theirs: none", () => {
		expect(personOf({ ...listed, member_id: CAROL }, space([])).memberId).toBe("");
	});
});

describe("where the user stands with someone", () => {
	type Between = { sender_id: string; recipient_id: string };
	type Chat = { type: 1 | 2; members: { user_id: string }[] };
	const friendOf = (sender: string, recipient: string): Between => ({ sender_id: sender, recipient_id: recipient });
	const request = friendOf;
	const chat = (type: 1 | 2, users: string[]): Chat => ({ type, members: users.map((user_id) => ({ user_id })) });

	test("friends either way round, requests each way, and a direct conversation (a group's isn't one)", () => {
		const ties = (friends: Between[], received: Between[], sent: Between[], chats: Chat[]) =>
			tiesOf(CAROL, ME, { friends, received, sent, conversations: chats });
		expect(ties([friendOf(CAROL, ME)], [], [], [])).toEqual({ ...STRANGER, friend: true });
		expect(ties([friendOf(ME, CAROL)], [], [], []).friend).toBe(true);
		expect(ties([friendOf(ME, OWNER)], [], [], []).friend).toBe(false);
		expect(ties([], [request(CAROL, ME)], [], []).askedMe).toBe(true);
		expect(ties([], [], [request(ME, CAROL)], []).askedThem).toBe(true);
		expect(ties([], [], [], [chat(1, [ME, CAROL])]).dm).toBe(true);
		expect(ties([], [], [], [chat(2, [ME, CAROL, OWNER])]).dm).toBe(false);
		// Any conversation with them, a group's too, has the API serve their identity.
		expect(ties([], [], [], [chat(2, [ME, CAROL, OWNER])]).shared).toBe(true);
		expect(ties([], [], [], [chat(1, [ME, CAROL])]).shared).toBe(true);
		expect(ties([], [], [], [chat(2, [ME, OWNER])]).shared).toBe(false);
	});
});
