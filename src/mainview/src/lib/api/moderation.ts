import api from "$lib/api/api";
import type { GatewayMember, SpaceBan } from "$lib/types";

/** How many bans a page of a space's list asks for: the API's default (it gives 1 to 100 at a time). */
export const BANS_PAGE_SIZE = 50;

/** Removes a member from the space (Kick Members), by their member ID, as the space's member list gives it: they can join
 * again with an invite. The space's members hear SPACE_MEMBER_REMOVE, and they SPACE_DELETE. */
export async function kickMember(spaceId: string, memberId: string): Promise<void> {
	await api.delete(`/api/spaces/${spaceId}/members/${memberId}`);
}

/**
 * Bans a user from the space (Ban Members), with a reason or none (the API trims it, and takes 512 characters at most): a
 * member is removed from it as a kick removes them, and they can't join again until the ban is lifted. The API answers
 * 201 with the new ban, or 200 with the ban that was there already, which stays as it was.
 */
export async function banUser(spaceId: string, userId: string, reason?: string): Promise<SpaceBan> {
	const response = await api.put<SpaceBan>(`/api/spaces/${spaceId}/bans/${userId}`, reason ? { reason } : undefined);
	return response.data;
}

/** Lifts a user's ban from the space (Ban Members): they can join again. */
export async function unbanUser(spaceId: string, userId: string): Promise<void> {
	await api.delete(`/api/spaces/${spaceId}/bans/${userId}`);
}

/** A page of the space's bans (Ban Members), in the order of the banned users' IDs: `count` of them, the first ones after
 * the user ID `after` (null: from the first). */
export async function getSpaceBans(spaceId: string, after: string | null, count = BANS_PAGE_SIZE): Promise<SpaceBan[]> {
	const response = await api.get<SpaceBan[]>(`/api/spaces/${spaceId}/bans`, { params: { after, count } });
	return response.data;
}

/** What a moderator changes of a member's voice: their mute and deafen (MuteMembers), or the voice room they're in
 * (MoveMembers), another of the Space's that both of them can join, or null to disconnect them. */
export interface VoiceModeration {
	muted?: boolean;
	deafened?: boolean;
	room_id?: string | null;
}

/** Mutes, deafens, moves or disconnects a member in the Space's voice, by their member ID: the API refuses it as a kick,
 * never the owner nor oneself, and anyone but the owner only on a member ranked below them. It answers with the member. */
export async function moderateVoice(
	spaceId: string,
	memberId: string,
	change: VoiceModeration,
): Promise<GatewayMember> {
	const response = await api.patch<GatewayMember>(`/api/spaces/${spaceId}/members/${memberId}/voice`, change);
	return response.data;
}
