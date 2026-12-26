// What this device sends to a conversation (PLAN-E2E-CLIENTES.md, «Enviar», and «Qué se manda», its message rows): the
// person's messages, their edits and their deletions. The core encrypts a message and keeps it as pending, its bytes
// with it, until `sent` binds it to the API's ID: the same nonce gives the same bytes again, so one whose answer was lost
// goes again as it was, and the API answers it with the message it posted. What waits in a conversation goes first, in
// the order it was made, its queue applied before; once one's bytes are of a group that moved, or no member can open
// them any more, the queue is read (a copy the API took binds its message), and it and each one after it are encrypted
// again, in their order, under new nonces, each still known by the nonce the person sent it with. What goes is made
// after the look at its group, for the group that look left (R-C1). An edit and a deletion the core makes anew each
// time: a message's go one after the other, each kept until its answer comes (in memory with its bytes, made again once
// its group moved, and in the record without them, made again at the next start), and the entry the answer gives goes
// to the core. Only the core keeps text: the record keeps what goes with each message in the clear.
// A message's files (files.ts) are sealed as it's first made, and their sealed bytes stay in this page's memory alone
// until it's sent: a retry or a remake sends the same bytes, which the API takes again by their IDs, and one whose
// bytes went with the app waits for the person's Dismiss. Only the core's calls take the engine's turn: a message's
// request waits outside it, in its conversation's lane, so a large upload holds up nothing but what comes after it
// there (task 18's review, I2).
import { stickerFields } from "$lib/default-stickers";
import { FetchError, PausedError, UpdateRequiredError, type UploadOptions } from "$lib/api/api";
import type { DirectMessage } from "$lib/api/conversations";
import type { AllowedMentions, MessageReference, MlsEntry } from "$lib/types";
import { CoreError } from "../errors";
import { pendingRows, shownMessages, type ShownMessage } from "./content";
import type { EngineParts } from "./engine";
import { FilesGone, SealedFiles, type OutgoingFile } from "./files";
import { withIdentities } from "./identity";
import { AGAIN } from "./inbox";
import { drawnIn, type Drawn } from "./members";
import { PENDING_CHANGES, PENDING_SENDS } from "./store";
import type { Conversations } from "./sync";

/**
 * A message as the person sends it: its nonce (a UUIDv4, «Convenciones entre clientes»), its text (none for a sticker,
 * which goes in the clear with an empty envelope), and what goes with it in the clear.
 */
export interface Outgoing {
	conversation_id: string;
	nonce: string;
	text?: string;
	message_reference?: MessageReference;
	allowed_mentions?: AllowedMentions;
	/** Its sticker: a Space's sticker's attachment ID, or a default sticker's ID (lib/default-stickers.ts's stickerFields
	 * sends it as one or the other). */
	sticker_attachment_id?: string;
	/** Whether it mentions nobody, whoever its text names: a copy of another message (a forward, #375), as the API's own
	 * forwards mention nobody. */
	mentions_nobody?: true;
	/** Whether it goes only as it's asked for (a forward, #375, whose dialog says how it went): by its own send, a retry's
	 * too, never with what else waits there, and not once the app closed. The conversation doesn't list it as waiting. */
	only_asked?: true;
	/** Its files, sealed as it's first made: neither they nor their bytes go in the record. */
	files?: OutgoingFile[];
	/**
	 * The people the tab it was written in draws there, when that's another than the one running the engine (N-I2): its
	 * delivery is held to them too (null: that tab draws no such conversation). Kept with what waits (R-M1).
	 */
	drawn?: Drawn | null;
}

/** What goes with a message in the clear, kept by its nonce until it's sent. */
type Clear = Omit<Outgoing, "nonce" | "text" | "files" | "drawn">;

/**
 * Who wrote what waits (R-M1), which every delivery of it is held to beside the page that delivers it: another tab, by
 * what it drew there at its last send of it (`drawn`), or the page that runs the engine (`here`), whose drawing is the
 * delivering page's own.
 */
type Writer = { drawn: Drawn | null } | { here: true };

/** A writer as a record keeps it, checked as it's read: null for one kept before writers were, or anything else. */
function writerIn(drawn: unknown, here: unknown): Writer | null {
	if (here === true) return { here: true };
	const people = drawn === undefined ? undefined : drawnIn(drawn);
	return people === undefined ? null : { drawn: people };
}

/**
 * What the record keeps by a message's nonce: what goes with it in the clear; once its bytes were made again under this
 * nonce, the nonce the person sent it with (`first`), which the views and the engine know it by; its place among what
 * waits (`place`), given as it's first kept and carried by its remakes, which it goes in; and who wrote it (Writer),
 * without which it waits for the tab it was written in to send it again.
 */
type Kept = Clear & { first?: string; place?: number; drawn?: Drawn | null; here?: true };

/** A message of the person's still being sent: the core's row, by the nonce they sent it with, with what goes with it in
 * the clear; `files_gone` when its files' sealed bytes went with the app, so it can only be dismissed. */
export type Pending = ShownMessage & Partial<Clear> & { files_gone?: true };

type ChangeKind = "edit" | "delete";

/** Bytes the core made, of the group's generation and epoch it made them at. */
interface Made {
	ciphertext: string;
	generation: number;
	epoch: number;
}

/**
 * An edit or a deletion of the person's: its bytes, sent again as they are until an answer comes, while the group is
 * the one they were made for; made again once it moved, and made only after a look that passed (null till then).
 */
interface Change {
	conversation: string;
	message: string;
	kind: ChangeKind;
	/** An edit's text, made into bytes again when the API says no member could open them any more. */
	text: string | null;
	made: Made | null;
	remade: boolean;
	/** The people the tab it was made in draws there, as a message's (Outgoing's `drawn`), kept with it (R-M1). */
	drawn?: Drawn | null;
}

/** A message's changes not answered yet, one after the other: the first goes, and its retry's wait. */
interface Changes {
	list: Change[];
	tries: number;
	/** Waiting as the pause said (its Retry-After), which a READY doesn't cut short. */
	paused: boolean;
	cancel: (() => void) | null;
}

/** What the record keeps of a message whose changes aren't all answered: never their text. A deletion among them is
 * what's made again at the next start, else an edit from the row's text, which is its last edit's; held to who made its
 * last change (Writer), without which it waits for a change of that tab's. */
interface KeptChange {
	conversation_id: string;
	message_id: string;
	kind: ChangeKind;
	drawn?: Drawn | null;
	here?: true;
}

/** What a conversation's messages tell the engine: which changed on this device, the person's that the API took (by
 * the nonce they sent it with), and a change the API refused for good; and what it asks of it: the members whose
 * changed key holds what goes to the conversation until the person's yes (contacts.ts). */
export interface SendsHooks {
	changed: (conversationId: string, ids?: string[]) => void;
	sent: (conversationId: string, nonce: string, message: DirectMessage) => void;
	refused: (conversationId: string, messageId: string, kind: ChangeKind) => void;
	held: (conversationId: string) => Promise<string[]>;
}

/** The most users a message names: the API takes 20. */
const MENTIONS_MOST = 20;
/** A change without an answer goes again after 2 s, then twice as long each time, up to a minute apart. */
const RETRY_MS = 2_000;
const RETRY_MOST_MS = 60_000;
/** The rows a conversation can have waiting, the core's own: its page reads 100 (pendingRows), and a remake makes a
 * message's new row before it drops its old one, so a new message is refused at 99, which keeps that extra row in the
 * page (#510). */
const WAITING_MOST = 99;

// As the API reads a room's mentions (parseMentionIDs): code blocks, then inline code, taken out first.
const CODE_BLOCK = /```[\s\S]*?```/g;
const INLINE_CODE = /`[^`]+`/g;
const MENTION = /<@([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})>/g;

/** Whom a message's text names (PLAN-E2E-CLIENTES.md, «Enviar»): each `<@id>` outside code, once, 20 at most. */
export function mentionsIn(text: string): string[] {
	const outside = text.replace(CODE_BLOCK, "").replace(INLINE_CODE, "");
	return [...new Set([...outside.matchAll(MENTION)].map((match) => match[1]!))].slice(0, MENTIONS_MOST);
}

const statusOf = (error: unknown) => (error instanceof FetchError ? error.response?.status : undefined);
/**
 * No word on the message itself: a lost connection, a session's renewal, a rate limit, the server, the pause; and of the
 * core's errors, those a later try may get past, as the inbox reads them (a cut call, the database, another instance).
 * Any other of the core's is a word on the message, as a `sent` it refused (#550).
 */
const unanswered = (error: unknown) => {
	if (error instanceof CoreError) return AGAIN.has(error.code);
	const status = statusOf(error);
	return status === undefined || status === 401 || status === 408 || status === 429 || status >= 500;
};
/** The core's word that no member could open the message's bytes any more. */
const staleBytes = (error: unknown) =>
	error instanceof CoreError && error.code === "rule_violation" && error.rule === "stale_message";
/** A message held for the person's yes, a verified contact's key changed (#deliver), or for its tab: it waits, as an
 * unanswered one does. */
const held = (error: unknown) =>
	error instanceof CoreError && ["key_changed", "other_members", "other_tab"].includes(error.code);
/** The API's (a 409): the bytes are of another generation of the group, or too many epochs behind it. */
const staleAnswer = (error: unknown) =>
	error instanceof FetchError && error.response?.status === 409 && error.response.data?.error === "stale message";
/** What waits for the person's yes: a verified contact's key changed (decision 25). */
const keysChanged = (users: string[]) =>
	new CoreError("key_changed", "a verified contact's key changed: the person says whether to send", { users });
/** What waits while the conversation's group holds someone the conversation doesn't show (#574). */
const othersHeld = () =>
	new CoreError("other_members", "this conversation's group holds people the conversation doesn't show");
/** What a record kept before its writer was (R-M1): it waits for the tab it was written in to send it again. */
const otherTab = () => new CoreError("other_tab", "this message waits for the tab it was written in to send it again");
/**
 * Bytes the core gave back for a nonce it has, of a group that moved since they were made (it gives them while the
 * group is within 5 epochs of them): never sent, the flush makes them again, as stale ones (R-C1).
 */
const madeBefore = () =>
	new CoreError("rule_violation", "the message's bytes are of a group that moved since", { rule: "stale_message" });

export class Sends {
	readonly #parts: EngineParts;
	readonly #groups: Conversations;
	/** Runs work in the engine's turn. */
	readonly #soon: (work: () => Promise<void>) => void;
	readonly #hooks: SendsHooks;
	/** Each message's changes not answered yet, by conversation and message (`changeKey`). */
	readonly #changes = new Map<string, Changes>();
	/** Conversations whose messages wait for the pause to end, and its end's call. */
	readonly #paused = new Map<string, () => void>();
	/**
	 * The person's messages made again that went, by the nonce they sent each with: the nonce it went under, and the
	 * API's ID. A Retry or a Dismiss of one, while this page lasts, is of the message sent.
	 */
	readonly #went = new Map<string, { nonce: string; message: string }>();
	/**
	 * This run's newest remake of each message, by the nonce the person sent it with: one that no longer waits went, even
	 * once its link above is let go of, as its copy was bound past the rows the flush reads (#bound; #510).
	 */
	readonly #remakes = new Map<string, string>();
	/** Each waiting message's files, sealed, by the nonce the person sent it with: in memory alone. */
	readonly #files = new Map<string, SealedFiles>();
	/**
	 * Messages with files the API refused, by the nonce the person sent each with: they go again only on the person's
	 * Retry, as a refusal of their files wouldn't change, where every flush would send them whole (task 18's review, I3).
	 */
	readonly #refused = new Set<string>();
	/** Runs work in the engine's turn, as the person's act: refused while the device isn't ready. */
	readonly #turn: <T>(work: () => Promise<T>) => Promise<T>;
	/** Runs work in the engine's turn whatever the device's state: a message the API took is bound (re-review, N2). */
	readonly #queue: <T>(work: () => Promise<T>) => Promise<T | undefined>;
	/** Each conversation's flushes, one after the other («Los pendientes van primero y en orden»), outside the turn. */
	readonly #lanes = new Map<string, Promise<unknown>>();
	/**
	 * Each live send's upload, by the nonce the person sent the message with: whichever flush delivers the message, its
	 * request goes with its progress and its Cancel (task 18's re-review, N1).
	 */
	readonly #uploads = new Map<string, UploadOptions>();
	/** Each message's request out now, by the person's nonce: a Dismiss stops it, and waits for it to settle (N1). */
	readonly #out = new Map<string, { stop: AbortController; done: Promise<DirectMessage | null> }>();
	/** The messages a Dismiss takes now, by the person's nonce: none of their rows is sent once its turn comes. */
	readonly #dismissing = new Set<string>();
	/**
	 * Who wrote each message waiting here (N-I2, R-M1), by the nonce the person sent it with: as this session heard it,
	 * beside the record, which a full storage may not keep.
	 */
	readonly #carried = new Map<string, Writer>();
	/** The messages waiting here that go only when asked (Outgoing's `only_asked`) and were asked for since this start, by
	 * the nonce the person sent each with: beside the record, as #carried. */
	readonly #onlyAsked = new Set<string>();

	constructor(
		parts: EngineParts,
		groups: Conversations,
		soon: (work: () => Promise<void>) => void,
		turn: <T>(work: () => Promise<T>) => Promise<T>,
		queue: <T>(work: () => Promise<T>) => Promise<T | undefined>,
		hooks: SendsHooks,
	) {
		this.#parts = parts;
		this.#groups = groups;
		this.#soon = soon;
		this.#turn = turn;
		this.#queue = queue;
		this.#hooks = hooks;
	}

	/**
	 * The person's message, sent after what waits in its conversation: the API's message, or null when it was sent
	 * already. What fails leaves it waiting, with its bytes, for the person's Retry or Dismiss; a new one is refused once
	 * 100 wait there. Its files are sealed once, as it's first made; `upload` follows its request's upload, and stops it:
	 * a Cancel rejects at once, also while an older message's upload goes on in its lane.
	 */
	async send(out: Outgoing, upload?: UploadOptions): Promise<DirectMessage | null> {
		const { conversation_id: id, nonce, text, files, drawn, ...clear } = out;
		// Each send of it says who sends it now, which every delivery of it is held to (R-M1: kept with it in the record):
		// another tab, by what it draws now, or the page that runs the engine, a page that draws the conversation, which
		// takes it over as that tab's Retry would (T-M3).
		const writer: Writer = drawn !== undefined ? { drawn } : { here: true };
		const waits = await this.#turn(async (): Promise<{ went: string | null } | null> => {
			await this.#groups.current(id);
			const { rows, older } = await this.#waiting(id);
			// What no longer waits is let go of first: one made again that went is then known by the person's nonce.
			await this.#prune(id, [...rows, ...older]);
			if (this.#nonceNow(rows, nonce)) {
				if (clear.only_asked) this.#onlyAsked.add(nonce);
				this.#carried.set(nonce, writer);
				this.#written(nonce, writer);
				return null;
			}
			// Made again, it went under its new nonce, as its answer or its copy said: it was sent, and its copy shows.
			const went = this.#went.get(nonce);
			if (went) {
				this.#went.delete(nonce);
				return { went: went.message };
			}
			if (this.#remakes.has(nonce)) return { went: null };
			if (rows.length + older.length >= WAITING_MOST) {
				throw new CoreError("too_many_waiting", `${WAITING_MOST} messages wait to be sent in this conversation`);
			}
			const sealed = files?.length ? await SealedFiles.of(this.#parts.host, files) : null;
			if (clear.only_asked) this.#onlyAsked.add(nonce);
			this.#carried.set(nonce, writer);
			this.#keep(nonce, { conversation_id: id, ...clear, ...writer });
			try {
				await this.#encryptNew(id, nonce, text ?? null, sealed);
			} catch (error) {
				// Its copy came back from the queue: it went.
				if (!(error instanceof CoreError && error.code === "exists")) throw error;
				this.#forget(nonce);
				return { went: null };
			}
			if (sealed) this.#files.set(nonce, sealed);
			return null;
		});
		// It went: the API's copy, fetched as a Dismiss's is, which the views show in its row's place (#510).
		if (waits) return waits.went ? this.#parts.api.message(id, waits.went).catch(() => null) : null;
		// The person's own send or Retry: a refusal of its files kept it from going with the others, not from this.
		this.#refused.delete(nonce);
		if (upload) this.#uploads.set(nonce, upload);
		try {
			return await untilCancelled(
				this.#inLane(id, () => this.#flush(id, nonce)),
				upload?.signal ?? undefined,
			);
		} finally {
			// A Cancelled one's stays until its Dismiss: whichever flush comes to it then doesn't send it.
			if (this.#uploads.get(nonce) === upload && !upload?.signal?.aborted) this.#uploads.delete(nonce);
		}
	}

	/** What waits in the conversation, in its order, each by the nonce the person sent it with and with its clear parts:
	 * the conversation's own, whose Retry and Dismiss it shows (none that goes only when asked). */
	async pending(id: string): Promise<Pending[]> {
		const record = this.#record();
		return (await this.#waiting(id)).rows.flatMap((row) => {
			const kept: Partial<Kept> = (row.nonce ? record[row.nonce] : undefined) ?? {};
			const { first, place: _place, drawn: _drawn, here: _here, only_asked, ...clear } = kept;
			const nonce = first ?? row.nonce;
			if (only_asked || (nonce && this.#onlyAsked.has(nonce))) return [];
			const gone = row.attachments.length > 0 && !(nonce && this.#files.has(nonce));
			return [{ ...row, ...clear, nonce, ...(gone ? { files_gone: true as const } : {}) }];
		});
	}

	/**
	 * The gateway's copy of a message of the conversation: one of the person's made again carries its new nonce, which
	 * no view knows. It's the message they sent under the first, which the views are told, as its answer would tell
	 * them; and a Retry of it is of the message sent.
	 */
	heard(message: DirectMessage) {
		const { nonce } = message;
		const kept = nonce ? this.#record()[nonce] : undefined;
		if (!nonce || !kept?.first || kept.conversation_id !== message.conversation_id) return;
		if (message.author_id !== this.#parts.user) return;
		this.#went.set(kept.first, { nonce, message: message.id });
		this.#hooks.sent(kept.conversation_id, kept.first, message);
	}

	/**
	 * The person's Dismiss, by the nonce they sent the message with. The conversation's queue is read first (`read`, while
	 * the device can): a message it settles went, and stays, and this gives the API's ID of it, as of one made again that
	 * went. One the API never took goes, with every row and what was kept of it: null. A queue that can't be read keeps
	 * nothing from going: the person's Dismiss holds.
	 */
	async discard(id: string, first: string, read: boolean): Promise<string | null> {
		try {
			if (read) {
				await this.#groups.sync(id, true).catch((error: unknown) => {
					console.warn("[e2e] A conversation's queue wasn't read before a Dismiss:", error);
				});
			}
			const { rows, older } = await this.#waiting(id);
			const record = this.#record();
			const its = [...rows, ...older].flatMap(({ nonce }) =>
				nonce && (nonce === first || record[nonce]?.first === first) ? [nonce] : [],
			);
			for (const nonce of its) await this.#drop(nonce);
			await this.#prune(id, [...rows, ...older]);
			this.#files.delete(first);
			this.#refused.delete(first);
			this.#remakes.delete(first);
			const went = this.#went.get(first);
			this.#went.delete(first);
			return its.length ? null : (went?.message ?? null);
		} finally {
			this.#dismissing.delete(first);
			this.#uploads.delete(first);
		}
	}

	/**
	 * A Dismiss's first step, outside the engine's turn, which the message's `sent` takes: none of its rows is sent from
	 * now on, and its request, if one is out, stops and settles, so a message the API took first is bound here. The API's
	 * ID of that message; else null (task 18's re-review, N1).
	 */
	async stopDelivery(first: string): Promise<string | null> {
		this.#dismissing.add(first);
		const out = this.#out.get(first);
		if (!out) return null;
		out.stop.abort();
		return (await out.done)?.id ?? null;
	}

	/**
	 * At the start and at each READY, the queues applied: what waits, in each conversation, and the changes. Those of an
	 * earlier start the record keeps are made again first; a change waiting for the pause's end waits on. A message that
	 * goes only when asked, of an earlier start's, is let go of: nothing is left to ask for it.
	 */
	async resendAll(): Promise<void> {
		const log = (error: unknown) => console.error("[e2e] What waits to be sent waits again:", error);
		const left = Object.entries(this.#record()).filter((entry) => this.#leftUnasked(...entry));
		for (const id of new Set(left.map(([, kept]) => kept.conversation_id))) await this.#dropUnasked(id).catch(log);
		const conversations = new Set(Object.values(this.#record()).map((kept) => kept.conversation_id));
		// Each in its conversation's lane: this runs in the engine's turn, which their requests don't wait in. A paused one
		// waits for its pause's end, as its changes do (#510).
		for (const id of conversations) if (!this.#paused.has(id)) void this.#inLane(id, () => this.#flush(id)).catch(log);
		for (const [key, kept] of Object.entries(this.#keptChanges())) {
			if (!this.#changes.has(key)) await this.#remake(key, kept).catch(log);
		}
		for (const [key, changes] of [...this.#changes]) if (!changes.paused) await this.#drain(key).catch(log);
	}

	/**
	 * An edit (with its text) or a deletion (null) of the user's message: made by the core, which shows it here at once,
	 * kept, and sent once the message's changes before it are answered; the entry its answer gives goes to the core.
	 * Without an answer its bytes go again later; refused for good, it's told (`refused`). A client too old for it (426)
	 * keeps it for after the update. This answers once it's made and kept, or refused: its request goes in a turn of its
	 * own, which the person's view doesn't wait for (T-M1).
	 */
	async change(id: string, message: string, text: string | null, drawn?: Drawn | null): Promise<void> {
		await this.#groups.current(id);
		// The look, before its bytes (R-C1): asked for while the group holds someone the conversation doesn't show, it's
		// refused, made nowhere, as nothing more goes there (#574).
		if (await this.#groups.holdsOthers(id, drawn)) throw othersHeld();
		const kind = text === null ? "delete" : "edit";
		const change: Change = { conversation: id, message, kind, text, made: null, remade: false };
		if (drawn !== undefined) change.drawn = drawn;
		change.made = await this.#make(change);
		const key = changeKey(id, message);
		this.#keepChange(key, change);
		this.#hooks.changed(id, [message]);
		const changes = this.#changesOf(key);
		changes.list.push(change);
		// One before it still waits for its answer: this one goes after it.
		if (changes.list.length === 1) this.#soon(() => this.#drain(key));
	}

	/**
	 * The conversation's group was let go (#553): the bytes kept for its changes are of it, and a group made again can
	 * have its generation and epoch, which their check can't tell apart (#584). Each change's next try makes its own.
	 */
	forgot(id: string) {
		for (const { list } of this.#changes.values()) {
			for (const change of list) if (change.conversation === id) change.made = null;
		}
	}

	/** Stops waiting: what waits stays, in the core and in the record, for the next start. */
	stop() {
		for (const changes of this.#changes.values()) changes.cancel?.();
		for (const cancel of this.#paused.values()) cancel();
		this.#changes.clear();
		this.#paused.clear();
		this.#went.clear();
		this.#files.clear();
		this.#refused.clear();
		this.#lanes.clear();
		this.#remakes.clear();
		this.#uploads.clear();
		this.#dismissing.clear();
		this.#carried.clear();
		this.#onlyAsked.clear();
	}

	/**
	 * What waits in the conversation, in its order (`wanted`: the nonce the person sent theirs with, whose message this
	 * gives). An older one the API refused stays, for the person's Retry or Dismiss, and
	 * the rest go on; one without an answer stops them all. Once one's bytes no member can open any more, it and each one
	 * after it are made again. One with files whose sealed bytes this page no longer has waits for its Dismiss, one with
	 * files the API refused for the person's Retry, and one that goes only when asked for its own send. It runs in its
	 * conversation's lane, each core call in the turn.
	 */
	async #flush(id: string, wanted?: string): Promise<DirectMessage | null> {
		let rows = await this.#turn(async () => {
			const waiting = await this.#waiting(id);
			// A message's old bytes beside new ones a remake made, which carry it, go unsent.
			for (const { nonce } of waiting.older) if (nonce) await this.#drop(nonce);
			await this.#prune(id, waiting.rows);
			return waiting.rows;
		});
		let message: DirectMessage | null = null;
		let remade = false;
		for (let at = 0; at < rows.length; at++) {
			const row = rows[at]!;
			const { nonce, text } = row;
			if (!nonce) continue;
			const kept = this.#record()[nonce];
			const first = kept?.first ?? nonce;
			// A message with nothing in it, and nothing kept of what went with it, waits for the person's Dismiss.
			if (first !== wanted && !kept && !text) continue;
			if (first !== wanted && (kept?.only_asked || this.#onlyAsked.has(first))) continue;
			if (first !== wanted && this.#refused.has(first)) continue;
			const files = row.attachments.length ? this.#files.get(first) : undefined;
			if (row.attachments.length && !files) {
				if (first === wanted) throw new FilesGone();
				continue;
			}
			try {
				const sent = await this.#deliver(id, row, kept ?? { conversation_id: id }, files);
				if (first === wanted) message = sent;
			} catch (error) {
				if (staleBytes(error) || staleAnswer(error)) {
					// Stale again once made again, on the core's word or the API's: the flush stops there, so none after it
					// goes first (#510). The person's own send fails, unless it went already.
					if (remade) {
						if (message) return message;
						throw error;
					}
					const tail = rows.slice(at);
					const made = await this.#turn(async () => {
						// The queue is read first: the core learns the epochs the API is at, so the new bytes are of them, and
						// binds the copy of one the API took after all (its answer lost), which then isn't made again.
						await this.#groups.sync(id, true);
						// What a Dismiss let go meanwhile isn't made again.
						const now = new Set((await this.#waiting(id)).rows.map((other) => other.nonce));
						return this.#again(
							id,
							tail.filter((other) => now.has(other.nonce)),
						);
					});
					rows = [...rows.slice(0, at), ...made];
					remade = true;
					at--;
					continue;
				}
				const passing = error instanceof UpdateRequiredError || unanswered(error) || held(error);
				// A refusal of the API's own, not of the group's epochs: it wouldn't change at the next flush.
				if (files && !passing && statusOf(error) !== undefined && !staleAnswer(error)) this.#refused.add(first);
				if (first === wanted) throw error;
				// One after the person's own stopped the flush: their message went all the same.
				if (passing) {
					if (message) return message;
					throw error;
				}
				console.warn("[e2e] A message that waits was refused: it stays, to send again or dismiss.", error);
			}
		}
		return message;
	}

	/**
	 * One message that waits: its bytes (the same as before, or new ones) and `sent` once the API took it, in the turn,
	 * and its request with its sealed files between them, outside it. Null when it no longer waits as its turn comes: a
	 * Dismiss let it go, or the queue brought its copy back.
	 */
	async #deliver(id: string, row: ShownMessage, kept: Kept, files?: SealedFiles): Promise<DirectMessage | null> {
		const nonce = row.nonce ?? "";
		const first = kept.first ?? nonce;
		const { text } = row;
		const made = await this.#turn(async () => {
			const waiting = await pendingRows(this.#parts.host, id);
			if (!waiting.some((other) => other.nonce === nonce)) return null;
			const writer = this.#writerOf(first);
			if (!writer) throw otherTab();
			const carried = "drawn" in writer ? writer.drawn : undefined;
			// The look, before its bytes (R-C1): its read may move the group (a commit applied, a join), and what goes is
			// made for the group as the read left it. One that holds someone the conversation doesn't show (#574): it waits,
			// for the person's yes first where a changed key asks it, as once its bytes are made.
			if (await this.#groups.holdsOthers(id, carried)) {
				const holding = await this.#hooks.held(id);
				throw holding.length ? keysChanged(holding) : othersHeld();
			}
			// Stale bytes are the flush's to make again: handed out, not a failure of the turn's.
			const encrypted = await this.#encrypt(id, nonce, text, row.attachments).catch((error: unknown) => {
				if (!staleBytes(error)) throw error;
				return { stale: error };
			});
			if ("stale" in encrypted) return encrypted;
			if (!(await this.#ofGroupNow(id, encrypted))) return { stale: madeBefore() };
			// Whom it reaches whose changed key waits for the person's yes, known by now (its encrypt may have just observed
			// it), read in the same turn.
			const holding = await this.#hooks.held(id);
			// After the bytes, one comparison that reads nothing: its encrypt may have committed a removal that waited, and
			// what came with it. A difference waits, its bytes kept, once no changed key asks first.
			if (!holding.length && (await this.#groups.differs(id, carried))) throw othersHeld();
			return { ...encrypted, holding };
		});
		if (!made) return null;
		if ("stale" in made) throw made.stale;
		const { ciphertext, holding } = made;
		// A Dismiss took it meanwhile: it isn't sent (task 18's re-review, N1).
		if (this.#dismissing.has(first)) return null;
		// A verified contact's changed key: it waits for the person's yes, its bytes kept, as decision 25 asks before
		// anything more goes there.
		if (holding.length) throw keysChanged(holding);
		// Its own send's upload, whichever flush this is: its progress and its Cancel, which may have come already.
		const own = this.#uploads.get(first);
		own?.signal?.throwIfAborted();
		const sent = {
			...{ ciphertext, nonce },
			...(text && !kept.mentions_nobody && mentionsIn(text).length ? { mentions: mentionsIn(text) } : {}),
			...(kept.message_reference ? { message_reference: kept.message_reference } : {}),
			...(kept.allowed_mentions ? { allowed_mentions: kept.allowed_mentions } : {}),
			// Its sticker in the clear, a Space's or a default one, by what the record keeps (lib/default-stickers.ts).
			...stickerFields(kept.sticker_attachment_id),
			...(files ? { attachment_ids: files.ids } : {}),
		};
		// Its request stops with its Cancel, or with a Dismiss, which waits for it to settle.
		const stop = new AbortController();
		const cancelled = () => stop.abort();
		own?.signal?.addEventListener("abort", cancelled, { once: true });
		const delivery = (async () => {
			let message: DirectMessage;
			try {
				message = await this.#parts.api.sendMessage(id, sent, files?.blobs, { ...own, signal: stop.signal });
			} catch (error) {
				if (error instanceof PausedError) this.#afterPause(id, error.retryAfter);
				throw error;
			}
			// The API took it: bound here whatever the device's state is now (task 18's re-review, N2).
			await this.#queue(async () => {
				const reply = kept.message_reference?.message_id;
				await this.#parts.host
					.handle({
						...{ cmd: "sent", conversation_id: id, nonce, message_id: message.id, seq: message.seq },
						...(reply ? { reply_to: reply } : {}),
					})
					.catch((error: unknown) => {
						// Dismissed while its request was out, and the API took it all the same: it went.
						if (!(error instanceof CoreError && error.code === "not_found")) throw error;
					});
				this.#forget(nonce);
				this.#files.delete(first);
				this.#refused.delete(first);
				if (kept.first) this.#went.set(kept.first, { nonce, message: message.id });
				this.#hooks.changed(id, [message.id]);
				this.#hooks.sent(id, first, message);
			});
			return message;
		})();
		this.#out.set(first, { stop, done: delivery.catch(() => null) });
		try {
			return await delivery;
		} catch (error) {
			// Its Dismiss stopped it: gone, as the Dismiss says.
			if (this.#dismissing.has(first)) return null;
			throw error;
		} finally {
			own?.signal?.removeEventListener("abort", cancelled);
			if (this.#out.get(first)?.stop === stop) this.#out.delete(first);
		}
	}

	/** What the conversations' lanes do now, settled, whatever they end as. */
	settled(): Promise<void> {
		return Promise.all([...this.#lanes.values()]).then(() => {});
	}

	/** Work in the conversation's lane, after what's already there: a failure there never stops what comes after. */
	#inLane<T>(id: string, work: () => Promise<T>): Promise<T> {
		const run = (this.#lanes.get(id) ?? Promise.resolve()).then(work);
		const tail = run.catch(() => {});
		this.#lanes.set(id, tail);
		void tail.then(() => this.#lanes.get(id) === tail && this.#lanes.delete(id));
		return run;
	}

	/**
	 * Messages no member could open any more, from the first whose bytes went stale to the last that waits: each
	 * encrypted again under a new nonce, in their order, then its old row dropped. A failure or a close in between
	 * leaves it waiting as it was, for the next flush, which drops old bytes a remake made new ones of. Each keeps the
	 * nonce the person sent it with, and its place. One with nothing in it, and nothing kept of what went with it, stays
	 * for the Dismiss.
	 */
	async #again(id: string, rows: ShownMessage[]): Promise<ShownMessage[]> {
		const made: ShownMessage[] = [];
		for (const row of rows) {
			const kept = row.nonce ? this.#record()[row.nonce] : undefined;
			if (!row.nonce || (!kept && !row.text)) {
				made.push(row);
				continue;
			}
			const nonce = crypto.randomUUID();
			this.#keep(nonce, { ...(kept ?? { conversation_id: id }), first: kept?.first ?? row.nonce });
			try {
				await this.#encrypt(id, nonce, row.text, row.attachments);
			} catch (error) {
				this.#forget(nonce);
				throw error;
			}
			this.#remakes.set(kept?.first ?? row.nonce, nonce);
			await this.#drop(row.nonce);
			made.push({ ...row, nonce });
		}
		return made;
	}

	/**
	 * What waits in the conversation: one row per message, the newest of its rows (the core lists them in the order they
	 * were made), in the person's order (each message's place); and the older rows of messages a newer row carries, new
	 * bytes a remake made before it couldn't drop the old ones, which go unsent.
	 */
	async #waiting(id: string): Promise<{ rows: ShownMessage[]; older: ShownMessage[] }> {
		const record = this.#record();
		const all = await pendingRows(this.#parts.host, id);
		const newest = new Map<string, ShownMessage>();
		all.forEach((row, at) => newest.set(row.nonce ? (record[row.nonce]?.first ?? row.nonce) : `#${at}`, row));
		const placeOf = (row: ShownMessage) => (row.nonce ? record[row.nonce]?.place : undefined) ?? 0;
		const rows = [...newest.values()].sort((a, b) => placeOf(a) - placeOf(b));
		return { rows, older: all.filter((row) => !rows.includes(row)) };
	}

	/** A message the person dismissed, or made again: the core lets it go, and the record what went with it. */
	async #drop(nonce: string) {
		await this.#parts.host.handle({ cmd: "discard", nonce }).catch((error: unknown) => {
			// Gone already: sent, or dismissed in another tab.
			if (!(error instanceof CoreError && error.code === "not_found")) throw error;
		});
		this.#forget(nonce);
	}

	/** Whether a message the record keeps goes only when asked, and nothing asked for it since this start: whoever would
	 * have went with the app. */
	#leftUnasked(nonce: string, kept: Kept): boolean {
		return !!kept.only_asked && !this.#onlyAsked.has(kept.first ?? nonce);
	}

	/** Lets go of the conversation's messages no one is left to ask for, once its queue is read: one the API took, its
	 * answer lost as the app closed, is bound by its copy there and stays. A queue that can't be read keeps them all. */
	async #dropUnasked(id: string) {
		await this.#groups.sync(id, true);
		const { rows, older } = await this.#waiting(id);
		const record = this.#record();
		const waiting = [...rows, ...older];
		for (const { nonce } of waiting) {
			const kept = nonce ? record[nonce] : undefined;
			if (nonce && kept && this.#leftUnasked(nonce, kept)) await this.#drop(nonce);
		}
		await this.#prune(id, waiting);
	}

	/** The nonce the message the person sent under `first` waits under now: null when it doesn't wait. */
	#nonceNow(rows: ShownMessage[], first: string): string | null {
		const record = this.#record();
		const row = rows.find(({ nonce }) => nonce && (nonce === first || record[nonce]?.first === first));
		return row?.nonce ?? null;
	}

	/**
	 * A new message's encrypt, its files' thumbnails inside it: while the core finds it too large, the largest thumbnail
	 * inside goes apart, a file of its own, and it's encrypted again.
	 */
	async #encryptNew(id: string, nonce: string, text: string | null, sealed: SealedFiles | null) {
		for (;;) {
			try {
				return await this.#encrypt(id, nonce, text, sealed?.attachments ?? []);
			} catch (error) {
				const tooLarge = error instanceof CoreError && error.code === "too_large";
				if (!tooLarge || !sealed || !(await sealed.apart())) throw error;
			}
		}
	}

	/**
	 * The core's encrypt: the message kept as pending, or, for a nonce it has, its bytes again, for the same text and
	 * files it was made of (its row's). What keeps this device from sending there is dealt with once: users to observe,
	 * leaves and removals to commit, a commit of its own that waits for its word (settled as «Un commit sin respuesta»
	 * says), a group to join or make.
	 */
	async #encrypt(id: string, nonce: string, text: string | null, attachments: readonly unknown[]): Promise<Made> {
		const run = () =>
			withIdentities(this.#parts, () =>
				this.#parts.host.handle<Made>({
					...{ cmd: "encrypt", conversation_id: id, nonce },
					envelope: { ...(text ? { text } : {}), ...(attachments.length ? { attachments } : {}) },
				}),
			);
		try {
			return await run();
		} catch (error) {
			if (!(error instanceof CoreError)) throw error;
			if (error.code === "pending_proposals") await this.#groups.commitDue(id);
			else if (error.code === "pending_commit") await this.#groups.settle(id);
			else if (error.code === "not_found" && error.what === "group") await this.#groups.current(id);
			else throw error;
			return run();
		}
	}

	/** The messages of a conversation the pause held, sent once it ends: the API says when to try. */
	#afterPause(id: string, seconds: number) {
		if (this.#paused.has(id)) return;
		const cancel = this.#parts.clock.later(seconds * 1000, () => {
			this.#paused.delete(id);
			void this.#inLane(id, () => this.#flush(id)).catch((error: unknown) => {
				console.error("[e2e] What waited for the pause's end waits again:", error);
			});
		});
		this.#paused.set(id, cancel);
	}

	/** An edit's or a deletion's bytes, as the core makes them now, with the group's generation and epoch they're of. */
	#make(change: Change): Promise<Made> {
		return withIdentities(this.#parts, () =>
			this.#parts.host.handle<Made>({
				...{ cmd: change.kind, conversation_id: change.conversation, message_id: change.message },
				...(change.text === null ? {} : { text: change.text }),
			}),
		);
	}

	/** Whether bytes are of the conversation's group as the core holds it now, its generation and epoch (R-C1). */
	async #ofGroupNow(id: string, made: Made): Promise<boolean> {
		const now = await this.#groups.epochOf(id);
		return now !== null && now.generation === made.generation && now.epoch === made.epoch;
	}

	/**
	 * A change the record kept from an earlier start, made again: a deletion as it was (the core takes one again on the
	 * row it erased), an edit from the row's text, which is its last edit's. A message no longer held here has none.
	 * While its group holds someone the page doesn't show, none is made: its request makes it after a look that passes
	 * (R-C1). Out of its group, or with none (the core's not_found of its membership or its group), it stays in the
	 * record for the next start or READY (#584).
	 */
	async #remake(key: string, kept: KeptChange): Promise<void> {
		const { conversation_id: id, message_id: message, kind } = kept;
		// Kept before its writer was (R-M1): it waits for a change of that tab's, which keeps one.
		const writer = writerIn(kept.drawn, kept.here);
		if (!writer) return;
		let text: string | null = null;
		if (kind === "edit") {
			const [row] = await shownMessages(this.#parts.host, id, [message]);
			if (row?.status !== "ok") return this.#forgetChange(key);
			text = row.text ?? "";
		}
		const change: Change = { conversation: id, message, kind, text, made: null, remade: false };
		if ("drawn" in writer) change.drawn = writer.drawn;
		try {
			if (!(await this.#groups.holdsOthers(id, change.drawn))) change.made = await this.#make(change);
		} catch (error) {
			if (!(error instanceof CoreError && error.code === "not_found")) throw error;
			// The core has nothing of the message any more (deleted, or its conversation let go): nothing to send.
			if (error.what === "message") this.#forgetChange(key);
			return;
		}
		this.#changesOf(key).list.push(change);
	}

	#changesOf(key: string): Changes {
		let changes = this.#changes.get(key);
		if (!changes) this.#changes.set(key, (changes = { list: [], tries: 0, paused: false, cancel: null }));
		return changes;
	}

	/**
	 * A message's changes, one after the other, each once the one before it is answered: taken, or refused for good. One
	 * without an answer waits (the pause as long as it says), and those after it with it; so does one whose send threw
	 * past its request. A 426 keeps it, and throws.
	 */
	async #drain(key: string): Promise<void> {
		const changes = this.#changes.get(key);
		if (!changes) return;
		changes.cancel?.();
		changes.cancel = null;
		changes.paused = false;
		for (let change = changes.list[0]; change; change = changes.list[0]) {
			let wait: number | null;
			try {
				wait = await this.#sendChange(change, changes);
			} catch (error) {
				if (error instanceof UpdateRequiredError) throw error;
				console.warn("[e2e] A change of the person's message goes again later:", error);
				wait = this.#backoff(changes);
			}
			if (wait !== null) return this.#later(key, changes, wait);
			changes.list.shift();
			changes.tries = 0;
		}
		this.#changes.delete(key);
		this.#forgetChange(key);
	}

	/**
	 * An edit's or a deletion's request: null once answered (its entry to the core, or a refusal for good, told), else
	 * how long to wait before it goes again (the pause's Retry-After). Its bytes go as they are while the group is the one
	 * they were made for, the look passed; else they're made now, after it (R-C1). Bytes the API says no member could
	 * open now are made again, once, after the queue's read.
	 */
	async #sendChange(change: Change, changes: Changes): Promise<number | null> {
		const { conversation: id, message, kind } = change;
		// An edit is new text: while a verified contact's changed key waits for the person's yes it waits as an unanswered
		// one does, and the yes sends it (review, I2); a deletion carries no text. Either waits while the group holds
		// someone the conversation doesn't show (#574): nothing more goes there. That look reads the queue (N-M9).
		if (
			(kind === "edit" && (await this.#hooks.held(id)).length) ||
			(await this.#groups.holdsOthers(id, change.drawn))
		) {
			return this.#backoff(changes);
		}
		let made = change.made;
		if (!made || !(await this.#ofGroupNow(id, made))) {
			try {
				made = change.made = await this.#make(change);
			} catch (error) {
				// The message isn't held here any more (deleted, or its conversation let go): nothing to send.
				if (error instanceof CoreError && error.code === "not_found" && error.what === "message") return null;
				throw error;
			}
		}
		// After the bytes, one comparison that reads nothing: what goes is of the group compared.
		if (await this.#groups.differs(id, change.drawn)) return this.#backoff(changes);
		let entry: MlsEntry;
		try {
			const { api } = this.#parts;
			const answer =
				kind === "edit"
					? await api.editMessage(id, message, made.ciphertext)
					: await api.deleteMessage(id, message, made.ciphertext);
			entry = answer.entry;
		} catch (error) {
			if (error instanceof UpdateRequiredError) throw error;
			if (error instanceof PausedError) {
				changes.paused = true;
				return error.retryAfter * 1000;
			}
			if (unanswered(error)) return this.#backoff(changes);
			if (staleAnswer(error) && !change.remade) {
				await this.#groups.sync(id, true);
				change.made = null;
				change.remade = true;
				return this.#sendChange(change, changes);
			}
			// A deletion of a message that isn't there any more (its own answer a restart cut off, or another device's
			// first): it's gone for everyone, as it was to be.
			if (kind === "delete" && statusOf(error) === 404) return null;
			console.warn("[e2e] The API refused a change of the person's message:", error);
			this.#hooks.refused(id, message, kind);
			return null;
		}
		this.#hooks.changed(id, [message]);
		// The API has it: an entry the core can't take now is taken with the conversation's next turn.
		await this.#groups.take(id, [entry]).catch((error: unknown) => {
			console.error("[e2e] A change's entry waits for its conversation's next turn:", error);
		});
		return null;
	}

	/** How long a message's changes wait to go again: 2 s, then twice as long each time, up to a minute. */
	#backoff(changes: Changes): number {
		return Math.min(RETRY_MOST_MS, RETRY_MS * 2 ** changes.tries++);
	}

	/** A message's changes go again after `ms`, in the engine's turn. */
	#later(key: string, changes: Changes, ms: number) {
		changes.cancel = this.#parts.clock.later(ms, () => {
			changes.cancel = null;
			this.#soon(() => this.#drain(key));
		});
	}

	/** What the record keeps by each nonce: what it holds is checked as it's read, as any record's. */
	#record(): Record<string, Kept> {
		const kept = this.#parts.store.read<Record<string, Kept>>(PENDING_SENDS) ?? {};
		return Object.fromEntries(
			Object.entries(kept)
				.filter(([, clear]) => typeof clear?.conversation_id === "string")
				.map(([nonce, { first, place, drawn, here, ...clear }]): [string, Kept] => [
					nonce,
					{
						...clear,
						...(typeof first === "string" ? { first } : {}),
						...(typeof place === "number" ? { place } : {}),
						...writerIn(drawn, here),
					},
				]),
		);
	}

	/** Who wrote the message the person sent under `first`: as this session heard it, else as the record keeps it. */
	#writerOf(first: string): Writer | null {
		const heard = this.#carried.get(first);
		if (heard) return heard;
		const kept = Object.entries(this.#record()).find(([nonce, one]) => nonce === first || one.first === first);
		return kept ? writerIn(kept[1].drawn, kept[1].here) : null;
	}

	/** Who sent the message the person sent under `first` last, kept with each of its rows' records (R-M1). */
	#written(first: string, writer: Writer) {
		const record = this.#record();
		const its = ([nonce, kept]: [string, Kept]) => nonce === first || kept.first === first;
		if (!Object.entries(record).some(its)) return;
		const rewrite = ([nonce, kept]: [string, Kept]): [string, Kept] => {
			if (!its([nonce, kept])) return [nonce, kept];
			const { drawn: _drawn, here: _here, ...rest } = kept;
			return [nonce, { ...rest, ...writer }];
		};
		this.#parts.store.write(PENDING_SENDS, Object.fromEntries(Object.entries(record).map(rewrite)));
	}

	/** A message kept by its nonce, in its place: a new one after every message that waits. */
	#keep(nonce: string, kept: Kept) {
		const record = this.#record();
		const place = kept.place ?? 1 + Math.max(0, ...Object.values(record).map((other) => other.place ?? 0));
		this.#parts.store.write(PENDING_SENDS, { ...record, [nonce]: { ...kept, place } });
	}

	#forget(nonce: string) {
		const { [nonce]: gone, ...rest } = this.#record();
		this.#parts.store.write(PENDING_SENDS, Object.keys(rest).length ? rest : null);
		// What another tab drew goes with the message's last bytes, never while a remake of it still waits.
		const first = gone?.first ?? nonce;
		if (first in rest || Object.values(rest).some((kept) => kept.first === first)) return;
		this.#carried.delete(first);
		this.#onlyAsked.delete(first);
	}

	/**
	 * What the record keeps of the conversation's messages that no longer wait goes. One whose copy the queue brought
	 * back, which the core bound under its nonce, went: a Retry or a Dismiss of it, by the nonce the person sent it with,
	 * says so.
	 */
	async #prune(id: string, rows: ShownMessage[]) {
		const waiting = new Set(rows.map((row) => row.nonce));
		const gone = Object.entries(this.#record()).filter(
			([nonce, kept]) => kept.conversation_id === id && !waiting.has(nonce),
		);
		if (gone.length === 0) return;
		const bound = await this.#bound(id);
		// A message's files go with it, once no row of it waits: a remake waits under a nonce of its own.
		const record = this.#record();
		const carried = new Set(rows.map((row) => (row.nonce ? (record[row.nonce]?.first ?? row.nonce) : "")));
		for (const [nonce, kept] of gone) {
			const message = bound.get(nonce);
			if (message) this.#went.set(kept.first ?? nonce, { nonce, message });
			this.#forget(nonce);
			if (carried.has(kept.first ?? nonce)) continue;
			this.#files.delete(kept.first ?? nonce);
			this.#refused.delete(kept.first ?? nonce);
		}
	}

	/** The person's messages the core bound to the API's IDs, by nonce, as its newest page shows them. */
	async #bound(id: string): Promise<Map<string, string>> {
		// shortcut: the newest page alone (100 rows): a message bound further back reads as not gone, rare, as it waited.
		const { messages } = await this.#parts.host.handle<{ messages: ShownMessage[] }>({
			...{ cmd: "messages", conversation_id: id, limit: 100 },
		});
		return new Map(
			messages.flatMap(({ nonce, message_id }): [string, string][] =>
				nonce && message_id ? [[nonce, message_id]] : [],
			),
		);
	}

	/** The changes the record keeps, by `changeKey`: what each holds is checked as it's read. */
	#keptChanges(): Record<string, KeptChange> {
		const kept = this.#parts.store.read<Record<string, KeptChange>>(PENDING_CHANGES) ?? {};
		return Object.fromEntries(
			Object.entries(kept)
				.filter(
					([, change]) =>
						typeof change?.conversation_id === "string" &&
						typeof change.message_id === "string" &&
						(change.kind === "edit" || change.kind === "delete"),
				)
				.map(([key, { conversation_id, message_id, kind, drawn, here }]): [string, KeptChange] => [
					key,
					{ conversation_id, message_id, kind, ...writerIn(drawn, here) },
				]),
		);
	}

	/** A change made: the record keeps its message's, a deletion over an edit, with who made it last (R-M1). */
	#keepChange(key: string, change: Change) {
		const kept = this.#keptChanges();
		const kind = kept[key]?.kind === "delete" ? "delete" : change.kind;
		const writer: Writer = change.drawn !== undefined ? { drawn: change.drawn } : { here: true };
		kept[key] = { conversation_id: change.conversation, message_id: change.message, kind, ...writer };
		this.#parts.store.write(PENDING_CHANGES, kept);
	}

	/** A message's changes all answered: the record lets them go. */
	#forgetChange(key: string) {
		const { [key]: _gone, ...rest } = this.#keptChanges();
		this.#parts.store.write(PENDING_CHANGES, Object.keys(rest).length ? rest : null);
	}
}

/**
 * The person's send, as its lane settles it, or its Cancel's rejection at once: a newer message's Cancel never waits for
 * an older one's upload (task 18's review, I2). The lane goes on, and drops the cancelled message as its turn comes.
 */
function untilCancelled<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
	if (!signal) return work;
	return new Promise<T>((resolve, reject) => {
		const cancelled = () => reject(signal.reason);
		if (signal.aborted) cancelled();
		signal.addEventListener("abort", cancelled, { once: true });
		work.then(resolve, reject).finally(() => signal.removeEventListener("abort", cancelled));
	});
}

/** A message's changes' key: its conversation's and its own IDs. */
const changeKey = (conversationId: string, messageId: string) => `${conversationId}:${messageId}`;
