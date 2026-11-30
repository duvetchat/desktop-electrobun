import api, { requestLimits, type UploadOptions } from "$lib/api/api";
import type { GatewayUser, GatewayMember, SpaceUpdateEvent } from "$lib/types";

/** How many of a Space's members a page asks for: the most the API gives (100), as a Space's settings load every page. */
export const MEMBERS_PAGE_SIZE = 100;

export interface SpaceMemberWithUser extends GatewayMember {
	user: GatewayUser;
	max_pos: number;
}

export async function createSpace(name: string, description?: string): Promise<void> {
	const payload: { name: string; description?: string } = { name };
	if (description) payload.description = description;

	await api.post("/api/spaces", payload);
}

export async function getSpaceMembers(
	spaceId: string,
	cursor?: { id: string; pos: number | null },
	signal?: AbortSignal,
): Promise<SpaceMemberWithUser[]> {
	const response = await api.get(`/api/spaces/${spaceId}/members`, {
		params: { count: MEMBERS_PAGE_SIZE, after_id: cursor?.id, after_pos: cursor?.pos },
		signal,
	});

	return response.data;
}

export async function getSpaceMember(spaceId: string, memberId: string): Promise<SpaceMemberWithUser> {
	const response = await api.get(`/api/spaces/${spaceId}/members/${memberId}`);
	return response.data;
}

/** The spaces the user is leaving, or has left, from this client: their SPACE_DELETE, which may come before the answer,
 * says nothing of the voice it ends there (#213). That SPACE_DELETE takes the space off, and so does a leave refused. */
export const spacesLeftHere = new Set<string>();

export async function leaveSpace(spaceId: string): Promise<void> {
	spacesLeftHere.add(spaceId);
	try {
		await api.delete(`/api/spaces/${spaceId}/members/@me`);
	} catch (err) {
		spacesLeftHere.delete(spaceId);
		throw err;
	}
}

/** Deletes a space, for everyone in it: only its owner may (403 for anyone else, 404 once it's gone). Every member
 * then gets SPACE_DELETE. */
export async function deleteSpace(spaceId: string): Promise<void> {
	await api.delete(`/api/spaces/${spaceId}`);
}

/** Hands a Space to one of its members who is a person, by their user ID: only its owner may (403 for anyone else, an
 * Administrator too). The owner stays a member with their roles. Answers with the Space as saved, its new owner in it,
 * and its members then get SPACE_UPDATE. */
export async function transferSpaceOwnership(spaceId: string, userId: string): Promise<SpaceUpdateEvent> {
	const res = await api.put<SpaceUpdateEvent>(`/api/spaces/${spaceId}/owner`, { user_id: userId });
	return res.data;
}

/** Changes a space; with a new icon or banner, or one removed, as a form, which upload follows. */
export async function updateSpace(
	spaceId: string,
	data: {
		name?: string;
		description?: string | null;
		locale?: string | null;
		banner?: File | null;
		icon?: File | null;
		remove_banner?: boolean;
		remove_icon?: boolean;
		/** What its members are notified of until they choose: every message (0) or only mentions (1). */
		default_notifications?: 0 | 1;
	},
	upload?: UploadOptions,
): Promise<any> {
	const hasFiles = data.banner instanceof File || data.icon instanceof File;
	if (hasFiles || data.remove_banner || data.remove_icon) {
		const form = new FormData();
		if (data.name) form.append("name", data.name);
		// A field the save clears goes empty, which the API clears as it does a JSON null (api#448); one the save doesn't
		// touch is left out, which the API keeps.
		if (data.description !== undefined) form.append("description", data.description ?? "");
		if (data.locale !== undefined) form.append("locale", data.locale ?? "");
		if (data.banner instanceof File) form.append("banner", data.banner);
		if (data.icon instanceof File) form.append("icon", data.icon);
		if (data.remove_banner) form.append("remove_banner", "true");
		if (data.remove_icon) form.append("remove_icon", "true");
		if (data.default_notifications !== undefined) {
			form.append("default_notifications", String(data.default_notifications));
		}
		const res = await api.patch(`/api/spaces/${spaceId}`, form, upload);
		return res.data;
	}
	const res = await api.patch(`/api/spaces/${spaceId}`, {
		name: data.name,
		description: data.description,
		locale: data.locale,
		default_notifications: data.default_notifications,
	});
	return res.data;
}

// ── Space Attachments ───────────────────────────────────────────────────────

export interface SpaceAttachment {
	id: string;
	message_id: string | null;
	filename: string;
	content_type: string;
	size_bytes: number;
	width?: number | null;
	height?: number | null;
	created_at: string;
	url?: string;
}

/** The space's own uploads; with `bucket` (a bucket ID), only those in that bucket. */
export async function getSpaceAttachments(spaceId: string, bucket?: string): Promise<SpaceAttachment[]> {
	const res = await api.get(`/api/spaces/${spaceId}/attachments`, { params: { bucket } });
	return res.data;
}

export async function getSpaceStorageUsed(spaceId: string): Promise<{ total_size: number }> {
	const res = await api.get(`/api/spaces/${spaceId}/attachments/storage`);
	return res.data;
}

// The API deletes a file from its storage before it answers, each call within 30 s, so a deletion of every file takes
// as long as their number (#217).
export async function deleteSpaceAttachment(spaceId: string, attachmentId: string): Promise<void> {
	await api.delete(`/api/spaces/${spaceId}/attachments/${attachmentId}`, { answerMs: requestLimits.slowAnswerMs });
}

export async function deleteAllSpaceAttachments(spaceId: string): Promise<void> {
	await api.delete(`/api/spaces/${spaceId}/attachments`, { answerMs: Infinity });
}
