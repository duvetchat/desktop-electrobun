import api, { FetchError, requestLimits } from "$lib/api/api";
import type { ChosenStatus, StorageTransfer, StorageTransferFile, StorageTransferFileStatus } from "$lib/types";

interface UserMeResult {
	id: string;
	username: string;
	email: string;
	email_verified: boolean;
	alias: string;
	birthdate: string | null;
	phone: string | null;
	avatar: string | null;
	banner: string | null;
	/** The bio, null when there's none. */
	bio: string | null;
	/** The custom status (lib/custom-status.ts), each null when there's none. */
	status_text?: string | null;
	status_emoji?: string | null;
	created_at: string;
	updated_at: string;
	/** The status the user chose; a bot has none. */
	status?: ChosenStatus;
}

export interface UpdateUserPayload {
	username?: string;
	alias?: string | null;
	avatar?: string | null;
	banner?: string | null;
	/** The bio, at most BIO_MAX_LENGTH characters: "" or null clears it, and leaving it out keeps it. */
	bio?: string | null;
	/** The custom status: its text, one line of STATUS_TEXT_MAX_LENGTH characters at most (lib/custom-status.ts), and
	 * its emoji, a Unicode emoji or the ID of a custom emoji of a Space the user is in. "" or null clears each, and
	 * leaving it out keeps it. */
	status_text?: string | null;
	status_emoji?: string | null;
}

/** How many characters (code points, as the API counts them) a bio holds. */
export const BIO_MAX_LENGTH = 190;

export async function updateUser(data: UpdateUserPayload): Promise<UserMeResult> {
	const response = await api.patch("/api/users/@me", data);
	return response.data;
}

export interface UserAttachment {
	id: string;
	message_id: string;
	filename: string;
	content_type: string;
	size_bytes: number;
	width?: number | null;
	height?: number | null;
	created_at: string;
	url?: string;
	/** What it holds: 0 a file as uploaded, 1 a conversation's encrypted file, which only its message names. */
	kind?: number;
}

export interface StorageStatus {
	used_bytes: number;
	max_bytes: number;
	upload_limit_bytes: number;
	percentage_used: number;
}

export async function getMyStorageStatus(): Promise<StorageStatus> {
	const res = await api.get("/api/users/@me/storage");
	return res.data;
}

/** Your files; with `bucket` ("default" or a bucket ID), only those in that storage. */
export async function getMyAttachments(bucket?: string): Promise<UserAttachment[]> {
	const res = await api.get("/api/users/@me/attachments", { params: { bucket } });
	return res.data;
}

// The API deletes a file from its storage before it answers, each call within 30 s, so a deletion of every file takes
// as long as their number (#217).
export async function deleteMyAttachment(id: string): Promise<void> {
	await api.delete(`/api/users/@me/attachments/${id}`, { answerMs: requestLimits.slowAnswerMs });
}

export async function deleteAllMyAttachments(): Promise<void> {
	await api.delete("/api/users/@me/attachments", { answerMs: Infinity });
}

// ── Storage Buckets ──────────────────────────────────────────────────────────

export interface StorageBucket {
	id: string;
	owner_id: string;
	name: string;
	endpoint: string;
	region: string;
	bucket_name: string;
	access_key_id: string;
	is_active: boolean;
	is_default: boolean;
	use_path_style: boolean;
	max_bytes?: number | null;
	upload_limit_bytes?: number | null;
	used_bytes: number;
	created_at: string;
	updated_at: string;
}

export interface CreateBucketPayload {
	name: string;
	endpoint: string;
	region?: string;
	bucket_name: string;
	access_key_id: string;
	secret_access_key: string;
	use_path_style?: boolean;
	max_bytes?: number | null;
	upload_limit_bytes?: number | null;
}

export interface UpdateBucketPayload {
	name: string;
	endpoint: string;
	region?: string;
	bucket_name: string;
	access_key_id: string;
	secret_access_key: string;
	use_path_style?: boolean;
	max_bytes?: number | null;
	upload_limit_bytes?: number | null;
}

export async function getMyBuckets(): Promise<StorageBucket[]> {
	const res = await api.get("/api/users/@me/buckets");
	return res.data;
}

/**
 * The most a file of the user's takes where it goes, as the API's checkUploadLimit reads it: their active bucket's limit
 * (none when it has none), else their storage's.
 */
export async function myFileLimit(): Promise<number | null> {
	const active = (await getMyBuckets()).find((bucket) => bucket.is_active);
	if (active) return active.upload_limit_bytes ?? null;
	return (await getMyStorageStatus()).upload_limit_bytes;
}

// The API checks a bucket it registers or edits for 30 s at most before it answers (#217).
export async function createMyBucket(data: CreateBucketPayload): Promise<StorageBucket> {
	const res = await api.post("/api/users/@me/buckets", data, { answerMs: requestLimits.slowAnswerMs });
	return res.data;
}

export async function updateMyBucket(id: string, data: UpdateBucketPayload): Promise<StorageBucket> {
	const res = await api.patch(`/api/users/@me/buckets/${id}`, data, { answerMs: requestLimits.slowAnswerMs });
	return res.data;
}

/** Deletes a bucket. One with files is a 409 (`bucket has files`, with their count in `files`) unless
 * `deleteFiles` deletes them first, which takes as long as their number before the API answers. */
export async function deleteMyBucket(id: string, deleteFiles = false): Promise<void> {
	await api.delete(`/api/users/@me/buckets/${id}`, {
		params: { delete_files: deleteFiles || undefined },
		answerMs: deleteFiles ? Infinity : undefined,
	});
}

export async function activateMyBucket(id: string): Promise<void> {
	await api.post(`/api/users/@me/buckets/${id}/activate`);
}

export async function deactivateMyBucket(id: string): Promise<void> {
	await api.post(`/api/users/@me/buckets/${id}/deactivate`);
}

// ── Storage Transfers ────────────────────────────────────────────────────────

/** A move of files between two storages of one owner. With neither `attachment_ids` nor `kinds` it
 * takes every file in the source. */
export interface CreateTransferPayload {
	/** "default" (a user's default storage) or a bucket ID. */
	source: string;
	target: string;
	/** At most 1000, each in the source. Not with `kinds`. */
	attachment_ids?: string[];
	kinds?: ("image" | "video" | "audio" | "other")[];
	/** The originals stay in the source. Only when the source is a bucket. */
	keep_source?: boolean;
}

/** A page of a transfer's files, in attachment ID order: those after `after`, optionally in one status. */
export interface TransferFilesQuery {
	status?: StorageTransferFileStatus;
	after?: string;
	/** 1-1000, 100 by default. */
	limit?: number;
}

// The API probes the transfer's buckets for 30 s at most before it answers (#217).
export async function createMyTransfer(data: CreateTransferPayload): Promise<StorageTransfer> {
	const res = await api.post("/api/users/@me/storage/transfers", data, { answerMs: requestLimits.slowAnswerMs });
	return res.data;
}

/** Your latest 20 transfers, newest first. */
export async function getMyTransfers(): Promise<StorageTransfer[]> {
	const res = await api.get("/api/users/@me/storage/transfers");
	return res.data;
}

export async function getMyTransfer(id: string): Promise<StorageTransfer> {
	const res = await api.get(`/api/users/@me/storage/transfers/${id}`);
	return res.data;
}

export async function getMyTransferFiles(id: string, query: TransferFilesQuery = {}): Promise<StorageTransferFile[]> {
	const res = await api.get(`/api/users/@me/storage/transfers/${id}/files`, { params: { ...query } });
	return res.data;
}

/** Stops a transfer after the file it's on; what moved stays in the target. */
export async function cancelMyTransfer(id: string): Promise<void> {
	await api.post(`/api/users/@me/storage/transfers/${id}/cancel`);
}

export async function uploadProfileImage(
	kind: "avatar" | "banner",
	file: Blob,
	crop: { x: number; y: number; w: number; h: number },
): Promise<UserMeResult> {
	const form = new FormData();
	form.append(kind, file);
	form.append(`${kind}_crop_x`, String(Math.round(crop.x)));
	form.append(`${kind}_crop_y`, String(Math.round(crop.y)));
	form.append(`${kind}_crop_w`, String(Math.round(crop.w)));
	form.append(`${kind}_crop_h`, String(Math.round(crop.h)));
	const res = await api.patch("/api/users/@me", form);
	return res.data;
}

export async function me(): Promise<UserMeResult> {
	const response = await api.get("/api/users/@me");
	return response.data;
}

/** Chooses the user's status, which everyone sees while they're connected. */
export async function setMyStatus(status: ChosenStatus): Promise<UserMeResult> {
	const response = await api.put("/api/users/@me/status", { status });
	return response.data;
}

// ── Deleting the account (api#323) ───────────────────────────────────────────

/** A group's leave statement in the account's deletion: its conversation, and the statement leaving it alone takes,
 *  in standard base64, as this device's core signs it. */
export interface LeaveStatement {
	conversation_id: string;
	statement: string;
}

/** A Space or a Team the account owns, as a deletion's 409 lists it: to hand on or delete first. */
export interface OwnedPlace {
	id: string;
	name: string;
}

/**
 * What a deletion's refusal asks of the person, read from its answer: the Spaces and Teams to hand on or delete first
 * (a 409), the groups still without this device's leave statement (a 409), or the group whose leave refused its
 * statement, or holds no leaf of this device (a 400 or a 403).
 */
export type DeletionRefusal =
	| { kind: "owned"; spaces: OwnedPlace[]; teams: OwnedPlace[] }
	| { kind: "statements"; conversations: string[] }
	| { kind: "group"; conversationId: string };

/** The API answers a deletion once it's saved, its transaction 2 minutes at most (accountDeletionTime): past 20 s too. */
const DELETION_ANSWER_MS = 150_000;

/** Deletes the account at once and for good (DELETE /api/users/@me): its password confirms it, with this device's leave
 *  statement of each group the API asks for one (deletionRefusal). The session ends with it. */
export async function deleteAccount(password: string, statements: LeaveStatement[] = []): Promise<void> {
	await api.delete("/api/users/@me", { data: { password, statements }, answerMs: DELETION_ANSWER_MS });
}

const placesOf = (listed: unknown): OwnedPlace[] =>
	(Array.isArray(listed) ? listed : []).flatMap((place: unknown) => {
		if (typeof place !== "object" || place === null) return [];
		const { id, name }: Record<string, unknown> = { ...place };
		return typeof id === "string" && typeof name === "string" ? [{ id, name }] : [];
	});

/** A deletion's refusal that asks something of the person, by its answer's body; null for any other, which its text
 *  says. Go writes an empty list as null, and a 409 that names nothing asks nothing. */
export function deletionRefusal(error: unknown): DeletionRefusal | null {
	const answer = error instanceof FetchError ? error.response : undefined;
	if (!answer || typeof answer.data !== "object" || answer.data === null) return null;
	const body: Record<string, unknown> = { ...answer.data };
	if (answer.status === 409 && ("spaces" in body || "teams" in body)) {
		const spaces = placesOf(body.spaces);
		const teams = placesOf(body.teams);
		return spaces.length || teams.length ? { kind: "owned", spaces, teams } : null;
	}
	if (answer.status === 409 && Array.isArray(body.conversations)) {
		const conversations = body.conversations.filter((id: unknown): id is string => typeof id === "string");
		return conversations.length ? { kind: "statements", conversations } : null;
	}
	if ((answer.status === 400 || answer.status === 403) && typeof body.conversation_id === "string") {
		return { kind: "group", conversationId: body.conversation_id };
	}
	return null;
}

// ── Internal (Staff only) ───────────────────────────────────────────────────

export async function updateUserFlagsBadges(userId: string, data: { flags?: number; badges?: number }): Promise<any> {
	const res = await api.patch(`/api/internal/users/${userId}/flags-badges`, data);
	return res.data;
}
