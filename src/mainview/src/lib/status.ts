import type { Conversation } from "$lib/api/conversations";
import type { Friend } from "$lib/api/friends";
import type { MessageKey } from "$lib/i18n";
import type { CallState } from "$lib/stores.svelte";
import type {
	ChosenStatus,
	ClientStatus,
	GatewayUserStatusUpdate,
	MemberOnSidebar,
	Presence,
	UserStatus,
} from "$lib/types";

/** The statuses a user can choose (PUT /api/users/@me/status), as the user panel's menu lists them, in the order of
 * the profile's status pill (#775). Others see the one chosen while the user is connected, but invisible, which they
 * see as offline. Their words are messages (#464), which the menu reads with t() as it draws. */
export const STATUS_CHOICES: { status: ChosenStatus; label: MessageKey; description?: MessageKey }[] = [
	{ status: 1, label: "status_online", description: "status_online_note" },
	{ status: 2, label: "status_dnd", description: "status_dnd_note" },
	{ status: 3, label: "status_idle", description: "status_idle_note" },
	{ status: 4, label: "status_invisible", description: "status_invisible_note" },
];

/** The status a user chose, from what their READY or /users/@me says: do not disturb, away or invisible, or else online
 * (a gateway from before there were statuses to choose says nothing). */
export function chosenStatus(status: number | undefined): ChosenStatus {
	return status === 2 || status === 3 || status === 4 ? status : 1;
}

/** The status the user chose, from a USER_STATUS_UPDATE about them while this client is connected: everyone sees an
 * invisible user offline, the user too, so offline there says they chose to be invisible (#775). */
export function ownStatus(status: UserStatus): ChosenStatus {
	return status === 0 ? 4 : status;
}

/** The background of the dot that shows a status on an avatar, and of the phone in its place (StatusDot). */
export function statusDotClass(status: MemberOnSidebar["status"]): string {
	switch (status) {
		case "online":
			// Ice, alive (app.css).
			return "bg-duvet-alive";
		case "idle":
			return "bg-duvet-warn";
		case "dnd":
			return "bg-duvet-danger";
		default:
			return "bg-duvet-ink2";
	}
}

/** Whether a client status says its user is connected only from the mobile app, whose status then shows as a phone
 * rather than a dot: mobile is its one platform, as duvet_client's ClientStatus.isMobileOnly reads it. */
export function isMobileOnly(clientStatus: ClientStatus | undefined): boolean {
	const platforms = Object.keys(clientStatus ?? {});
	return platforms.length === 1 && platforms[0] === "mobile";
}

/** Whether a call plays its sound: a call coming in rings unless the user is in do not disturb, where it shows
 * without a sound; the one the user places always rings back. */
export function callRings(state: CallState, status: ChosenStatus | undefined): boolean {
	return state === "calling" || (state === "ringing" && status !== 2);
}

/** Where a member's presence in one space is kept among others' (userStatusCache), beside each user's global presence
 * under their ID. */
export function spaceStatusKey(userId: string, spaceId: string): string {
	return `${userId}:${spaceId}`;
}

/** A presence as the status cache keeps it, out of the event or the list that gives it: the status, and the client
 * status beside it, which an offline user has none of. */
function keptPresence({ status_id, client_status }: Presence): Presence {
	return status_id !== 0 && client_status ? { status_id, client_status } : { status_id };
}

/** Keeps a member's presence as a space gives it (SPACE_CREATE's member_statuses and member_client_status,
 * SPACE_MEMBER_ADD): their status, with their client status. A bot's is its presence in that space alone, so it goes
 * to that space's entry only; a person's is their global presence. Where the space doesn't say who is a bot (`isBot`
 * unknown, as in member_statuses), it goes to both: a space shows a bot by its entry there and a person by their
 * global one (memberStatus), so neither reads the other's. */
export function noteMemberStatus(
	statuses: Map<string, Presence>,
	userId: string,
	spaceId: string,
	presence: Presence,
	isBot?: boolean,
) {
	const kept = keptPresence(presence);
	if (isBot !== true) statuses.set(userId, kept);
	if (isBot !== false) statuses.set(spaceStatusKey(userId, spaceId), kept);
}

/** Forgets a member's presence in a space they left (SPACE_MEMBER_REMOVE). Their global presence stays: a person's
 * shows in their conversations and among friends. */
export function forgetMemberStatus(statuses: Map<string, Presence>, userId: string, spaceId: string) {
	statuses.delete(spaceStatusKey(userId, spaceId));
}

/** Forgets every member's presence in a space the user is no longer in (SPACE_DELETE), so a bot's there can't outlive
 * the space: a SPACE_CREATE of it later leaves out a bot whose shard is down, and sets nothing for it. */
export function forgetSpaceStatuses(statuses: Map<string, Presence>, spaceId: string) {
	const suffix = spaceStatusKey("", spaceId);
	for (const key of statuses.keys()) {
		if (key.endsWith(suffix)) statuses.delete(key);
	}
}

/** Applies a USER_STATUS_UPDATE: the status and the client status it carries. One with a space_id is a bot's presence
 * in that space, its shard's there: only that space's entry takes it. One without is the user's global presence.
 * Offline removes the entry. */
export function applyStatusUpdate(statuses: Map<string, Presence>, update: GatewayUserStatusUpdate) {
	const key = update.space_id ? spaceStatusKey(update.user_id, update.space_id) : update.user_id;
	if (update.status_id === 0) statuses.delete(key);
	else statuses.set(key, keptPresence(update));
}

/** Takes the presences a list the API read gives (each user's status, with their client status) for the users the
 * gateway hasn't told us about yet: what it says comes live, so it's newer. Returns whose it took. */
function rememberPresences(statuses: Map<string, Presence>, listed: [string, Partial<Presence>][]): Set<string> {
	const learned = new Set<string>();
	for (const [userId, { status_id, client_status }] of listed) {
		if (status_id && !statuses.has(userId)) {
			statuses.set(userId, keptPresence({ status_id, client_status }));
			learned.add(userId);
		}
	}
	return learned;
}

/** Takes the presences a friends list gives (each friend's status, with their client status) for the friends the
 * gateway hasn't told us about yet (rememberPresences). Friends hear each other's changes from then on, also with no
 * space in common. Returns whose it took. */
export function rememberFriendPresences(
	statuses: Map<string, Presence>,
	list: Friend[],
	me: string | undefined,
): Set<string> {
	return rememberPresences(
		statuses,
		list.map((f) => [f.sender_id === me ? f.recipient_id : f.sender_id, f]),
	);
}

/** Takes the presences a conversations list gives their members, the user's own aside, for those the gateway hasn't
 * told us about yet (rememberPresences). A DM's or a group's members hear each other's changes from then on, friends or
 * not, with a space in common or not. Returns whose it took. */
export function rememberConversationPresences(
	statuses: Map<string, Presence>,
	list: Pick<Conversation, "members">[],
	me: string | undefined,
): Set<string> {
	return rememberPresences(
		statuses,
		list.flatMap((c) =>
			c.members.filter((m) => m.user_id !== me).map((m): [string, Partial<Presence>] => [m.user_id, m]),
		),
	);
}

/** Keeps the presence an event gives a conversation's member (CONVERSATION_CREATE's members, CONVERSATION_MEMBER_ADD),
 * as a space's events give theirs (noteMemberStatus): the API's as it sent the event, newer than what's kept of someone
 * whose changes stopped reaching the user (a friend no more, a space left). One without a presence, from an API from
 * before it, changes nothing. */
export function noteConversationMemberStatus(
	statuses: Map<string, Presence>,
	userId: string,
	{ status_id, client_status }: Partial<Presence>,
) {
	if (status_id !== undefined) statuses.set(userId, keptPresence({ status_id, client_status }));
}

/** A member's status as a space shows it. A bot's is its status in that space alone, so it's offline there while the
 * shard that holds the space is down, whatever its other shards do; anyone else's is their global status. */
export function memberStatus(
	statuses: ReadonlyMap<string, Presence>,
	user: { id: string; is_bot?: boolean },
	spaceId: string,
): UserStatus {
	return statuses.get(user.is_bot ? spaceStatusKey(user.id, spaceId) : user.id)?.status_id ?? 0;
}

/** Whether a member shows as connected only from the mobile app: by their global presence, as a person's status in a
 * space is their global one. Never a bot: its status in a space is its shards', and its connections all count as
 * desktop. */
export function memberMobileOnly(
	statuses: ReadonlyMap<string, Presence>,
	user: { id: string; is_bot?: boolean },
): boolean {
	return !user.is_bot && isMobileOnly(statuses.get(user.id)?.client_status);
}
