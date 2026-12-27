import api, { FetchError, requestLimits } from "$lib/api/api";
import { getHostURL } from "$lib/common/common";
import type { Openable } from "$lib/e2e/decrypted-files.svelte";

/** How much of a text file its preview shows: a megabyte is enough for a log or a source file, and small enough that
 * a huge one doesn't hold up the dialog. */
export const TEXT_PREVIEW_LIMIT = 1_000_000;

/** A file whose text is shown: one the API serves, by its attachment and its signed address, or a conversation's, by what
 * its message says of it, which this device decrypts. */
export type TextFile = { name: string; contentType: string } & (
	| { id: string; src: string }
	| { sealed: Openable; messageId: string }
);

export interface TextPreview {
	text: string;
	/** Whether the file is longer than the preview: its first TEXT_PREVIEW_LIMIT bytes are all that's shown. */
	truncated: boolean;
	/** Whether the file's encoding is a guess: it isn't Unicode, and doesn't say what it is. */
	guessed: boolean;
}

/** Why a file isn't shown: its link is no longer signed for the reader, the file is gone, it isn't text, or it couldn't
 * be read. */
export type TextPreviewFailure = "expired" | "gone" | "binary" | "failed";

export class TextPreviewError extends Error {
	constructor(
		readonly reason: TextPreviewFailure,
		message: string = reason,
	) {
		super(message);
		this.name = "TextPreviewError";
	}
}

/** Reads a file's text for its preview, from its address or from its bytes (a conversation's file, which this device
 * decrypted): its first `limit` bytes, and no more of it than that. Throws a TextPreviewError when it can't be shown. */
export async function readTextPreview(
	file: string | Blob,
	limit = TEXT_PREVIEW_LIMIT,
	signal?: AbortSignal,
): Promise<TextPreview> {
	const { bytes, truncated } =
		typeof file === "string"
			? await whileItComes(signal, async (stop, came) => firstBytes(await fetchFile(file, stop, came), limit, came))
			: { bytes: new Uint8Array(await file.slice(0, limit).arrayBuffer()), truncated: file.size > limit };
	return { ...decodeText(bytes, truncated), truncated };
}

// A read given up once nothing of it came for as long as any request of the app waits (requestLimits), or once `signal`
// stops it: it's handed the signal that does either, and what it says each time something came.
async function whileItComes<T>(
	signal: AbortSignal | undefined,
	read: (stop: AbortSignal, came: () => void) => Promise<T>,
): Promise<T> {
	const own = new AbortController();
	const stop = () => own.abort(signal?.reason);
	let silent = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const came = () => {
		clearTimeout(timer);
		timer = setTimeout(() => {
			silent = true;
			own.abort();
		}, requestLimits.answerMs);
	};
	came();
	if (signal?.aborted) stop();
	else signal?.addEventListener("abort", stop);
	try {
		return await read(own.signal, came);
	} catch (err) {
		throw silent ? new TextPreviewError("failed", "nothing more of the file came") : err;
	} finally {
		clearTimeout(timer);
		signal?.removeEventListener("abort", stop);
	}
}

const refused = (status: number) =>
	new TextPreviewError(
		status === 403 ? "expired" : status === 404 || status === 410 ? "gone" : "failed",
		`HTTP ${status}`,
	);

async function fetchFile(url: string, signal: AbortSignal, came: () => void): Promise<Response> {
	// Ask the API to stream the file itself (?stream=1, as the audio players do) instead of following its redirect to
	// the storage host, whose answer a fetch may not read without CORS.
	const streamed = url.includes("?") ? `${url}&stream=1` : `${url}?stream=1`;
	const asked: RequestInit = { cache: "no-store", credentials: "include", signal };
	try {
		const res = await fetch(streamed, asked);
		came();
		if (!res.ok) throw refused(res.status);
		return res;
	} catch (err) {
		// A file the stream doesn't take is read as its own route gives it; one whose link or file is gone is the same there.
		if (signal.aborted || (err instanceof TextPreviewError && err.reason !== "failed")) throw err;
		const res = await fetch(url, asked);
		if (!res.ok) throw err;
		return res;
	}
}

// The first bytes of an answer, whose rest is never asked for.
async function firstBytes(
	res: Response,
	limit: number,
	came: () => void,
): Promise<{ bytes: Uint8Array<ArrayBuffer>; truncated: boolean }> {
	const reader = res.body?.getReader();
	if (!reader) return { bytes: new Uint8Array(0), truncated: false };
	const pieces: Uint8Array<ArrayBuffer>[] = [];
	let size = 0;
	while (size <= limit) {
		const { done, value } = await reader.read();
		came();
		if (done) break;
		pieces.push(value);
		size += value.length;
	}
	// What's left of it isn't read; that it wasn't stopped cleanly changes nothing of what came.
	if (size > limit) reader.cancel().catch(() => {});
	const bytes = new Uint8Array(await new Blob(pieces).arrayBuffer());
	return { bytes: bytes.subarray(0, limit), truncated: size > limit };
}

const startsWith = (bytes: Uint8Array, ...start: number[]) => start.every((byte, i) => bytes[i] === byte);

// UTF-16 without its mark, as Windows tools write it: text whose letters are mostly Latin has a 0 in every other byte.
function utf16Of(bytes: Uint8Array): "utf-16le" | "utf-16be" | null {
	const head = bytes.subarray(0, 4096 & ~1);
	let even = 0;
	let odd = 0;
	for (const [i, byte] of head.entries()) if (byte === 0) i % 2 === 0 ? even++ : odd++;
	const half = head.length / 2;
	if (half < 1) return null;
	if (odd > half * 0.7 && even < half * 0.05) return "utf-16le";
	return even > half * 0.7 && odd < half * 0.05 ? "utf-16be" : null;
}

// The control characters no text has, which bytes that aren't text are full of: all but the tab, the line breaks, the
// page break, the backspace and the escape of a terminal's log.
const CONTROLS = /[\x00-\x07\x0e-\x1a\x1c-\x1f\x7f]/g;

/**
 * A file's bytes as text: by its byte order mark, as UTF-8 when it reads as it, as UTF-16 when it looks like it, or else
 * as Windows-1252, which gives every byte a character: a guess, which it says. Throws when they aren't text. `cut` says
 * the bytes end where the preview does, maybe in the middle of a character.
 */
export function decodeText(bytes: Uint8Array<ArrayBuffer>, cut = false): Pick<TextPreview, "text" | "guessed"> {
	const decode = (encoding: string, fatal = false) =>
		new TextDecoder(encoding, { fatal }).decode(bytes, { stream: cut });
	const marked = startsWith(bytes, 0xff, 0xfe) ? "utf-16le" : startsWith(bytes, 0xfe, 0xff) ? "utf-16be" : null;
	const wide = marked ?? (bytes.includes(0) ? utf16Of(bytes) : null);
	let text: string;
	let guessed = false;
	if (wide) text = decode(wide);
	else {
		try {
			text = decode("utf-8", true);
		} catch {
			text = decode("windows-1252");
			guessed = true;
		}
	}
	const controls = text.match(CONTROLS)?.length ?? 0;
	if (text.includes("\0") || controls > text.length / 50) throw new TextPreviewError("binary");
	return { text, guessed };
}

/** The address of a file whose link expired, signed again for the reader. Throws a TextPreviewError: one the API won't
 * sign any more is gone, or no longer theirs. */
export async function signedAgain(attachmentId: string, signal?: AbortSignal): Promise<string> {
	try {
		const res = await api.post<{ url: string }>(`/attachments/${attachmentId}/resign`, undefined, { signal });
		return `${getHostURL()}${res.data.url}`;
	} catch (err) {
		throw err instanceof FetchError && err.response ? refused(err.response.status) : err;
	}
}
