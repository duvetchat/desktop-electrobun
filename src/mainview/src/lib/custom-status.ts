// A user's custom status (api#441): a line of text and an emoji, which shows beside their name, the emoji first. The
// API keeps each, null when there's none; the emoji is a Unicode emoji, fully-qualified, or a custom emoji's ID.
import { writable } from "svelte/store";
import { isUuid } from "$lib/common/common";
import type { CustomEmojiMap } from "$lib/markdown";
import { customEmojiId } from "$lib/recent-emoji";

/** How many characters a custom status's text holds, once trimmed, each code point one, as the API counts them. */
export const STATUS_TEXT_MAX_LENGTH = 128;

/** A custom status, as a user object carries it. An API or a gateway from before custom statuses leaves both out. */
export interface CustomStatus {
	status_text?: string | null;
	status_emoji?: string | null;
}

/** A user's custom status as the app keeps it on what it shows of them: each field, null without one. */
export function customStatusOf(user: CustomStatus | null | undefined): {
	status_text: string | null;
	status_emoji: string | null;
} {
	return { status_text: user?.status_text || null, status_emoji: user?.status_emoji || null };
}

/** Whether a user has a custom status to show: a text, an emoji, or both. */
export function hasCustomStatus(user: CustomStatus | null | undefined): boolean {
	return !!(user?.status_text || user?.status_emoji);
}

/**
 * The custom status fields of a USER_UPDATE or a saved profile, to merge into a user the app keeps: only those it
 * carries, as an API from before custom statuses sends neither, and the status shown stays.
 */
export function customStatusPatch(update: CustomStatus): CustomStatus {
	const patch: CustomStatus = {};
	if (update.status_text !== undefined) patch.status_text = update.status_text;
	if (update.status_emoji !== undefined) patch.status_emoji = update.status_emoji;
	return patch;
}

/**
 * How a status's emoji draws: a Unicode one as its Twemoji, a custom one the user's Spaces have from their image, any
 * other custom one from the API's /emojis/{id} by its ID. None without an emoji.
 */
export type StatusEmoji =
	| { kind: "unicode"; emoji: string }
	| { kind: "known"; name: string; attachmentId: string }
	| { kind: "elsewhere"; id: string };

export function statusEmojiOf(emoji: string | null | undefined, known: CustomEmojiMap): StatusEmoji | null {
	if (!emoji) return null;
	// No Unicode emoji reads as a UUID, so an ID is a custom emoji's.
	if (!isUuid(emoji)) return { kind: "unicode", emoji };
	const custom = Object.hasOwn(known, emoji) ? known[emoji] : undefined;
	if (custom) return { kind: "known", name: custom.name, attachmentId: custom.attachment_id };
	return { kind: "elsewhere", id: emoji };
}

/** What a status reads for a screen reader: its emoji, as a character or by its name, then its text. A custom emoji of
 * a Space the user isn't in has no name to read. */
export function customStatusLabel(status: CustomStatus, known: CustomEmojiMap): string {
	const emoji = statusEmojiOf(status.status_emoji, known);
	const said = emoji?.kind === "unicode" ? emoji.emoji : emoji?.kind === "known" ? `:${emoji.name}:` : "";
	return [said, status.status_text ?? ""].filter(Boolean).join(" ");
}

/** The emoji the picker gave, as the API takes it for a status: a custom one by its ID (the picker gives `<:id:>`),
 * a Unicode one as it is. */
export function pickedStatusEmoji(picked: string): string {
	return customEmojiId(picked) ?? picked;
}

/** Asks the app's custom status dialog (CustomStatusDialog) to open, as the status menu's item does. */
export const customStatusRequest = writable(false);
