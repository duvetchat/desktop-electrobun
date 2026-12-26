// What a forward sends to each chat (forward.ts, #375). To a room, the API makes the copy (api/messages.ts'
// forwardMessage). A conversation is end-to-end encrypted, so the API can copy nothing into it: this device sends a
// message of its own there, with the text, the sticker and the files, encrypted as any other of the user's
// (engine.svelte.ts' sendEncrypted), which goes only as the dialog asks for it. A room's files are downloaded for it, and
// a conversation's are the ones this device decrypted; each conversation's copy is sealed anew.
import { get } from "svelte/store";
import { FetchError, getApiError, PausedError } from "$lib/api/api";
import { getDirectMessageById } from "$lib/api/conversations";
import { e2eApi } from "$lib/api/e2e";
import { forwardMessage, getMessageById, messageTooLarge, sendMessage } from "$lib/api/messages";
import { voiceNoteFacts } from "$lib/audio/waveform";
import { stickerOf } from "$lib/default-stickers";
import { deviceRows } from "$lib/e2e/conversation-content.svelte";
import { decryptedFiles } from "$lib/e2e/decrypted-files.svelte";
import { discardEncrypted, sendEncrypted } from "$lib/e2e/engine.svelte";
import type { Outgoing } from "$lib/e2e/engine/engine";
import type { OutgoingFile } from "$lib/e2e/engine/files";
import { askBeforeSending, unsentWords } from "$lib/e2e/sending";
import { outgoingFiles } from "$lib/e2e/thumbnails";
import {
	copiesToConversations,
	forwardedFiles,
	NotForwarded,
	type Delivery,
	type ForwardRequest,
	type ForwardSender,
} from "$lib/forward";
import { t } from "$lib/i18n";
import { holding } from "$lib/search";
import { gatewaySpaces } from "$lib/stores.svelte";
import {
	directMessageToMessage,
	gatewayMessageToMessage,
	MessageType,
	type Attachment,
	type Message,
} from "$lib/types";

/**
 * The message as it is now, not as the dialog opened on it: the API's, and in a conversation what this device holds of
 * it, as its chat draws it. One edited meanwhile goes as edited, and one deleted doesn't go.
 */
async function asItIsNow({ message, spaceId, channelId }: ForwardRequest, signal: AbortSignal): Promise<Message> {
	const read = async () => {
		if (spaceId) {
			return gatewayMessageToMessage(await getMessageById(channelId, message.id, signal), get(gatewaySpaces));
		}
		const sent = await getDirectMessageById(channelId, message.id, signal);
		return directMessageToMessage(sent, [], holding(await deviceRows(channelId, [message.id])));
	};
	const gone = (cause?: unknown) => new NotForwarded(t("error_message_not_found"), { cause });
	const now = await read().catch((error: unknown) => {
		throw error instanceof FetchError && error.response?.status === 404 ? gone(error) : error;
	});
	if (!now || now.waiting) throw gone("this device doesn't hold the message");
	if (!copiesToConversations(now)) throw new NotForwarded(t("chat_forward_not_to_chats"));
	return now;
}

/** One of the message's files, whole: a room's, downloaded through the API, or a conversation's, decrypted here. */
async function fileOf(message: Message, attachment: Attachment): Promise<File> {
	const { filename: name, sealed } = attachment;
	const missing = (cause: unknown) => new NotForwarded(t("chat_forward_file_failed", { name }), { cause });
	if (sealed) {
		const file = await decryptedFiles.open(sealed, message.id);
		if (file.status !== "ready") throw missing(`its bytes here: ${"reason" in file ? file.reason : file.status}`);
		return new File([file.blob], name, { type: file.type });
	}
	const url = attachment.url ?? `/attachments/${attachment.id}`;
	const bytes = await e2eApi()
		.sealedFile(url, attachment.size_bytes)
		.catch((error: unknown) => {
			throw missing(error);
		});
	if (bytes.length !== attachment.size_bytes) throw missing("its bytes are of another length than its message says");
	return new File([bytes], name, { type: attachment.content_type });
}

/** The message's files with what this page can tell of each, whole. A voice note stays one: its one file goes with its
 * waveform. */
async function filesOf(message: Message): Promise<OutgoingFile[]> {
	const files: File[] = [];
	for (const attachment of forwardedFiles(message)) files.push(await fileOf(message, attachment));
	const tooLarge = messageTooLarge("", files, true);
	if (tooLarge) throw new NotForwarded(tooLarge);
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
export function forwardSender(request: ForwardRequest, note: string): ForwardSender {
	const { message, channelId } = request;
	const text = note.trim();
	// The files are read once for every conversation, and again by the retry of a read that failed.
	let files: { of: string; read: Promise<OutgoingFile[]> } | null = null;
	const filesOnce = (now: Message): Promise<OutgoingFile[]> => {
		const of = forwardedFiles(now)
			.map(({ id }) => id)
			.join();
		if (files?.of === of) return files.read;
		const reading = { of, read: filesOf(now) };
		files = reading;
		reading.read.catch(() => {
			if (files === reading) files = null;
		});
		return reading.read;
	};
	// The question about a verified contact's changed key, one conversation at a time: the app has one dialog for it.
	let asking: Promise<unknown> = Promise.resolve();
	/** What this device was asked to send to a conversation, until it went: each message's text, by its nonce. */
	const asked = new Map<string, string>();

	/** Sends a message of this device's to a conversation. A Cancel is answered at once, whatever the engine is at: what
	 * it was asked for is then let go of by its nonce (letGo). */
	async function encrypted({ target }: Delivery, nonce: string, made: Partial<Outgoing>, signal: AbortSignal) {
		if (target.kind !== "conversation") return;
		const allowed = asking.then(() => (signal.aborted ? false : askBeforeSending(target.conversation)));
		asking = allowed.catch(() => {});
		if (!(await orCancel(allowed, signal))) throw new NotForwarded(t("chat_forward_not_sent"));
		asked.set(nonce, made.text ?? "");
		await orCancel(sendEncrypted({ conversation_id: target.id, nonce, ...made, only_asked: true }, { signal }), signal);
		asked.delete(nonce);
	}

	return {
		async forward(delivery, signal) {
			const { target, nonce } = delivery;
			if (target.kind === "room") {
				await forwardMessage(target.id, { room_id: channelId, message_id: message.id }, nonce);
				return;
			}
			const now = await orCancel(asItIsNow(request, signal), signal);
			const content = now.content?.trim() ? now.content : undefined;
			const sealable = await orCancel(filesOnce(now), signal);
			// An encrypted message's sticker is one sent alone (e2e/conventions.ts' drawnAs): beside a text or files it goes
			// in the clear and nobody is shown it, so it stays out.
			const sticker = content || sealable.length ? undefined : stickerOf(now);
			// The engine keeps a failed one's bytes, which its retry sends again: one edited since is let go of first, and
			// made anew, unless it had gone as it was.
			const before = asked.get(nonce);
			if (before !== undefined && before !== (content ?? "")) {
				if (await orCancel(discardEncrypted(target.id, nonce), signal)) return void asked.delete(nonce);
			}
			const made: Partial<Outgoing> = {
				...(content ? { text: content } : {}),
				...(sticker ? { sticker_attachment_id: sticker } : {}),
				...(sealable.length ? { files: sealable } : {}),
				mentions_nobody: true,
			};
			await encrypted(delivery, nonce, made, signal);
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
			// A conversation's own waits and goes once the pause ends; this one goes as it's asked for alone.
			else if (error instanceof PausedError) why = t("chat_forward_paused");
			else if (target.kind === "conversation") why = unsentWords(error, target.conversation);
			else why = getApiError(error, t("chat_send_failed"));
			return forwarded ? t("chat_forward_note_failed", { why }) : why;
		},
		async letGo({ target, nonce, noteNonce }) {
			let went = false;
			for (const its of [nonce, noteNonce]) {
				if (!asked.delete(its)) continue;
				try {
					if (await discardEncrypted(target.id, its)) went = true;
				} catch (error) {
					console.error("[e2e] A forward that didn't go stays on this device until the app's next start:", error);
				}
			}
			return went;
		},
	};
}
