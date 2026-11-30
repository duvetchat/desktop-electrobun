// A conversation's queue and group (PLAN-E2E-CLIENTES.md, «La cola de una conversación», «Entrar a un grupo», «Un commit
// sin respuesta», «Lo periódico»). What the API numbers in each conversation goes to the core by its number, from the
// gateway's events and from the queue: a repeat is skipped, and a gap or an entry without its data reads the queue from
// where the core is, 50 entries an apply. A device out of the group comes in by its welcome (from where the core is, or
// from its leaf's number, `joined_seq`) or an external commit, and makes the group where it may (again, where its own
// creation never reached the API); its commits go through commits.ts, their bytes kept until an answer comes, the
// members routes' too (members.ts: an addition, a removal) and a member's leave. A group the API doesn't hold, as it
// lists none or holds another one at the device's generation, is let go for the API's (#553: forget_group, its record
// kept, which whatever brings the group back is held to). A conversation gone, or its user out of it, is let go. The
// engine runs this work in its turn, one conversation at a time: this class keeps what's between turns, the entries
// heard, the commits whose requests go on, and what each conversation says to the person.
import { FetchError } from "$lib/api/api";
import type { Conversation, ConversationMember, DirectMessage } from "$lib/api/conversations";
import type { LeaveStatement } from "$lib/api/user";
import type { Commit, CommitTaken, QueuePage } from "$lib/api/e2e";
import type { MlsEntry, MlsEventEntry } from "$lib/types";
import { CoreError } from "../errors";
import type { EngineEvent } from "../events";
import { sendCommit, type Sent } from "./commits";
import { CatchUps, joinedUsers, withoutDevices } from "./deviceless";
import type { EngineParts } from "./engine";
import { failedKinds, type EntryResult, type Failures } from "./failures";
import { joinGroup, makeGroup, mayMake, mayRestart, restartGroup, type ServedGroupInfo } from "./groups";
import { observeUsers, withIdentities } from "./identity";
import {
	forgetRecord,
	isRecord,
	keepChosen,
	keepForgotten,
	legacyRecord,
	peopleOf,
	recordMade,
	type LegacyRecord,
} from "./legacy";
import {
	addition,
	checkAddition,
	heldBeyond,
	leftOut,
	removal,
	sameMembers,
	sameUsers,
	type Drawn,
	type HeldMembers,
} from "./members";
import { ANOTHER_GROUPS, REFUSED_GENERATIONS, type EngineStore } from "./store";

/**
 * What a conversation says over its message box of its group (PLAN-E2E-CLIENTES.md, «Avisos»): blocked, with who may
 * restart it (this user, its owner, or nobody, for a group under an external sender other than the pinned one); waiting
 * for its owner to make it; waiting for another member to let this device back in; members other than its record's
 * (or than any it can account for, as it would found the group: #574), or than those its group holds; a group whose
 * core holds a user, a kind or an owner the conversation doesn't, with the users it holds (`other_members`, #574); or,
 * while it goes on, the members who can't receive what's sent yet (`no_device`).
 */
export type ConversationState =
	| { name: "blocked"; restart: "mine" | "owner" | "none"; owner: string | null }
	| { name: "wait_owner"; owner: string }
	| { name: "wait_rejoin" }
	| { name: "members_changed"; people: LegacyRecord }
	| { name: "other_members"; users: string[] }
	| { name: "no_device"; users: string[] };

/** What apply answers. */
interface Applied {
	applied_through: number | null;
	results: EntryResult[];
	commit_due: boolean;
	catch_up_due?: string[];
}

/** Where the core is after applying: the entry it has through (null out of the group), the first one missing (a gap's),
 * and whether a commit of its own is due. */
interface Where {
	through: number | null;
	gap: number | null;
	due: boolean;
}

/** What a commit of this device's is for: it says what follows its answer. */
type Purpose = "make" | "restart" | "join" | "renew" | "renew_again" | "due" | "add" | "remove";

/**
 * A commit whose request goes on: its bytes, sent again as they are until an answer comes, by its route (`send`: a
 * member's addition or removal, with its `user`; …/mls/commits without one).
 */
interface InFlight {
	purpose: Purpose;
	commit: Commit;
	tries: number;
	cancel: (() => void) | null;
	send?: (commit: Commit) => Promise<CommitTaken>;
	user?: string;
}

/** What forget_group answers: the record of the group it let go, exact (#553). */
interface Forgotten {
	expected: LegacyRecord;
}

/** A record the core keeps of a group it let go, by its conversation (forgotten, #594). */
interface KeptForgotten extends Forgotten {
	conversation_id: string;
}

/** A mark the core keeps of another group's welcome it refused, with that welcome's generation (forgotten, e2e#66). */
interface KeptAnother {
	conversation_id: string;
	generation: number;
}

/** The group as the core holds it (its `group`). */
interface Held extends HeldMembers {
	blocked: boolean;
	/** The devices it holds, by user. */
	devices?: { user_id: string }[];
}

/** Entries an apply takes at most. */
const APPLY_MOST = 50;
/** A due commit waits a random while, up to this long, so the members it's due on don't all make it at once. */
const DUE_WAIT_MS = 5_000;
/** A commit whose bytes went with the app is said to be refused only with the queue read whole this long after the
 * start (Ruling 25): before, the API may still be taking it. */
const SETTLE_MS = 60_000;
/** What failed goes again after 2 s, then twice as long each time, up to a minute apart. */
const RETRY_MS = 2_000;
const RETRY_MOST_MS = 60_000;
/** External commits that lost their epoch in a row before this device waits for the conversation's next event. */
const JOINS_LOST_MOST = 3;
/** Rules a join refuses for whatever the device observes: the record, the external sender, a blocked group, a group
 * info behind what this device saw. Any other is observed for, then tried once more. */
const FINAL_RULES = new Set(["member_list_mismatch", "external_sender_mismatch", "group_blocked", "stale_group_info"]);

/** The entries that are a conversation's messages, and what an apply did to one that changes what it shows. */
const MESSAGE_KINDS = new Set(["message", "edit", "delete"]);
const CHANGES = new Set(["applied", "own", "undecryptable"]);
/** A member's commits, which the core keeps staged when the API doesn't take them: the queue settles them. */
const MEMBER_COMMITS = new Set<string>(["renew", "renew_again", "due", "add", "remove"]);
/**
 * What a welcome is refused for when its members aren't the ones this device holds: its record's (a conversation from
 * before the cutover), or, for a group it holds, a restart's that leaves out whom no statement it holds lets go, or
 * that isn't the owner's. Either way the device joins that generation only on its person's yes (#46's client rule).
 */
const MEMBERS_REFUSED = new Set(["member_list_mismatch", "members_changed_by_non_owner"]);
/** How many times an addition or a removal is made again after another commit took its epoch. */
const CHANGE_TRIES = 3;

const statusOf = (error: unknown) => (error instanceof FetchError ? error.response?.status : undefined);
/** A change of the members whose request got no answer yet: its bytes go again on their own (#commit). */
const unanswered = () => new CoreError("unanswered", "no answer came yet: the change goes again on its own");
const hasData = (entry: MlsEventEntry): entry is MlsEntry => typeof entry.data === "string";
const same = (a: ConversationState | null, b: ConversationState | null) => JSON.stringify(a) === JSON.stringify(b);

/** Two records of a conversation's people, the same: its kind and a group's owner, its users whatever their order. */
const samePeople = (a: LegacyRecord, b: LegacyRecord) => a.owner === b.owner && sameUsers(a.members, b.members);

/** An entry as the core gets it: without the `expected` it came with, which only this device's own record sets. */
function withoutExpected(entry: MlsEntry): MlsEntry {
	if (!("expected" in entry)) return entry;
	const { expected: _expected, ...own } = entry;
	return own;
}

/**
 * Generations the record keeps by conversation (the refused ones, those of another group's welcome): what doesn't read
 * as one is none.
 */
function keptGenerations(store: EngineStore, key: string): Map<string, number> {
	const kept = store.read<unknown>(key);
	const read = new Map<string, number>();
	if (typeof kept !== "object" || kept === null) return read;
	for (const [id, generation] of Object.entries(kept)) {
		if (Number.isSafeInteger(generation) && generation >= 0) read.set(id, generation);
	}
	return read;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);
/** A number the engine counts with (an entry's, a group's generation): a whole one JS holds exactly, 0 or more. */
const isCount = (value: unknown): value is number =>
	typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/**
 * A message as its queue's entry: its ciphertext the data, its ID the message's, its author and device the sender's,
 * each as the server gave it. None of a notice's, which has no number, nor of a message the API never sends so: not an
 * object, without its conversation, or whose number, generation, epoch or time isn't one (a NaN in the conversation's
 * numbers would keep its queue from being read). Its time is the message's, never one made up.
 */
export function messageEntry(message: DirectMessage): [string, MlsEventEntry] | null {
	if (!isObject(message)) return null;
	const { conversation_id, seq, generation, epoch, sent_at } = message;
	if (typeof conversation_id !== "string" || !conversation_id || ![seq, generation, epoch].every(isCount)) return null;
	if (!Number.isSafeInteger(sent_at)) return null;
	const reply = message.referenced_message?.message_id;
	return [
		conversation_id,
		{
			...{
				seq: seq!,
				kind: "message",
				data: message.ciphertext ?? null,
				sent_at: sent_at!,
				generation: generation!,
				epoch: epoch!,
			},
			...{ message_id: message.id, sender_user: message.author_id, sender_device: message.sender_device_id },
			...(message.mentions?.length ? { mentions: message.mentions } : {}),
			...(reply ? { reply_to: reply } : {}),
		},
	];
}

/** An event's entry with its conversation, and its group's generation where it gives one: none where they don't read. */
function eventEntry(id: unknown, entry: unknown, generation?: unknown) {
	if (typeof id !== "string" || !id || !isObject(entry) || !isCount(entry.seq)) return null;
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the server's entry, carried as it came: the core reads it
	const made = { id, entry: entry as unknown as MlsEventEntry };
	if (generation === undefined) return made;
	return isCount(generation) ? { ...made, generation } : null;
}

/** The entry an event carries, with its conversation and, of a group's own events, its generation: none from what has
 * none (a notice's message, its deletion), nor from what isn't one. */
export function entryOf(event: EngineEvent): { id: string; entry: MlsEventEntry; generation?: number } | null {
	const data: unknown = event.data;
	if (!isObject(data)) return null;
	switch (event.type) {
		case "MLS_COMMIT":
		case "MLS_WELCOME":
		case "MLS_PROPOSAL":
			return eventEntry(data.conversation_id, data.entry, data.generation);
		case "DM_MESSAGE_UPDATE":
			return eventEntry(data.conversation_id, data.entry);
		case "DM_MESSAGE_DELETE":
			return data.entry ? eventEntry(data.conversation_id, data.entry) : null;
		case "DM_MESSAGE_CREATE": {
			const made = messageEntry(event.data);
			return made && { id: made[0], entry: made[1] };
		}
		default:
			return null;
	}
}

export class Conversations {
	readonly #parts: EngineParts;
	/** Runs work in the engine's turn, while the device is ready. */
	readonly #soon: (work: () => Promise<void>) => void;
	readonly #failures: Failures;
	readonly #changed: (conversationId: string, state: ConversationState | null) => void;
	/**
	 * A conversation's messages changed on this device (an apply opened, kept or took these), or how far its queue is
	 * applied moved: the views read them again, and draw a row past that number as loading. Without `ids`, all of them:
	 * from which number this device has been in the group moved (#643).
	 */
	readonly #messagesChanged: (
		conversationId: string,
		ids?: string[],
		through?: number | null,
		deleted?: string[],
	) => void;
	/** How far each conversation's queue is applied on this device, as its last apply said (null: out of its group). */
	readonly #through = new Map<string, number | null>();
	/** The API's external sender, as this device pinned it (Ruling 32). */
	#sender = "";
	/** The API's conversations as last listed, their groups as the events and the queue have told of them since. */
	readonly #known = new Map<string, Conversation>();
	/** The conversations whose queue is read whole again before their group is said to differ (#reread). */
	readonly #rereading = new Set<string>();
	/** Entries heard by events, by conversation and number, until the conversation's turn. */
	readonly #heard = new Map<string, Map<number, MlsEventEntry>>();
	readonly #states = new Map<string, ConversationState>();
	readonly #inFlight = new Map<string, InFlight>();
	/** Commits whose bytes went with the app: the queue settles them, or they're said to be refused (Ruling 25). */
	readonly #settling = new Set<string>();
	/** Due commits' waits, by conversation. */
	readonly #due = new Map<string, () => void>();
	/** Failed turns' retries, by conversation. */
	readonly #retries = new Map<string, { tries: number; cancel: () => void }>();
	/**
	 * External commits that lost their epoch in a row, by conversation, counted until this device is in its group: the
	 * welcome its leaf began with is stale by then, so the queue isn't read from there.
	 */
	readonly #joinsLost = new Map<string, number>();
	/** Groups a commit took this device out of (`removed`): whether its user is still in the conversation, a list says. */
	readonly #removed = new Set<string>();
	/** Groups under an external sender other than the pinned one: this device never goes in (Ruling 32). */
	readonly #otherSender = new Set<string>();
	/**
	 * Conversations whose queue brought a welcome to another group at the generation this device holds (another_group,
	 * #553), with the welcome's generation: what's applied stops there, and the device lets its own go for the API's.
	 * Kept in the record too, as the welcome is spent once applied, until the forget is done or there's nothing at that
	 * generation to forget (#584): a close, or a forget that fails for the moment, leaves it for the next start or the
	 * turn's retry. A close before the record's own write leaves the core's mark of it (duvetchat/e2e#66), which the
	 * next start takes back (takeBack). Any forget lets it go, as what's held after one is another group.
	 */
	readonly #another: Map<string, number>;
	/**
	 * Restarts the core refused (a successor's, without a statement it needs), or whose commit the API's validator did
	 * (#550), by conversation, with the queue's last number then: Restart is off until a newer entry comes (task 22's
	 * review, M8).
	 */
	readonly #cantRestart = new Map<string, number>();
	/**
	 * Generations whose members aren't their record's, or than its group holds (a restart's welcome its core refused, a
	 * newer generation with other members), by conversation, until the person says yes (`accept`) or the core holds that
	 * generation or a later one. The core keeps nothing of the refusal, so the engine's record keeps them too, across
	 * the app's restarts (task 22's review, I3).
	 */
	readonly #refused: Map<string, number>;
	/**
	 * The people the person said yes to, as the question named them, and the generation they said it for, by
	 * conversation: a join of that generation with them asks no more. Let go once the core holds it (task 22's review,
	 * M5).
	 */
	readonly #accepted = new Map<string, { generation: number; people: LegacyRecord }>();
	/**
	 * Each conversation's members without a device, as this device last told its core (deviceless.ts), and the core's
	 * members they were worked out from, with those of them that had a device in the group: when those change, they're
	 * asked again (task 22's review, I2; #537).
	 */
	readonly #deviceless = new Map<string, { users: string[]; from: string[]; joined: string[] }>();
	readonly #catchUps: CatchUps;
	/** A conversation this device is no longer in: what else waits for it goes too (the packages it was handed). */
	readonly #dropped: (conversationId: string) => void;
	/** A conversation's group let go (#forget): what was made for it outside the core goes too (#584). */
	readonly #forgot: (conversationId: string) => void;
	/** A minute has passed since the start (SETTLE_MS). */
	#settled = false;
	#settleTimer: (() => void) | null = null;

	constructor(
		parts: EngineParts,
		soon: (work: () => Promise<void>) => void,
		failures: Failures,
		changed: (conversationId: string, state: ConversationState | null) => void,
		messagesChanged: (conversationId: string, ids?: string[], through?: number | null, deleted?: string[]) => void,
		dropped: (conversationId: string) => void = () => {},
		forgot: (conversationId: string) => void = () => {},
	) {
		this.#parts = parts;
		this.#soon = soon;
		this.#failures = failures;
		this.#changed = changed;
		this.#messagesChanged = messagesChanged;
		this.#dropped = dropped;
		this.#forgot = forgot;
		this.#catchUps = new CatchUps(parts, soon);
		this.#refused = keptGenerations(parts.store, REFUSED_GENERATIONS);
		this.#another = keptGenerations(parts.store, ANOTHER_GROUPS);
	}

	/** Begins with the pinned external sender: the minute a commit whose bytes were lost waits for starts now. */
	start(externalSender: string) {
		this.#sender = externalSender;
		this.#settleTimer ??= this.#parts.clock.later(SETTLE_MS, () => {
			this.#settled = true;
			for (const id of this.#settling) this.#soon(() => this.sync(id));
		});
	}

	/** Stops waiting for anything: what's in memory goes, the bytes of a commit whose answer didn't come too. */
	stop() {
		this.#settleTimer?.();
		for (const cancel of this.#due.values()) cancel();
		for (const { cancel } of this.#retries.values()) cancel();
		for (const { cancel } of this.#inFlight.values()) cancel?.();
		for (const kept of [this.#due, this.#retries, this.#inFlight]) kept.clear();
		this.#catchUps.stop();
	}

	/** The engine is ready again: the catch-ups whose turn came while it wasn't are asked for again. */
	ready() {
		this.#catchUps.again();
	}

	/** The catch-ups' uploads going on now, outside the engine's turn, settled. */
	settled(): Promise<void> {
		return this.#catchUps.settled();
	}

	/** Everything this device knew of its conversations goes, their states said to be none: it starts over. */
	forget() {
		this.stop();
		this.#settleTimer = null;
		this.#settled = false;
		for (const id of [...this.#states.keys()]) this.#set(id, null);
		for (const kept of [this.#known, this.#heard, this.#joinsLost, this.#through, this.#accepted, this.#deviceless]) {
			kept.clear();
		}
		for (const kept of [this.#settling, this.#removed, this.#otherSender, this.#another]) kept.clear();
		this.#cantRestart.clear();
		this.#refused.clear();
		this.#keepRefusals();
		this.#keepAnother();
	}

	state(conversationId: string): ConversationState | null {
		return this.#states.get(conversationId) ?? null;
	}

	/** An event of a conversation's: its entry kept by its number, and the conversation's turn asked for. */
	heard(event: EngineEvent) {
		const carried = entryOf(event);
		if (!carried) return;
		this.#hear(carried.id, carried.entry, carried.generation);
		this.#soon(() => this.sync(carried.id));
	}

	/** Entries an answer gave (an edit's, a deletion's): applied now, in this turn, as heard ones are. */
	async take(conversationId: string, entries: MlsEntry[]): Promise<void> {
		for (const entry of entries) this.#hear(conversationId, entry);
		await this.sync(conversationId);
	}

	/** An entry kept by its number until the conversation's turn, and the queue's end it says. */
	#hear(id: string, entry: MlsEventEntry, generation?: number) {
		let kept = this.#heard.get(id);
		if (!kept) this.#heard.set(id, (kept = new Map()));
		kept.set(entry.seq, entry);
		const known = this.#known.get(id)?.mls;
		if (known) {
			known.last_seq = Math.max(known.last_seq, entry.seq);
			known.generation = Math.max(known.generation, generation ?? 0);
		}
	}

	/**
	 * Before this device sends there (PLAN-E2E-CLIENTES.md, «Enviar»): the conversation's group as it is now, its queue
	 * applied, joined or made where it has none. Without it, or blocked, nothing can be sent: the conversation says why.
	 */
	async current(conversationId: string): Promise<void> {
		await this.open(conversationId);
		const held = await this.#group(conversationId);
		if (!held || held.blocked) throw new CoreError("blocked", "this device can't send in this conversation now");
	}

	/** The proposals and leaves off their lists that keep this device from sending (encrypt's pending_proposals), committed. */
	async commitDue(conversationId: string): Promise<void> {
		const conv = this.#known.get(conversationId) ?? (await this.#fresh(conversationId));
		if (conv && !this.#inFlight.has(conversationId)) await this.#own(conv, "commit_pending", "due");
	}

	/**
	 * At a start, before anything can bring a group back (#594): each record the core keeps of a group it let go
	 * (forgotten), as a close between the core's forget and the app's own write leaves it, is taken back by the forget's
	 * path (keepForgotten), whose rules place it among the records the engine keeps. Over an older forget's the engine
	 * kept too: the core's is always the newest, as a forget needs the group held and holding it again lets the core's
	 * go (#594's review, M1). Beside them, each mark the core keeps of another group's welcome it refused, written in the
	 * apply that spent the welcome (duvetchat/e2e#66), as a close before the engine's own note leaves it: noted as a
	 * refusal the engine sees is, over a note of its own, as the core's goes only with the group it's about.
	 */
	async takeBack(): Promise<void> {
		const { records, another_groups } = await this.#parts.host.handle<{
			records: KeptForgotten[];
			another_groups: KeptAnother[];
		}>({ cmd: "forgotten" });
		for (const { conversation_id, expected } of records) keepForgotten(this.#parts.store, conversation_id, expected);
		for (const { conversation_id, generation } of another_groups) this.#noteAnother(conversation_id, generation);
	}

	/**
	 * At the start and at each READY: the API's conversations, each one's record made the first time it's seen, the queue
	 * of each with a group, those without one as #groupless says, and the commits whose requests had no answer sent again.
	 */
	async all(): Promise<void> {
		await this.#list();
		for (const conv of [...this.#known.values()]) {
			legacyRecord(this.#parts.store, conv);
			try {
				if (conv.mls) await this.sync(conv.id);
				else await this.#groupless(conv);
			} catch (error) {
				console.error("[e2e] A conversation's group waits for its next turn:", error);
			}
		}
		for (const id of [...this.#inFlight.keys()]) {
			await this.#resend(id).catch((error: unknown) => {
				console.error("[e2e] A commit waits for its answer again:", error);
			});
		}
	}

	/**
	 * The person opened the conversation (PLAN-E2E-CLIENTES.md, «Entrar a un grupo»): without a group, this user makes it
	 * where they may (any member before the cutover, either member of a DM, a group's owner); the others wait for its
	 * owner. With one, its turn.
	 */
	async open(conversationId: string): Promise<void> {
		let conv = this.#known.get(conversationId) ?? null;
		if (!conv?.mls) conv = await this.#fresh(conversationId);
		if (!conv) return;
		if (conv.mls) return this.sync(conv.id);
		if (!mayMake(conv, this.#parts.user)) return this.#groupless(conv);
		if (!this.#inFlight.has(conv.id)) await this.#make(conv);
	}

	/**
	 * The person's restart of the conversation's blocked group, which only its owner (in a DM, either member) makes, with
	 * the members and owner the API has (reset_group). Whom it leaves out, those the core's group holds that the API no
	 * longer lists, the person confirms first (#46's client rule): while `leaving` isn't them, nothing is made, and they're
	 * what this answers. A reset the core refuses (a successor's, without a statement it needs), or whose commit the
	 * API's validator refuses (422, said as the core's refusal, #550), leaves the group blocked, and isn't offered again
	 * before a new entry comes, which may bring what it needs.
	 */
	async restart(conversationId: string, leaving: readonly string[] = []): Promise<string[]> {
		if (this.#inFlight.has(conversationId) || this.#otherSender.has(conversationId)) return [];
		// Whose it is to restart goes by the API's owner now, who may be another since the group was blocked.
		const conv = await this.#fresh(conversationId);
		const held = await this.#group(conversationId);
		if (!conv || !held?.blocked || !mayRestart(conv, this.#parts.user) || this.#restartRefused(conv)) return [];
		const out = leftOut(held, conv);
		if (!sameUsers(out, leaving)) return out;
		let commit: Commit;
		try {
			commit = await restartGroup(this.#parts, conv);
		} catch (error) {
			if (error instanceof CoreError && error.code === "rule_violation") this.#refuseRestart(conv);
			throw error;
		}
		if ((await this.#commit(conv, "restart", commit)) === "invalid") {
			this.#refuseRestart(conv);
			throw new CoreError("rule_violation", "the API refused the restart", { rule: "restart_refused" });
		}
		return [];
	}

	/** A restart refused: Restart is off until a new entry comes, so no tap claims key packages for nothing. */
	#refuseRestart(conv: Conversation) {
		this.#cantRestart.set(conv.id, conv.mls?.last_seq ?? 0);
		this.#set(conv.id, this.#blocked(conv));
	}

	/**
	 * The person's yes to the people its question named, in the generation refused (N-M10): exactly they are the record
	 * from now on, which the founding, and the welcome or join this device goes in by, are held to, and they're
	 * remembered with that generation, so a join made again into it with them asks no more. A yes to another question
	 * than the one now asked is none: a listing that changed asks again, naming its people.
	 */
	async accept(conversationId: string, people: LegacyRecord): Promise<void> {
		const generation = this.#refused.get(conversationId);
		if (generation === undefined) return;
		const asked = this.#states.get(conversationId);
		if (asked?.name !== "members_changed" || !samePeople(asked.people, people)) return;
		const conv = await this.#fresh(conversationId);
		if (!conv) return this.#drop(conversationId);
		keepChosen(this.#parts.store, conversationId, people);
		// The core's record of the group let go goes too, before the comeback held to the yes (#594): a start before that
		// comeback takes back nothing from before the yes. Only here: the API's word never lets it go, as a server that
		// hid the conversation would strip the one copy a lost write of the app's leaves (#594's review, I1). One that
		// fails is logged: the yes stands over it (keepForgotten), and it goes once the group is held.
		await this.#parts.host
			.handle({ cmd: "drop_forgotten", conversation_id: conversationId })
			.catch((error: unknown) => {
				console.error("[e2e] A forgotten group's record waits to go:", error);
			});
		this.#unrefuse(conversationId);
		this.#accepted.set(conversationId, { generation, people });
		this.#set(conversationId, null);
		// No group yet (this device's was refused for its members): it's made now, with the members of today.
		if (!conv.mls) return this.open(conversationId);
		await this.#join(conv);
	}

	/**
	 * The owner's addition of a user (PLAN-E2E-CLIENTES.md, «Qué se manda», its members' row): one commit of exactly that
	 * user, with a key package of each of their devices, to POST …/members, on the group as it is now. The cap holds
	 * before anything is asked. One whose epoch another commit took is made again on top of it; one that went before (its
	 * user a member now, a waiting commit of this device's among them) is done. The member, as the API answered or lists
	 * them.
	 */
	async add(conversationId: string, user: string): Promise<ConversationMember> {
		for (let tries = 1; ; ) {
			const conv = await this.#memberChange(conversationId);
			const member = conv.members.find((m) => m.user_id === user);
			if (member) return member;
			checkAddition(conv, this.#parts.user, user);
			const held = await this.#changeable(conv);
			if (!held) continue;
			const answer: { member?: ConversationMember } = {};
			const made = await addition(this.#parts, conv, user, held);
			const { sent, refusal } = await this.#change(conv, "add", user, made, (c) =>
				this.#parts.api.addMember(conv.id, user, c).then(({ commit, ...added }) => {
					answer.member = added;
					return commit;
				}),
			);
			if (sent === "accepted" && answer.member) return answer.member;
			if (sent !== "lost" || tries++ >= CHANGE_TRIES) throw refusal;
		}
	}

	/** The owner's removal of a member: one commit that takes them out, every device of theirs with them. */
	async remove(conversationId: string, user: string): Promise<void> {
		for (let tries = 1; ; ) {
			const conv = await this.#memberChange(conversationId);
			if (!conv.members.some((m) => m.user_id === user)) return;
			const held = await this.#changeable(conv);
			if (!held) continue;
			const made = await removal(this.#parts, conv, user, held);
			const { sent, refusal } = await this.#change(conv, "remove", user, made, (c) =>
				this.#parts.api.removeMember(conv.id, user, c),
			);
			if (sent === "accepted") return;
			if (sent !== "lost" || tries++ >= CHANGE_TRIES) throw refusal;
		}
	}

	/**
	 * The user leaves the conversation (PLAN-E2E-CLIENTES.md, «Qué se manda», its leave's row): with their statement,
	 * which this device signs on its group as it is now, where it has one; without one where it hasn't. Nobody commits
	 * their own removal: the API proposes it, and a member's commit makes it. A leave sent again after its answer was
	 * lost is a 403, as its user isn't a member any more (step 3's closing review), and the second of two at once from
	 * their devices a 404, as it found no membership left (task 22's review, M2): the list says so, and it's the leave.
	 */
	async leave(conversationId: string): Promise<void> {
		const conv = await this.#fresh(conversationId);
		if (!conv) return this.#drop(conversationId);
		const statement = await this.#statement(conv);
		try {
			await this.#parts.api.leave(conv.id, statement);
		} catch (error) {
			const status = statusOf(error);
			if ((status !== 403 && status !== 404) || (await this.#fresh(conv.id)) !== null) throw error;
		}
		this.#drop(conv.id);
	}

	/**
	 * The user's leave statement of each of these groups, signed as a leave signs it, without leaving: what the account's
	 * deletion carries (api#315), which leaves them all at once. A conversation the user's list doesn't have, or that has
	 * no group there, has none; a group this device isn't in refuses them all.
	 */
	async leaveStatements(conversationIds: readonly string[]): Promise<LeaveStatement[]> {
		await this.#list();
		const signed: LeaveStatement[] = [];
		for (const id of conversationIds) {
			const conv = this.#known.get(id);
			const statement = conv && (await this.#statement(conv));
			if (statement) signed.push({ conversation_id: id, statement });
		}
		return signed;
	}

	/**
	 * The user's statement leaving the conversation's group, none where it has none: of the group's generation and an
	 * epoch it reached, so the queue goes first. The API takes it only from a device in the group as it is now: one out of
	 * it, or on an older generation, says so (task 23's review, M6), and the user leaves from another device of theirs.
	 */
	async #statement(conv: Conversation): Promise<string | undefined> {
		if (!conv.mls) return undefined;
		await this.sync(conv.id);
		const held = await this.#group(conv.id);
		const generation = this.#known.get(conv.id)?.mls?.generation ?? conv.mls.generation;
		if (!held || held.generation < generation) {
			throw new CoreError("not_in_group", "this device isn't in the conversation's group: leave from another one");
		}
		const { statement } = await this.#parts.host.handle<{ statement: string }>({
			...{ cmd: "leave", conversation_id: conv.id },
		});
		return statement;
	}

	/**
	 * As the person opens the conversation (PLAN-E2E-CLIENTES.md, «Quien no tenía dispositivo»), and once the core's
	 * members changed since: its members without a device, told to the core, which notes what this device sends them;
	 * while the group goes on, the conversation says who they are. Nothing without a group here, which the core needs.
	 */
	async checkDevices(conversationId: string): Promise<void> {
		const conv = this.#known.get(conversationId);
		const held = conv?.mls ? await this.#group(conversationId) : null;
		if (!conv || !held) return;
		const from = held.members.map((member) => member.user_id);
		const users = await withoutDevices(this.#parts, conv, held);
		this.#deviceless.set(conv.id, { users, from, joined: joinedUsers(held) });
		const now = this.#states.get(conv.id);
		if (!now || now.name === "no_device") this.#set(conv.id, this.#goingOn(conv.id));
	}

	/**
	 * Whom what goes to the conversation reaches (Task 28's review, I1): the users its group holds on this device, its
	 * members and its leaves', with those the API lists, as a server could list it without someone its group still holds.
	 */
	async people(conversationId: string): Promise<string[]> {
		const held = await this.#group(conversationId);
		const users = new Set(this.members(conversationId));
		for (const { user_id } of [...(held?.members ?? []), ...(held?.devices ?? [])]) users.add(user_id);
		return [...users];
	}

	/** The conversation's members as the API listed them last: none for one it doesn't know. */
	members(conversationId: string): string[] {
		return this.#known.get(conversationId)?.members.map((member) => member.user_id) ?? [];
	}

	/**
	 * The API changed a conversation this device knows (CONVERSATION_UPDATE: its owner, when they left): listed again, and
	 * its turn, so what it says goes by its owner now, a group's making and a blocked group's restart both (#550). One the
	 * user is no longer in is let go.
	 */
	async changed(conversationId: string): Promise<void> {
		if (!this.#known.has(conversationId)) return;
		if (!(await this.#fresh(conversationId))) return this.#drop(conversationId);
		await this.sync(conversationId);
	}

	/** A user's identity changed (IDENTITY_UPDATE): their conversations' members without a device are asked again. */
	async identityChanged(user: string): Promise<void> {
		for (const conv of [...this.#known.values()]) {
			if (!conv.members.some((m) => m.user_id === user)) continue;
			await this.checkDevices(conv.id).catch((error: unknown) => {
				console.error("[e2e] Who has no device waits for the conversation's next open:", error);
			});
		}
	}

	/**
	 * The leaf renewals due (refresh_due, «Lo periódico»): a commit in each conversation it names. One that fails waits
	 * for the next day's; the others go now.
	 */
	async renew(): Promise<void> {
		const { conversations } = await this.#parts.host.handle<{ conversations: string[] }>({ cmd: "refresh_due" });
		for (const id of conversations) {
			try {
				const conv = this.#known.get(id) ?? (await this.#fresh(id));
				if (conv && !this.#inFlight.has(id)) await this.#own(conv, "refresh", "renew");
			} catch (error) {
				console.error("[e2e] A leaf renewal waits for the next day's:", error);
			}
		}
	}

	/**
	 * The conversation's turn (`read`: its queue read even when the core seems to have it all, as after another commit
	 * took an epoch). A turn that fails goes again later, as the conversation's next event would also ask; but one the
	 * API refused as the conversation is gone, or its user out of it, ends there (#gone).
	 */
	async sync(conversationId: string, read = false): Promise<void> {
		const conv = this.#known.get(conversationId) ?? (await this.#fresh(conversationId));
		if (!conv) return this.#drop(conversationId);
		try {
			await this.#sync(conv, read);
		} catch (error) {
			if (await this.#gone(conv.id, error)) return;
			this.#retryLater(conv.id);
			throw error;
		}
		this.#retries.get(conv.id)?.cancel();
		this.#retries.delete(conv.id);
	}

	/**
	 * How far the conversation's queue is applied on this device: none (undefined) before this session's first apply,
	 * null while this device is out of its group.
	 */
	through(conversationId: string): number | null | undefined {
		return this.#through.get(conversationId);
	}

	/**
	 * From which number this device has had a leaf in the conversation's group (its joined_seq), as the API listed it
	 * last, or as its join's commit the API took since says: null without one, or for a conversation it doesn't know.
	 */
	joined(conversationId: string): number | null {
		return this.#known.get(conversationId)?.mls?.joined_seq ?? null;
	}

	/**
	 * A commit of this device's waits for its word in the conversation (encrypt's `pending_commit`), settled now as «Un
	 * commit sin respuesta» says: its bytes go again, or, gone with the app, the queue is read, which settles it.
	 */
	async settle(conversationId: string): Promise<void> {
		if (this.#inFlight.has(conversationId)) await this.#resend(conversationId);
		else await this.sync(conversationId, true);
	}

	#retryLater(id: string) {
		const retry = this.#retries.get(id) ?? { tries: 0, cancel: () => {} };
		retry.cancel();
		const ms = Math.min(RETRY_MOST_MS, RETRY_MS * 2 ** retry.tries++);
		retry.cancel = this.#parts.clock.later(ms, () => this.#soon(() => this.sync(id)));
		this.#retries.set(id, retry);
	}

	/** A conversation without a group: nothing for whoever may make it, else waiting for its owner. */
	#waiting(conv: Conversation): ConversationState | null {
		return mayMake(conv, this.#parts.user) ? null : { name: "wait_owner", owner: conv.owner_id };
	}

	/**
	 * A conversation the API lists without a group: it waits for whoever makes it. What this device's core holds of it
	 * isn't the API's (#553). Where this user may make it, #make deals with it and makes the group again (`make`); anyone
	 * else, and the turn that follows a commit's answer, lets go of a group the core confirmed, so the founding made again
	 * brings this device in. A creation of its own still waiting for its answer is #make's; its row alone waits.
	 */
	async #groupless(conv: Conversation, make = true) {
		this.#set(conv.id, this.#waiting(conv));
		if (this.#inFlight.has(conv.id)) return;
		const held = await this.#holding(conv.id);
		if (!held) return;
		const maker = mayMake(conv, this.#parts.user);
		if (maker && make) return this.#make(conv);
		if (held === "group") await this.#forget(conv.id, !maker);
		else if (maker) this.#set(conv.id, { name: "wait_rejoin" });
	}

	/**
	 * Makes the group of a conversation the API lists without one, with every member's key packages, but only with the
	 * people this device can account for (#founding): any others, and nothing is claimed or made, and the person says
	 * whether to go on with those listed (`accept`). A creation of this device's that the core still holds never reached
	 * the API (its request cut, then the app closed): the core is told no answer came, which drops a creation whole,
	 * before anything is claimed, and the group is made again. Were the old request to land after all, this creation
	 * loses its 409, and the device joins by external commit. Any other group the core holds there the API doesn't (#553:
	 * a founding it answered for and never kept, a group it lost): let go, and made again held to its record, which the
	 * API's listing must have. Its row alone: nothing is made before the API's group passes the epoch it saw.
	 */
	async #make(conv: Conversation) {
		let founding = await this.#founding(conv);
		// Not drawn yet: nothing is made until it is.
		if (!founding) return;
		if (founding === "differs" || !isRecord(conv, founding)) {
			return this.#membersChanged(conv, conv.mls?.generation ?? 0);
		}
		let held = await this.#holding(conv.id);
		if (held === "group") {
			await this.#parts.host
				.handle({ cmd: "commit_result", conversation_id: conv.id, accepted: false })
				.catch((error: unknown) => {
					// Nothing of its own waits there: a group the core confirmed, let go below.
					if (!(error instanceof CoreError && error.code === "not_found")) throw error;
				});
			held = await this.#holding(conv.id);
		}
		if (held === "group" && (await this.#forget(conv.id, true)) === "forgotten") {
			founding = legacyRecord(this.#parts.store, conv) ?? founding;
			if (!isRecord(conv, founding)) return this.#membersChanged(conv, 0);
			held = null;
		}
		// Its row alone (it left, was taken out, or the API refused its external commit): create_group is `exists` until
		// the API's group, which another member makes, passes the epoch it saw.
		if (held === "row") return this.#set(conv.id, { name: "wait_rejoin" });
		let commit: Commit;
		try {
			commit = await makeGroup(this.#parts, conv, this.#sender, founding);
		} catch (error) {
			// Members other than the record's: the person says whether to go on.
			if (error instanceof CoreError && error.rule === "member_list_mismatch") {
				return this.#membersChanged(conv, conv.mls?.generation ?? 0);
			}
			throw error;
		}
		await this.#commit(conv, "make", commit);
	}

	/**
	 * Whom this device founds the conversation's group with (#574): those it can account for, never the API's word alone
	 * on who they are or the kind, which gives their order only. The person's own record (their picks, of the kind they
	 * asked for, as they made it here); else the conversation as its page draws it, which the person sees, read again
	 * when it differs from the API's, and whose people a record made from a listing (a conversation from before the
	 * cutover, as first listed) must be too, or it `differs` (N-M1). Null while it isn't drawn.
	 */
	async #founding(conv: Conversation): Promise<LegacyRecord | "differs" | null> {
		const { store } = this.#parts;
		const record = legacyRecord(store, conv);
		if (record && recordMade(store, conv.id)) return record;
		let drawn = await this.#parts.shown(conv.id, false);
		if (drawn && !isRecord(conv, peopleOf(drawn))) drawn = await this.#parts.shown(conv.id, true);
		if (!drawn) return null;
		// One made from a listing (from before the cutover) holds the people the page draws too, never more (N-M1).
		if (record && !isRecord(drawn, record)) return "differs";
		return peopleOf(drawn);
	}

	/**
	 * The entries heard, in order; the queue when they don't follow on what the core has (a gap, an entry without its
	 * data, a number the API gave past them), when a commit of its own waits for the queue's word, or when asked; then
	 * what the group is now. A conversation known without a group is listed again: an event says it has one now.
	 */
	async #sync(given: Conversation, read: boolean) {
		const conv = given.mls ? given : await this.#fresh(given.id);
		if (!conv) return this.#drop(given.id);
		const { id, mls } = conv;
		// Without a group on the API: after a commit's answer too, so a founding it never kept is let go at once.
		if (!mls) return this.#groupless(conv, false);
		// A commit of this device's waits for its answer: what's heard waits for it too.
		if (this.#inFlight.has(id)) return;
		const heard = [...(this.#heard.get(id)?.values() ?? [])].sort((a, b) => a.seq - b.seq);
		this.#heard.delete(id);
		let at = await this.#applyAll(conv, heard.filter(hasData));
		const from = at.gap !== null ? at.gap - 1 : at.through;
		const behind =
			read ||
			at.gap !== null ||
			heard.some((entry) => !hasData(entry)) ||
			this.#settling.has(id) ||
			mls.last_seq > (at.through ?? 0);
		// Out of the group (no number to read from), #after reads its welcome or joins; so it does once another group's
		// welcome came (#553), whose own the device lets go.
		const whole = behind && from !== null && !this.#another.has(id);
		if (whole) {
			const done = await this.#readQueue(conv, from);
			// The queue doesn't go back that far (410): this device joins again, its database as it is (13).
			if (done === "expired") return this.#join(conv);
			at = done;
			await this.#settle(id);
		}
		await this.#after(conv, at, whole);
	}

	/** Applies entries in order, 50 an apply (once with none, which says where the core is). */
	async #applyAll(conv: Conversation, entries: MlsEntry[]): Promise<Where> {
		let at: Where = { through: null, gap: null, due: false };
		let told = false;
		for (let start = 0; ; ) {
			const chunk = entries.slice(start, start + APPLY_MOST);
			let applied: Applied;
			try {
				applied = await this.#apply(conv, chunk);
			} catch (error) {
				if (!(error instanceof CoreError)) throw error;
				if (error.code === "gap") return { ...at, gap: error.from ?? null };
				if (error.code !== "pending_commit" || told) throw error;
				// A commit of this device's whose bytes went with the app (none is in flight here): the core is told no
				// answer came, and the queue settles it. Unless the core dropped it with its group (a creation, an external
				// commit, a reset), it stays staged until then, or until it's said to be refused.
				const { epoch } = await this.#parts.host.handle<{ epoch: number | null }>({
					...{ cmd: "commit_result", conversation_id: conv.id, accepted: false },
				});
				if (epoch !== null) this.#settling.add(conv.id);
				told = true;
				continue;
			}
			at = { through: applied.applied_through, gap: null, due: applied.commit_due };
			start += APPLY_MOST;
			// Another group's welcome (#553): nothing more of the API's goes to the device's own.
			if (start >= entries.length || this.#another.has(conv.id)) return at;
		}
	}

	/**
	 * One apply, the users it asks for observed first, the welcomes of a conversation with a record held to it (their
	 * `expected`, which only this device sets: one an entry came with is the API's, and goes, #575 M1); what its
	 * results say is noted.
	 */
	async #apply(conv: Conversation, entries: MlsEntry[]): Promise<Applied> {
		const record = legacyRecord(this.#parts.store, conv);
		const given = entries.map((entry) => {
			const own = withoutExpected(entry);
			return record && own.kind === "welcome" ? { ...own, expected: record } : own;
		});
		const applied = await withIdentities(this.#parts, () =>
			this.#parts.host.handle<Applied>({
				...{ cmd: "apply", conversation_id: conv.id, entries: given, external_sender: this.#sender },
			}),
		);
		const deleted = new Set(entries.filter((entry) => entry.deleted).map((entry) => entry.seq));
		for (const kind of failedKinds(applied.results, deleted)) this.#failures.note(kind);
		const message = ({ kind, result }: EntryResult) => MESSAGE_KINDS.has(kind) && CHANGES.has(result);
		const ids = new Map(entries.map((entry) => [entry.seq, entry.message_id]));
		const touched = applied.results.filter(message).flatMap(({ seq }) => ids.get(seq) ?? []);
		// A tombstone applied, or a message the queue serves as deleted: its files go too (task 18's review, M4).
		const gone = applied.results
			.filter(({ kind, result, seq }) => (kind === "delete" && CHANGES.has(result)) || deleted.has(seq))
			.flatMap(({ seq }) => ids.get(seq) ?? []);
		const moved = this.#through.get(conv.id) !== applied.applied_through;
		this.#through.set(conv.id, applied.applied_through);
		if (touched.length || moved || gone.length) {
			this.#messagesChanged(conv.id, touched, applied.applied_through, gone);
		}
		const generations = new Map(entries.map((entry) => [entry.seq, entry.generation]));
		for (const { kind, result, rule, seq } of applied.results) {
			const refused = kind === "welcome" && result === "rejected";
			if (refused && rule === "external_sender_mismatch") this.#otherSender.add(conv.id);
			// The API's group at this generation isn't the one this device holds (#553).
			if (refused && rule === "another_group") {
				this.#noteAnother(conv.id, generations.get(seq) ?? conv.mls?.generation ?? 0);
			}
			if (refused && MEMBERS_REFUSED.has(rule ?? "")) {
				this.#refuse(conv.id, generations.get(seq) ?? conv.mls?.generation ?? 0);
			}
			// A commit of its epoch, its own or another's: a commit of this device's whose bytes went is settled.
			if (kind === "commit" && result !== "ignored") this.#settling.delete(conv.id);
			if (result === "removed") this.#removed.add(conv.id);
		}
		// Members who had no device have one now: what this device noted for them goes (deviceless.ts).
		if (applied.catch_up_due?.length) this.#catchUps.due(conv.id, applied.catch_up_due);
		return applied;
	}

	/** The queue after `after`, to its end, each page applied as it comes: where the core then is. */
	async #readQueue(conv: Conversation, after: number): Promise<Where | "expired"> {
		for (let from = after; ; ) {
			let page: QueuePage;
			try {
				page = await this.#parts.api.queue(conv.id, from);
			} catch (error) {
				if (statusOf(error) === 410) return "expired";
				throw error;
			}
			if (conv.mls) {
				const { generation, epoch, last_seq, floor_seq } = page;
				Object.assign(conv.mls, { generation, epoch, last_seq, floor_seq });
			}
			const at = await this.#applyAll(conv, page.entries);
			if (this.#another.has(conv.id)) return at;
			if (at.gap !== null) {
				// The core needs what comes before this page: from there, as long as that's before where this read began.
				if (at.gap - 1 >= from) throw new Error(`the queue of ${conv.id} skips entry ${at.gap}`);
				from = at.gap - 1;
				continue;
			}
			const last = page.entries.at(-1)?.seq;
			if (last === undefined || last >= page.last_seq) return at;
			// A page that doesn't go past where this read was would come again as it is, for good: the turn ends, as for
			// a gap that doesn't move, and goes again later.
			if (!(last > from)) throw new Error(`the queue of ${conv.id} doesn't go past entry ${from}`);
			from = last;
		}
	}

	/**
	 * A commit of this device's whose bytes went with the app (Ruling 25): with the queue read whole and a minute past the
	 * start, the API doesn't have it, and the core is told it was refused, so it's dropped. Never before, nor with the
	 * queue behind (Review Focus 11).
	 */
	async #settle(id: string) {
		if (!this.#settling.has(id) || !this.#settled) return;
		await this.#parts.host
			.handle({ cmd: "commit_result", conversation_id: id, accepted: false, invalid: true })
			.catch((error: unknown) => {
				// Nothing left to drop: the queue settled it after all.
				if (!(error instanceof CoreError && error.code === "not_found")) throw error;
			});
		// Only once the core took it: a call that failed says it again at the conversation's next turn.
		this.#settling.delete(id);
	}

	/**
	 * What the core holds of the conversation's group: the group, its row alone (it left, was taken out, or the API
	 * refused its external commit: `not_found` `membership`), or nothing.
	 */
	async #holding(id: string): Promise<"group" | "row" | null> {
		try {
			await this.#parts.host.handle({ cmd: "group", conversation_id: id });
			return "group";
		} catch (error) {
			if (!(error instanceof CoreError && error.code === "not_found")) throw error;
			return error.what === "membership" ? "row" : null;
		}
	}

	/**
	 * Lets go of the group the core holds of a conversation whose API holds none, or another one at its generation (#553:
	 * forget_group), its block too, and keeps its record (keepForgotten), which whatever brings the group back is held
	 * to. What waited to be sent there goes stale, for the sends to make again. A commit of this device's kept there
	 * (staged after a refusal, or its bytes gone with the app) never entered a group the API doesn't hold: `drop` tells
	 * the core so, which drops it; without it, nothing goes while one waits. Whether the group went (`forgotten`), the
	 * core held nothing to let go (`nothing`: no group, or its row alone, which waits for the API's group to pass its
	 * epoch), or a commit of its own still waits there (`waits`).
	 */
	async #forget(id: string, drop: boolean): Promise<"forgotten" | "nothing" | "waits"> {
		const { host } = this.#parts;
		const forget = () => host.handle<Forgotten>({ cmd: "forget_group", conversation_id: id });
		let forgotten: Forgotten;
		try {
			forgotten = await forget().catch(async (error: unknown) => {
				if (!drop || !(error instanceof CoreError && error.code === "pending_commit")) throw error;
				await host.handle({ cmd: "commit_result", conversation_id: id, accepted: false, invalid: true });
				return forget();
			});
		} catch (error) {
			if (error instanceof CoreError && error.code === "not_found") return "nothing";
			if (error instanceof CoreError && error.code === "pending_commit") return "waits";
			throw error;
		}
		this.#settling.delete(id);
		this.#noteAnother(id, null);
		keepForgotten(this.#parts.store, id, forgotten.expected);
		this.#forgot(id);
		return "forgotten";
	}

	/** The group as the core holds it, or null without one. */
	async #group(id: string): Promise<Held | null> {
		try {
			return await this.#parts.host.handle<Held>({ cmd: "group", conversation_id: id });
		} catch (error) {
			if (error instanceof CoreError && error.code === "not_found") return null;
			throw error;
		}
	}

	/**
	 * What the group is once the entries are in (`read`: the queue was read to its end in this turn). In the API's group
	 * (its generation): blocked, or going on, with a due commit made after a random wait. Out of it, after a removal, a
	 * new list says whether its user is still in the conversation, and one that isn't is let go. With the user a member:
	 * its welcome read from the queue, where it follows the commit that made it (a restart's, an addition's), from where
	 * the core is, or, for a core that never counted the queue, from where its leaf began; but not after an external
	 * commit of its lost, by when that welcome is stale. Else an external commit.
	 */
	async #after(given: Conversation, at: Where, read: boolean): Promise<void> {
		// Another member's group at this device's generation (#553): its own goes, and it comes in by an external commit,
		// held to the record, as the welcome its key package opened is spent. The note goes once the forget is done or
		// there was nothing to forget; a forget that throws leaves it for the turn's retry (#584). It's of the group
		// held at the welcome's generation: one taken since (a restart's welcome in the same read), or none, is nothing
		// to let go.
		const note = this.#another.get(given.id);
		if (note !== undefined) {
			if ((await this.#group(given.id))?.generation !== note) this.#noteAnother(given.id, null);
			else if ((await this.#forget(given.id, true)) === "forgotten") return this.#join(given);
		}
		let conv = given;
		const held = await this.#group(conv.id);
		if (held) this.#behind(conv.id, held.generation);
		if (held && held.generation >= (conv.mls?.generation ?? 0)) {
			for (const kept of [this.#otherSender, this.#removed]) kept.delete(conv.id);
			this.#joinsLost.delete(conv.id);
			// In its group: one the person made here changes by the group's own rules from here on (#574).
			forgetRecord(this.#parts.store, conv.id);
			if (!held.blocked) {
				await this.#devicesAgain(conv.id, held);
				const others = await this.#othersIn(conv.id, held, at.due);
				// The page may draw an addition or a removal before its commit reached this device: the queue is read
				// whole, and only then is a difference said (N-M9).
				if (others && !read && !this.#rereading.has(conv.id)) return this.#reread(conv);
				this.#set(conv.id, others ?? this.#goingOn(conv.id));
				if (at.due) this.#dueLater(conv.id);
				return;
			}
			// Blocked: who may restart it goes by the API's owner as it is now (one who left handed it on), listed again.
			const listed = await this.#fresh(conv.id);
			if (!listed) return this.#drop(conv.id);
			return this.#set(conv.id, this.#blocked(listed));
		}
		if (this.#removed.has(conv.id)) {
			const listed = await this.#fresh(conv.id);
			this.#removed.delete(conv.id);
			if (!listed) return this.#drop(conv.id);
			conv = listed;
		}
		const { id, mls } = conv;
		if (!mls || !conv.members.some((member) => member.user_id === this.#parts.user)) return;
		const refused = this.#otherSender.has(id) || this.#refused.has(id);
		const leaf = this.#joinsLost.has(id) || mls.joined_seq === null ? null : mls.joined_seq - 1;
		const from = read || refused ? null : (at.through ?? leaf);
		if (from !== null) {
			const done = await this.#readQueue(conv, from);
			const now = done === "expired" ? null : await this.#group(id);
			if (done !== "expired" && now && now.generation >= mls.generation) return this.#after(conv, done, true);
		}
		await this.#join(conv);
	}

	#blocked(conv: Conversation): ConversationState {
		const mine = mayRestart(conv, this.#parts.user);
		const restart =
			this.#otherSender.has(conv.id) || (mine && this.#restartRefused(conv)) ? "none" : mine ? "mine" : "owner";
		return { name: "blocked", restart, owner: conv.type === 2 ? conv.owner_id : null };
	}

	/** Whether the core refused this user's restart of it with the queue as it is still: no entry since. */
	#restartRefused(conv: Conversation): boolean {
		const at = this.#cantRestart.get(conv.id);
		return at !== undefined && (conv.mls?.last_seq ?? 0) <= at;
	}

	/**
	 * Whom the group holds that the conversation doesn't show (#574): its core's users, when it holds a user, a kind or
	 * an owner the conversation as the person sees it doesn't, drawn again from a new listing first, as an addition or a
	 * new owner may be newer than the list the page read. One the page draws not at all differs (N-C1): a listing that
	 * leaves it out shows the person nobody, and never stands for what they see. A member who left and waits for their
	 * removal (`due`) isn't said: what goes there next commits that removal first (encrypt's pending_proposals), and is
	 * held to the conversation once it's in.
	 */
	async #othersIn(id: string, held: Held, due: boolean, carried?: Drawn | null): Promise<ConversationState | null> {
		if (due) return null;
		const users = { name: "other_members" as const, users: held.members.map((member) => member.user_id) };
		// Another tab's, where the person wrote (N-I2): the group holds nobody beyond it either.
		if (carried !== undefined && (!carried || heldBeyond(held, carried, this.#parts.user))) return users;
		const drawn = await this.#parts.shown(id, false);
		if (drawn && !heldBeyond(held, drawn, this.#parts.user)) return null;
		const again = await this.#parts.shown(id, true);
		if (again && !heldBeyond(held, again, this.#parts.user)) return null;
		return users;
	}

	/**
	 * Before anything more goes to the conversation (#574): whether its core's group holds a user, a kind or an owner the
	 * conversation as its page draws it doesn't, or the page doesn't draw it (N-C1), which the conversation then says
	 * (`other_members`). The core's group and the page's drawing alone, never the engine's listing, which may leave the
	 * conversation out. Never waived for a removal that waits: one that's due is committed here, as a member's device
	 * would, after the read (Android's rule), and what's sent is made only once it's committed (the core's
	 * ready_to_send). False without a group. A look before bytes are made, never after them (R-C1): its read and its
	 * commit can move the group, after which `differs` is the one comparison.
	 */
	async holdsOthers(conversationId: string, carried?: Drawn | null): Promise<boolean> {
		let held = await this.#group(conversationId);
		if (!held) return false;
		let others = await this.#othersIn(conversationId, held, false, carried);
		// What differs may be a commit the queue has that this device hasn't read (N-M9), or a removal that's due: read
		// whole, the due commit made, then held again.
		if (others) {
			await this.sync(conversationId, true);
			await this.commitDue(conversationId);
			held = await this.#group(conversationId);
			others = held && (await this.#othersIn(conversationId, held, false, carried));
		}
		return this.#say(conversationId, others);
	}

	/**
	 * After bytes are made (R-C1): holdsOthers' comparison, of the group as the core holds it, which the bytes are of,
	 * with no read of the queue, which could move it. Whom it holds that the conversation doesn't show is said.
	 */
	async differs(conversationId: string, carried?: Drawn | null): Promise<boolean> {
		const held = await this.#group(conversationId);
		return this.#say(conversationId, held && (await this.#othersIn(conversationId, held, false, carried)));
	}

	/** The generation and epoch of the conversation's group as the core holds it: null without one. */
	async epochOf(conversationId: string): Promise<{ generation: number; epoch: number } | null> {
		const held = await this.#group(conversationId);
		return held && { generation: held.generation, epoch: held.epoch };
	}

	/** Whom the group holds that the conversation doesn't show, said, or no longer: whether there's anyone. */
	#say(id: string, others: ConversationState | null): boolean {
		if (others) this.#set(id, others);
		else if (this.#states.get(id)?.name === "other_members") this.#set(id, this.#goingOn(id));
		return others !== null;
	}

	/** A conversation's queue read whole once more before its group is said to differ (N-M9), once at a time. */
	async #reread(conv: Conversation) {
		this.#rereading.add(conv.id);
		try {
			await this.#sync(conv, true);
		} finally {
			this.#rereading.delete(conv.id);
		}
	}

	/** What a conversation whose group goes on says: who in it has no device yet, or nothing. */
	#goingOn(id: string): ConversationState | null {
		const users = this.#deviceless.get(id)?.users ?? [];
		return users.length ? { name: "no_device", users } : null;
	}

	/**
	 * Who has no device, asked again in a conversation where it was asked, once the core's members are others than it
	 * was worked out from, or those of them with a device in the group: an addition or a removal, a member's first device
	 * in or last one out (#537), this device's or another's, with the API's members listed again. One that fails is
	 * logged, and goes again at the conversation's next turn.
	 */
	async #devicesAgain(id: string, held: Held) {
		const told = this.#deviceless.get(id);
		const members = held.members.map((member) => member.user_id);
		if (!told || (sameUsers(told.from, members) && sameUsers(told.joined, joinedUsers(held)))) return;
		await this.#fresh(id)
			.then(() => this.checkDevices(id))
			.catch((error: unknown) => {
				console.error("[e2e] Who has no device waits for the conversation's next turn:", error);
			});
	}

	/** Its members aren't those this device would go in with, in that generation: the person says whether to go on (`accept`). */
	#membersChanged(conv: Conversation, generation: number) {
		this.#refuse(conv.id, generation);
		this.#set(conv.id, { name: "members_changed", people: peopleOf(conv) });
	}

	/** A generation this device joins only on its person's yes, kept in the record too (the latest, of two refused). */
	#refuse(id: string, generation: number) {
		this.#refused.set(id, Math.max(generation, this.#refused.get(id) ?? 0));
		this.#keepRefusals();
	}

	#unrefuse(id: string) {
		if (this.#refused.delete(id)) this.#keepRefusals();
	}

	/**
	 * The core holds `generation`: a generation refused, or one a yes was for, that it reached or passed is behind it,
	 * whatever the API lists.
	 */
	#behind(id: string, generation: number) {
		const refusedAt = this.#refused.get(id);
		if (refusedAt !== undefined && generation >= refusedAt) this.#unrefuse(id);
		const yes = this.#accepted.get(id);
		if (yes && generation >= yes.generation) this.#accepted.delete(id);
	}

	#keepRefusals() {
		this.#parts.store.write(REFUSED_GENERATIONS, this.#refused.size ? Object.fromEntries(this.#refused) : null);
	}

	/**
	 * Another group's welcome to `generation` came in the conversation, or its note goes (null): in the record too
	 * (#584).
	 */
	#noteAnother(id: string, generation: number | null) {
		if ((this.#another.get(id) ?? null) === generation) return;
		if (generation === null) this.#another.delete(id);
		else this.#another.set(id, generation);
		this.#keepAnother();
	}

	#keepAnother() {
		this.#parts.store.write(ANOTHER_GROUPS, this.#another.size ? Object.fromEntries(this.#another) : null);
	}

	/**
	 * Whether this device would join, without a welcome, a generation newer than the one its core holds, with members
	 * (or a group's owner) other than those it holds: a restart it never saw, its welcome kept from it or past the queue's
	 * floor. Its core judged none of it, so it goes in only on its person's yes, as after a welcome it refused (#46's
	 * client rule), unless that yes was to these members. The members are the API's as it lists them now: the
	 * conversation as this device last read it may be from before a change (task 23's review, item 11).
	 */
	async #newerWithOthers(conv: Conversation, generation: number): Promise<Conversation | null> {
		const held = await this.#group(conv.id);
		if (!held || held.generation >= generation) return null;
		const listed = await this.#fresh(conv.id);
		if (!listed) return null;
		const yes = this.#accepted.get(conv.id);
		if (yes?.generation === generation && isRecord(listed, yes.people)) return null;
		return sameMembers(held, listed) ? null : listed;
	}

	/** A conversation whose members the user may change, as the API lists it now: one they aren't in is refused. */
	async #memberChange(id: string): Promise<Conversation> {
		const conv = await this.#fresh(id);
		if (!conv) throw new CoreError("not_found", "the user isn't in this conversation", { what: "conversation" });
		return conv;
	}

	/**
	 * The group a change of its members goes on, as it is now: made here where it has none, its queue applied. A commit of
	 * this device's still waiting there is sent again first, which one left unanswered refuses: once it went, none, as
	 * the members may be others now (task 22's review, M1), which the change reads again.
	 */
	async #changeable(conv: Conversation): Promise<Held | null> {
		if (this.#inFlight.has(conv.id)) {
			await this.#resend(conv.id);
			if (this.#inFlight.has(conv.id)) throw unanswered();
			return null;
		}
		await this.current(conv.id);
		const held = await this.#group(conv.id);
		if (!held) throw new CoreError("blocked", "this device holds no group here");
		return held;
	}

	/**
	 * A members route's commit, of `user`'s addition or removal, sent as every commit is (#commit): what came of it, and
	 * what the API refused it with.
	 */
	async #change(
		conv: Conversation,
		purpose: "add" | "remove",
		user: string,
		commit: Commit,
		send: (commit: Commit) => Promise<CommitTaken>,
	): Promise<{ sent: Sent; refusal: unknown }> {
		let refusal: unknown = null;
		const route = async (bytes: Commit) => {
			try {
				return await send(bytes);
			} catch (error) {
				refusal = error;
				throw error;
			}
		};
		const sent = await this.#commit(conv, purpose, commit, route, user);
		return { sent, refusal: sent === "unanswered" ? unanswered() : refusal };
	}

	/**
	 * This device into the group by an external commit, the identities the core asks for observed first (joinGroup):
	 * refused for a rule, the members are observed and it's tried once more. Still refused, the conversation says why:
	 * members other than its record's, another external sender, a blocked group; or else this device waits for another
	 * member's commit (after it started over, the removal of its old devices) and tries again with each one
	 * (`wait_rejoin`). A generation it refused, or a newer one than its core holds with other members, waits for the
	 * person's yes: judged by the group info the join would go in with, which the API serves first (task 22's review, I3).
	 */
	async #join(conv: Conversation) {
		const { id } = conv;
		if (this.#otherSender.has(id)) return this.#set(id, this.#blocked(conv));
		if (this.#refused.has(id)) return this.#set(id, { name: "members_changed", people: peopleOf(conv) });
		if (this.#inFlight.has(id)) return;
		// Its count starts over for the next event, still marked as lost.
		if ((this.#joinsLost.get(id) ?? 0) >= JOINS_LOST_MOST) return void this.#joinsLost.set(id, 0);
		this.#settling.delete(id);
		let info: ServedGroupInfo;
		try {
			info = await this.#parts.api.groupInfo(id);
		} catch (error) {
			// No group to join yet (its 404), or the conversation or its user gone (#gone).
			const status = statusOf(error);
			if (status !== 403 && status !== 404) throw error;
			await this.#gone(id, error);
			return;
		}
		const newer = await this.#newerWithOthers(conv, info.generation);
		if (newer) return this.#membersChanged(newer, info.generation);
		const join = () => joinGroup(this.#parts, conv, info, this.#sender, legacyRecord(this.#parts.store, conv));
		let commit: Commit;
		try {
			commit = await join().catch(async (error: unknown) => {
				if (!(error instanceof CoreError && error.code === "rule_violation") || FINAL_RULES.has(error.rule ?? "")) {
					throw error;
				}
				await observeUsers(
					this.#parts,
					conv.members.map((member) => member.user_id),
				);
				return join();
			});
		} catch (error) {
			// A commit of its own still waits for its word.
			if (error instanceof CoreError && error.code === "pending_commit") return;
			// No group to join yet (the group info's 404), or the conversation or its user gone (#gone).
			const status = statusOf(error);
			if (status === 403 || status === 404) {
				await this.#gone(id, error);
				return;
			}
			if (!(error instanceof CoreError && error.code === "rule_violation")) throw error;
			// A group info behind the epoch its row saw (#553): it waits for another member's commit to pass it.
			if (error.rule === "stale_group_info") {
				if ((await this.#holding(id)) === "row") this.#set(id, { name: "wait_rejoin" });
				return;
			}
			if (error.rule === "member_list_mismatch") return this.#membersChanged(conv, info.generation);
			if (error.rule === "external_sender_mismatch") this.#otherSender.add(id);
			const final = error.rule === "external_sender_mismatch" || error.rule === "group_blocked";
			return this.#set(id, final ? this.#blocked(conv) : { name: "wait_rejoin" });
		}
		await this.#commit(conv, "join", commit);
	}

	/** A commit of this device's own on the group it holds (commit_pending, refresh), sent: none when there's nothing. */
	async #own(conv: Conversation, cmd: "commit_pending" | "refresh", purpose: Purpose) {
		const held = await this.#group(conv.id);
		if (!held || held.blocked) return;
		let made: { commit: string; group_info: string };
		try {
			made = await withIdentities(this.#parts, () =>
				this.#parts.host.handle<{ commit: string; group_info: string }>({ cmd, conversation_id: conv.id }),
			);
		} catch (error) {
			// Nothing to commit (another member did it, or it was a false alarm), or a commit of its own still waits.
			if (error instanceof CoreError && (error.code === "not_found" || error.code === "pending_commit")) return;
			throw error;
		}
		await this.#commit(conv, purpose, { generation: held.generation, epoch: held.epoch, ...made });
	}

	/** A due commit (apply's commit_due), after a random wait of up to 5 s: whoever loses the race finds it done. */
	#dueLater(id: string) {
		if (this.#due.has(id)) return;
		const wait = Math.random() * DUE_WAIT_MS;
		this.#due.set(
			id,
			this.#parts.clock.later(wait, () => {
				this.#due.delete(id);
				this.#soon(async () => {
					const conv = this.#known.get(id);
					if (conv && !this.#inFlight.has(id)) await this.#own(conv, "commit_pending", "due");
				});
			}),
		);
	}

	/**
	 * A commit of this device's to the API, its bytes kept until an answer comes: without one, the same bytes go again
	 * later and at each READY. Answered, the conversation's turn follows, reading the queue when the API didn't take it
	 * (another commit took the epoch, or it refused the request), and a renewal another commit beat is made again on top
	 * of it, once.
	 */
	async #commit(
		conv: Conversation,
		purpose: Purpose,
		commit: Commit,
		send?: (commit: Commit) => Promise<CommitTaken>,
		user?: string,
	): Promise<Sent> {
		const { id } = conv;
		const flight = this.#inFlight.get(id) ?? { purpose, commit, tries: 0, cancel: null, send, user };
		this.#inFlight.set(id, flight);
		// The API's answer once it takes the commit: its number.
		const answer: { taken?: CommitTaken } = {};
		const request = async () => {
			answer.taken = await (flight.send ? flight.send(flight.commit) : this.#parts.api.commit(id, flight.commit));
			return answer.taken;
		};
		let sent: Sent;
		try {
			sent = await sendCommit(this.#parts.host, id, request);
		} catch (error) {
			this.#resendLater(id, flight);
			throw error;
		}
		if (sent === "unanswered") {
			this.#resendLater(id, flight);
			return sent;
		}
		this.#inFlight.delete(id);
		if (sent === "invalid") {
			// The validator refused it: it never entered, and nothing changed. An external commit so refused waits for the
			// conversation's next commit, as one the core refused would.
			console.warn(`[e2e] The API refused a commit of this device's (${flight.purpose}).`);
			if (flight.purpose === "join") this.#set(id, { name: "wait_rejoin" });
			return sent;
		}
		if (flight.purpose === "join") {
			if (sent !== "accepted") this.#joinsLost.set(id, (this.#joinsLost.get(id) ?? 0) + 1);
			else {
				this.#joinsLost.delete(id);
				// The API makes its external commit's number where this device's leaf has been in the group from (its
				// joined_seq): the views have it now, before a listing says it (#643).
				if (answer.taken) this.#joinedFrom(id, answer.taken.seq);
			}
		}
		// A member's commit the API refused, but not for its epoch: the core keeps it staged, and it blocks this device's
		// commits there until settled. The queue brings it back if an earlier send of it entered; if not, with the queue
		// read whole a minute past the start, the API doesn't have it (Ruling 25, «Un commit sin respuesta»).
		if (sent === "refused" && MEMBER_COMMITS.has(flight.purpose)) this.#settling.add(id);
		await this.sync(id, sent !== "accepted");
		// A refused one may have entered by an earlier send of its bytes, which the queue says: only one another commit
		// beat is surely to make again.
		if (sent === "lost" && flight.purpose === "renew") {
			const now = this.#known.get(id);
			if (now && !this.#inFlight.has(id)) await this.#own(now, "refresh", "renew_again");
		}
		return sent;
	}

	#resendLater(id: string, flight: InFlight) {
		flight.cancel?.();
		const ms = Math.min(RETRY_MOST_MS, RETRY_MS * 2 ** flight.tries++);
		flight.cancel = this.#parts.clock.later(ms, () => {
			flight.cancel = null;
			this.#soon(() => this.#resend(id));
		});
	}

	/**
	 * A commit whose answer didn't come, sent again with its bytes; let go with a conversation the API no longer lists.
	 * An addition or a removal another commit beat meanwhile is made again on top of it (task 22's review, I1), as the
	 * person was told it would go: what fails then is logged, as the person's tap was already answered.
	 */
	async #resend(id: string) {
		const flight = this.#inFlight.get(id);
		const conv = this.#known.get(id);
		if (!flight) return;
		if (!conv) return this.#drop(id);
		flight.cancel?.();
		flight.cancel = null;
		const sent = await this.#commit(conv, flight.purpose, flight.commit, flight.send, flight.user);
		const { purpose, user } = flight;
		if (sent !== "lost" || !user || (purpose !== "add" && purpose !== "remove")) return;
		await (purpose === "add" ? this.add(id, user) : this.remove(id, user)).catch((error: unknown) => {
			console.error("[e2e] A change of the members that another commit beat wasn't made again:", error);
		});
	}

	/**
	 * The API's conversations, which this device knows from now on; the states of those it's no longer in go. One whose
	 * group this device has been in from another number than before has its rows read again by the views (#643).
	 */
	async #list() {
		const listed = await this.#parts.api.conversations();
		const joined = new Map([...this.#known].map(([id, conv]) => [id, conv.mls?.joined_seq ?? null]));
		this.#known.clear();
		for (const conv of listed) this.#known.set(conv.id, conv);
		for (const id of [...this.#states.keys()]) if (!this.#known.has(id)) this.#set(id, null);
		for (const { id, mls } of listed) {
			if ((mls?.joined_seq ?? null) !== (joined.get(id) ?? null)) this.#messagesChanged(id);
		}
	}

	/** This device's leaf has been in the conversation's group from `seq`, its joined_seq now: the views read its rows
	 * again. */
	#joinedFrom(id: string, seq: number) {
		const mls = this.#known.get(id)?.mls;
		if (!mls || mls.joined_seq === seq) return;
		mls.joined_seq = seq;
		this.#messagesChanged(id);
	}

	/** The conversation as the API lists it now: null for one the user isn't in. */
	async #fresh(id: string): Promise<Conversation | null> {
		await this.#list();
		return this.#known.get(id) ?? null;
	}

	/**
	 * Whether the API refused a request as the conversation is gone or its user out of it (a 403 or a 404 of its routes,
	 * as when a removal came, or the conversation was deleted): listed again, one gone is let go (#drop). A list that
	 * fails proves nothing.
	 */
	async #gone(id: string, error: unknown): Promise<boolean> {
		const status = statusOf(error);
		if (status !== 403 && status !== 404) return false;
		const listed = await this.#fresh(id).catch(() => undefined);
		if (listed !== null) return false;
		this.#drop(id);
		return true;
	}

	/**
	 * A conversation this device is no longer in: nothing waits for it, its retries and its commits' with it. Its records
	 * stay, this device's and the core's of a forgotten group: the API's word lets neither go (#594's review, I1).
	 */
	#drop(id: string) {
		this.#retries.get(id)?.cancel();
		this.#inFlight.get(id)?.cancel?.();
		this.#due.get(id)?.();
		for (const kept of [this.#retries, this.#inFlight, this.#due, this.#heard, this.#joinsLost, this.#through]) {
			kept.delete(id);
		}
		for (const kept of [this.#settling, this.#removed, this.#otherSender]) kept.delete(id);
		this.#noteAnother(id, null);
		this.#cantRestart.delete(id);
		this.#unrefuse(id);
		this.#accepted.delete(id);
		this.#deviceless.delete(id);
		this.#catchUps.forget(id);
		this.#dropped(id);
		this.#set(id, null);
	}

	#set(id: string, state: ConversationState | null) {
		if (same(this.#states.get(id) ?? null, state)) return;
		if (state) this.#states.set(id, state);
		else this.#states.delete(id);
		this.#changed(id, state);
	}
}
