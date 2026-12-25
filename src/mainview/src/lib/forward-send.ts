// What a forward sends to each chat (forward.ts, #375). To a room, the API makes the copy (api/messages.ts'
// forwardMessage). A conversation is end-to-end encrypted, so the API can copy nothing into it: this device sends a
// message of its own there, with the text, the sticker and the files, encrypted as any other of the user's
// (engine.svelte.ts' sendEncrypted). A room's files are downloaded for it, and a conversation's are the ones this device
// decrypted; each conversation's copy is sealed anew.
import { getApiError } from "$lib/api/api";
import { e2eApi } from "$lib/api/e2e";
import { forwardMessage, messageTooLarge, sendMessage } from "$lib/api/messages";
import { voiceNoteFacts } from "$lib/audio/waveform";
import { stickerOf } from "$lib/default-stickers";
import { decryptedFiles } from "$lib/e2e/decrypted-files.svelte";
import { discardEncrypted, sendEncrypted } from "$lib/e2e/engine.svelte";
import type { Outgoing } from "$lib/e2e/engine/engine";
import type { OutgoingFile } from "$lib/e2e/engine/files";
import { askBeforeSending, unsentWords } from "$lib/e2e/sending";
import { outgoingFiles } from "$lib/e2e/thumbnails";
import { forwardedFiles, type Delivery, type ForwardRequest, type ForwardSender } from "$lib/forward";
import { t } from "$lib/i18n";
import { MessageType, type Attachment, type Message } from "$lib/types";

/** What stopped a forward before anything was sent, said in the app's words. */
class NotForwarded extends Error {}

/** What goes to a conversation: a message's text, its sticker and its files. */
type Copy = Pick<Outgoing, "text" | "sticker_attachment_id" | "files">;

/** One of the message's files, whole: a room's, downloaded through the API, or a conversation's, decrypted here. */
async function fileOf(message: Message, attachment: Attachment): Promise<File> {
	const { filename: name, sealed } = attachment;
	const missing = (cause?: unknown) => new NotForwarded(t("chat_forward_file_failed", { name }), { cause });
	if (sealed) {
		const file = await decryptedFiles.open(sealed, message.id);
		if (file.status !== "ready") throw missing(file);
		return new File([file.blob], name, { type: file.type });
	}
	const url = attachment.url ?? `/attachments/${attachment.id}`;
	const bytes = await e2eApi()
		.sealedFile(url, attachment.size_bytes)
		.catch((error: unknown) => {
			throw missing(error);
		});
	if (bytes.length !== attachment.size_bytes) throw missing();
	return new File([bytes], name, { type: attachment.content_type });
}

/**
 * What of a message goes to conversations, its files read once for all of them. An encrypted message's sticker is one
 * sent alone (e2e/conventions.ts' drawnAs): beside a text or files it goes in the clear and nobody is shown it, so it
 * stays out.
 */
async function copyOf(message: Message): Promise<Copy> {
	const files: File[] = [];
	for (const attachment of forwardedFiles(message)) files.push(await fileOf(message, attachment));
	const tooLarge = messageTooLarge("", files, true);
	if (tooLarge) throw new NotForwarded(tooLarge);
	const text = message.content?.trim() ? message.content : undefined;
	const sticker = text || files.length ? undefined : stickerOf(message);
	return {
		...(text ? { text } : {}),
		...(sticker ? { sticker_attachment_id: sticker } : {}),
		...(files.length ? { files: await sealable(message, files) } : {}),
	};
}

/** The files with what this page can tell of each. A voice note stays one: its one file goes with its waveform. */
async function sealable(message: Message, files: File[]): Promise<OutgoingFile[]> {
	const [note] = files;
	if (message.type !== MessageType.Voice || !note) return outgoingFiles(files);
	const facts = await voiceNoteFacts(note).catch(() => null);
	return [{ file: note, name: note.name, ...facts }];
}

/** The work's answer, or the user's Cancel once it comes, whichever is first. */
function orCancel<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const cancelled = () => reject(signal.reason);
		if (signal.aborted) cancelled();
		signal.addEventListener("abort", cancelled, { once: true });
		work.then(resolve, reject).finally(() => signal.removeEventListener("abort", cancelled));
	});
}

/** What forwards a message, with the user's note after it, to rooms and to conversations. */
export function forwardSender({ message, channelId }: ForwardRequest, note: string): ForwardSender {
	const text = note.trim();
	let copy: Promise<Copy> | null = null;
	// Its files are read once for every conversation, and again by the retry of a read that failed.
	const copied = () =>
		(copy ??= copyOf(message).catch((error: unknown) => {
			copy = null;
			throw error;
		}));
	// The question about a verified contact's changed key, one conversation at a time: the app has one dialog for it.
	let asking: Promise<unknown> = Promise.resolve();

	async function encrypted({ target }: Delivery, nonce: string, made: Copy & Partial<Outgoing>, signal: AbortSignal) {
		if (target.kind !== "conversation") return;
		const asked = asking.then(() => (signal.aborted ? false : askBeforeSending(target.conversation)));
		asking = asked.catch(() => {});
		if (!(await asked)) throw new NotForwarded(t("chat_forward_not_sent"));
		try {
			await sendEncrypted({ conversation_id: target.id, nonce, ...made }, { signal });
		} catch (error) {
			// A Cancel that came once the API had it all: it went.
			if (signal.aborted && (await discardEncrypted(target.id, nonce))) return;
			throw error;
		}
	}

	return {
		async forward(delivery, signal) {
			const { target, nonce } = delivery;
			if (target.kind === "room") {
				await forwardMessage(target.id, { room_id: channelId, message_id: message.id }, nonce);
				return;
			}
			const made = await orCancel(copied(), signal);
			await encrypted(delivery, nonce, { ...made, mentions_nobody: true }, signal);
		},
		note: text
			? async (delivery, signal) => {
					const { target, noteNonce } = delivery;
					if (target.kind === "room") await sendMessage(target.id, text, noteNonce);
					else await encrypted(delivery, noteNonce, { text }, signal);
				}
			: null,
		words(error, { target, forwarded }, signal) {
			let why: string;
			if (signal.aborted) why = t("chat_forward_not_sent");
			else if (error instanceof NotForwarded) why = error.message;
			else if (target.kind === "conversation") why = unsentWords(error, target.conversation);
			else why = getApiError(error, t("chat_send_failed"));
			return forwarded ? t("chat_forward_note_failed", { why }) : why;
		},
	};
}

/**
 * Lets go of what didn't reach a conversation, which this device would send with the next message there otherwise. How
 * many went after all, their answers lost.
 */
export async function letGoOfForwards(deliveries: Delivery[]): Promise<number> {
	let went = 0;
	for (const { target, status, nonce, noteNonce, forwarded } of deliveries) {
		if (status === "sent" || target.kind !== "conversation") continue;
		try {
			if (await discardEncrypted(target.id, forwarded ? noteNonce : nonce)) went++;
		} catch (error) {
			console.error("[e2e] A forward that didn't go wasn't dropped from this device:", error);
		}
	}
	return went;
}
