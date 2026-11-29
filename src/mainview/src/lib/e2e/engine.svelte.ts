// The app's encryption engine (PLAN-E2E-CLIENTES.md, «El motor»): one for the page, started once the app has a session
// and knows whose (its READY), on the page's one host. In the desktop app that's Bun's core, through one host for the
// page, as each host hears every reply of Bun's for good. On the web it's the worker of the tab that leads, which runs
// the engine and serves the user's other tabs (web/tabs.ts, Ruling 16): they show its state, and ask it for the
// person's taps and their messages. `encryption.state` is what the views read, `encryption.conversations` what each
// conversation says of its group, and conversation-content.svelte.ts what the device holds of their messages. The hosts
// load with the engine's start, never with a page.
import { get } from "svelte/store";
import { forgetAccount } from "$lib/accounts";
import { withSentMessage } from "$lib/arrivals";
import type { UploadOptions } from "$lib/api/api";
import { logout, onSignOut, signOutLimits } from "$lib/api/auth";
import {
	getConversations,
	type Conversation,
	type ConversationMember,
	type DirectMessage,
} from "$lib/api/conversations";
import { e2eApi, type NewConversationRequest } from "$lib/api/e2e";
import type { LeaveStatement } from "$lib/api/user";
import { deviceRegistered } from "$lib/api/ws/connection";
import { isElectrobunWindow } from "$lib/electrobun-rpc";
import { useDeviceSearch } from "$lib/search";
import { conversations, dmMessages, friendsReady } from "$lib/stores.svelte";
import { toast } from "$lib/stores/toast.svelte";
import { t } from "$lib/i18n";
import { deviceName, forgetDevice, leavePage } from "./client";
import { moveTyped, refresh, refreshAll, useReader } from "./conversation-content.svelte";
import { decryptedFiles, useNamer } from "./decrypted-files.svelte";
import { CoreError } from "./errors";
import {
	E2EEngine,
	systemClock,
	type BackupShown,
	type ContactsShown,
	type ConversationState,
	type DeviceNotice,
	type EngineState,
	type Outgoing,
	type Pending,
	type KeyChange,
	type SafetyNumber,
	type SharedOffer,
	type ShareOutcome,
	type ShareRange,
	type ShownChange,
	type ShownMessage,
} from "./engine/engine";
import { SHARE_RANGES } from "./engine/history";
import type { LegacyRecord } from "./engine/legacy";
import type { Drawn } from "./engine/members";
import type { DeviceFound, DeviceSearch } from "./engine/search";
import { pageStore } from "./engine/store";
import { engineEvents } from "./events";
import type { CoreHost } from "./host";
import { encryption } from "./encryption.svelte";
import { missingInPage } from "./web/support";
import { BrowserTabs, type BrowserTabsOptions } from "./web/tabs";

// What the views read, kept apart so a page without the engine reads it too (encryption.svelte.ts).
export { encryption };

/** What a conversation says of its group, shown: none goes. */
function showConversation(conversationId: string, state: ConversationState | null) {
	if (state) encryption.conversations[conversationId] = state;
	else delete encryption.conversations[conversationId];
}

/** What a conversation offers, shown: none goes. */
function showOffers(conversationId: string, offers: SharedOffer[]) {
	if (offers.length) encryption.offers[conversationId] = offers;
	else delete encryption.offers[conversationId];
}

/** What the page's engine runs on: the page's own, or a test's (a host of its own, task 8's locks and channel). */
export interface EnginePlatform {
	desktop: boolean;
	desktopHost(): Promise<CoreHost | null>;
	webHost(): Promise<CoreHost>;
	/** What the web lacks for encrypted conversations (web/support.ts). */
	missing(): readonly string[];
	tabs?: Pick<BrowserTabsOptions, "locks" | "channel">;
	persist(): Promise<unknown> | undefined;
}

const pagePlatform = (): EnginePlatform => ({
	desktop: isElectrobunWindow(),
	desktopHost: () => import("./host-desktop").then(({ desktopCoreHost }) => desktopCoreHost()),
	webHost: () => import("./host-web").then(({ WebCoreHost }) => new WebCoreHost()),
	missing: missingInPage,
	persist: () => navigator.storage?.persist?.(),
});

let started = false;
/** Whose the page's engine is: the device its identify names goes with its data. */
let pageUser: string | null = null;
let engine: E2EEngine | null = null;
let tabs: BrowserTabs | null = null;
let persisted = false;
/** Conversations opened before the page had its engine (its host still loading): it opens them once it's ready. */
const toOpen = new Set<string>();
/** What stops the upload of each message another tab asked this leader to send, by its nonce: that tab's Cancel. */
const othersUploads = new Map<string, AbortController>();

/** Whether the page listed its conversations: READY's lists came, or the engine's first need of them did it here. */
let pageListed = false;
friendsReady.subscribe((ready) => {
	if (ready) pageListed = true;
});
/** The page's own first listing, made for the engine before READY's lists are in: one for all who ask meanwhile. */
let firstListing: Promise<void> | null = null;

/**
 * The conversation as this page draws it (#574): its store's, which READY and the conversations' events keep. Before
 * the page's first listing is in, the engine's first need of it lists them, which the store takes, so a start's resend
 * waits for it (N-C1). With `fresh`, the API's listing of it again, which the store takes too (added, where it drew
 * none), so the person sees what the engine holds its group to; a listing that leaves it out leaves the page's copy,
 * which the group stays held to. Null for one the page doesn't draw.
 */
export async function shownConversation(conversationId: string, fresh: boolean): Promise<Conversation | null> {
	const drawn = () => get(conversations).find((conv) => conv.id === conversationId) ?? null;
	if (!pageListed) {
		firstListing ??= getConversations()
			.then((list) => {
				if (!pageListed) conversations.set(list);
				pageListed = true;
			})
			.finally(() => {
				firstListing = null;
			});
		await firstListing;
		return drawn();
	}
	if (!fresh) return drawn();
	const listed = (await getConversations()).find((conv) => conv.id === conversationId);
	if (!listed) return drawn();
	conversations.update((all) =>
		all.some((conv) => conv.id === conversationId)
			? all.map((conv) => (conv.id === conversationId ? { ...conv, ...listed } : conv))
			: [listed, ...all],
	);
	return listed;
}

/** The conversation opened, by the page's engine, or by the one it's about to have. */
function openOnEngine(conversationId: string): Promise<void> {
	if (engine) return engine.openConversation(conversationId);
	toOpen.add(conversationId);
	return Promise.resolve();
}

function engineFor(userId: string, host: CoreHost, platform: EnginePlatform): E2EEngine {
	const made = new E2EEngine({
		host,
		api: e2eApi(),
		events: engineEvents,
		store: pageStore(userId),
		clock: systemClock,
		user: userId,
		deviceName: deviceName(),
		registered: (device) => deviceRegistered(userId, device),
		shown: shownConversation,
	});
	made.onState((state) => {
		encryption.state = state;
		encryption.cutoverAt = made.cutoverAt;
		encryption.serverKeyChanged = made.serverKeyChanged;
		encryption.keyStorage = made.keyStorage;
		// The user's other tabs show it too: a new device's setup moves on here, in the tab that leads.
		tabs?.stateChanged();
		// Ready, the rows the views asked for before may be there now.
		if (state.name === "ready") refreshAll();
		// On the web, once the device is set up: clearing the site's data would make this browser a new device.
		if (state.name !== "ready" || persisted || platform.desktop) return;
		persisted = true;
		platform.persist()?.catch((error: unknown) => console.error("[e2e] Storage wasn't made to last:", error));
	});
	// The user's other tabs hear that the conversation changed, and ask what it says now.
	made.onConversation((conversationId, state) => {
		showConversation(conversationId, state);
		tabs?.changed(conversationId);
	});
	// What the device holds of a conversation's messages changed: the views read those again, here and in the other tabs,
	// and draw a row past how far its queue is applied as loading.
	made.onMessages((conversationId, ids, through, deleted = []) => {
		// A message the queue deleted lets its files go, here and in the other tabs (task 18's review, M4).
		for (const id of deleted) decryptedFiles.forgetMessage(id);
		refresh(conversationId, ids, through);
		tabs?.changed(conversationId, deleted);
	});
	made.onSent(showSent);
	// What a conversation offers changed: shown here, and asked again by the other tabs.
	made.onOffers((conversationId, offers) => {
		showOffers(conversationId, offers);
		tabs?.changed(conversationId);
	});
	// An edit or a deletion the API refused for good shows on this device alone, and a share of the history the person
	// was told went ended for good: they're told.
	made.onChangeRefused((_conversationId, _id, kind) => {
		const words = {
			edit: "e2e_edit_refused",
			delete: "e2e_delete_refused",
			share: "e2e_share_history_failed",
		} as const;
		toast(t(words[kind]), "error");
	});
	made.onDevice(tellOfDevice);
	// The person's contacts, as the record kept them and as they change: shown here, and asked for by the other tabs.
	encryption.contacts = made.contacts();
	made.onContacts(() => {
		encryption.contacts = made.contacts();
		tabs?.stateChanged();
	});
	// What the encrypted backup shows, the same way (Task 32).
	encryption.backup = made.backup();
	made.onBackup(() => {
		encryption.backup = made.backup();
		tabs?.stateChanged();
	});
	for (const conversationId of toOpen) {
		made.openConversation(conversationId).catch((error: unknown) => {
			console.error("[e2e] The conversation's group didn't open:", error);
		});
	}
	toOpen.clear();
	return made;
}

/** What the engine tells of the user's devices, each once (decisions 13 and 52): a toast, in the notices' words. */
function tellOfDevice({ kind, device }: DeviceNotice) {
	const { name } = device;
	toast(
		kind === "added" ? t("e2e_device_added", { name }) : t("e2e_inactive_warning", { device: name }),
		"info",
		10_000,
	);
}

/**
 * A message of the person's that the API took, by the nonce it was sent with (the first, if its bytes were made again):
 * their copy in the conversation's list is the API's, as DM_MESSAGE_CREATE's would be. The engine may have sent it on its
 * own (what waited, at a start), where no view is waiting for the answer.
 */
function showSent(conversationId: string, nonce: string, message: DirectMessage) {
	moveTyped(conversationId, nonce, message.id);
	dmMessages.update((all) => {
		const existing = all[conversationId];
		if (!existing) return all;
		const shown = withSentMessage(existing, nonce, message);
		return shown === existing ? all : { ...all, [conversationId]: shown };
	});
}

/**
 * The engine's methods the web's tabs run at most once: a group the API made, or a history share sent, before the
 * leading tab went would be made twice by the next (#559).
 */
export const MADE_ONCE: readonly string[] = ["createConversation", "shareHistory"];

/** Starts the page's engine for the session's user, once until it stops: its core closes as the user signs out. */
export async function startEngine(userId: string, platform: EnginePlatform = pagePlatform()): Promise<void> {
	if (started) {
		if (userId !== pageUser) await leaveForAnotherUser();
		return;
	}
	started = true;
	pageUser = userId;
	onSignOut(stopEngine);
	const read = (conversationId: string, ids: string[]) =>
		onMessages<{ rows: ShownMessage[]; through?: number | null; joined?: number | null }>(
			"read",
			{ conversationId, ids },
			(made) => made.read(conversationId, ids),
		);
	useReader(read);
	// The searches read the device too (lib/search.ts): its own search of the conversations, the rows of what the API's
	// search found, and the API's rows this page already holds.
	useDeviceSearch({
		read,
		search: (request: DeviceSearch) => onMessages<DeviceFound>("search", request, (made) => made.search(request)),
		loaded: (conversationId, id) => get(dmMessages)[conversationId]?.find((message) => message.id === id),
	});
	// A conversation's files come down to this page, and the core of this tab or of the one that leads opens them.
	decryptedFiles.useOpener({
		download: (url, most, progress) => e2eApi().sealedFile(url, most, progress),
		open: (key, attachmentId, sealed, progress) =>
			onMessages<Blob>("openFile", { key, attachmentId, sealed }, (made) =>
				made.openFile(key, attachmentId, sealed, progress),
			),
		failed: () =>
			void onMessages<void>("fileFailed", null, async (made) => made.fileFailed()).catch((error: unknown) => {
				console.warn("[e2e] A file that didn't open went uncounted:", error);
			}),
	});
	useNamer(() => onMessages<Map<string, string>>("fileNames", null, (made) => made.fileNames()));
	if (platform.desktop) {
		const host = await platform.desktopHost();
		if (!host) return;
		engine = engineFor(userId, host, platform);
		return engine.start();
	}
	if (platform.missing().length) {
		encryption.state = { name: "unsupported" };
		return;
	}
	tabs = new BrowserTabs({
		userId,
		...platform.tabs,
		once: MADE_ONCE,
		methods: {
			state: () => engine?.state ?? encryption.state,
			makeIdentity: () => engine?.makeIdentity(),
			keySaved: () => engine?.keySaved(),
			uploadLater: () => engine?.uploadLater(),
			startOver: () => engine?.startOver(),
			// A new device's setup, and the approvals of the user's new ones (Task 26).
			recover: (recoveryKey: string) => live().recover(recoveryKey),
			beginApproval: () => engine?.beginApproval(),
			useCode: () => engine?.useCode(),
			acceptCode: (code: string) => live().acceptCode(code),
			endApproval: () => engine?.endApproval(),
			resetIdentity: () => engine?.resetIdentity(),
			finishSetup: () => engine?.finishSetup(),
			approveDevice: ({ deviceId, question }: ApproveParams) => live().approveDevice(deviceId, question),
			declineDevice: (deviceId: string) => live().declineDevice(deviceId),
			confirmApproval: (deviceId: string) => live().confirmApproval(deviceId),
			conversation: (id: string) => engine?.conversationState(id) ?? null,
			openConversation: (id: string) => openOnEngine(id),
			restartGroup: ({ conversationId, leaving }: MessageParams) => live().restartGroup(conversationId, leaving),
			acceptMembers: ({ conversationId, people }: { conversationId: string; people: LegacyRecord }) =>
				engine?.acceptMembers(conversationId, people),
			createConversation: (made: NewConversationRequest) => live().createConversation(made),
			addMember: ({ conversationId, userId: user }: MessageParams) => live().addMember(conversationId, user ?? ""),
			removeMember: ({ conversationId, userId: user }: MessageParams) =>
				live().removeMember(conversationId, user ?? ""),
			leaveConversation: (id: string) => live().leaveConversation(id),
			leaveStatements: (ids: string[]) => live().leaveStatements(ids),
			// A request without its member or its range is none the page sends: nothing is shared for it (M5).
			shareHistory: ({ conversationId, userId: user, range }: MessageParams) => {
				const picked = SHARE_RANGES.find((one) => one === range);
				if (!user || !picked) {
					throw new CoreError("bad_command", "a share names its member and its range", {
						field: user ? "range" : "user_id",
					});
				}
				return live().shareHistory(conversationId, user, picked);
			},
			importShared: ({ shareId }: MessageParams) => live().importShared(shareId ?? ""),
			dismissShared: ({ shareId }: MessageParams) => live().dismissShared(shareId ?? ""),
			offers: (id: string) => engine?.offers(id) ?? [],
			cutoverAt: () => engine?.cutoverAt ?? null,
			serverKeyChanged: () => engine?.serverKeyChanged ?? false,
			// The person's contacts (Task 28).
			contacts: () => engine?.contacts() ?? { changes: {}, verified: {} },
			// What the encrypted backup shows (Task 32).
			backup: () => engine?.backup() ?? encryption.backup,
			contact: (id: string) => live().contact(id),
			safetyNumber: (id: string) => live().safetyNumber(id),
			verifyContact: ({ userId: id, digits }: ContactParams) => live().verifyContact(id, digits),
			keyChangesIn: (id: string) => live().keyChangesIn(id),
			closeKeyChange: ({ user, change }: ShownChange) => live().closeKeyChange(user, change),
			confirmKeyChanges: (changes: ShownChange[]) => live().confirmKeyChanges(changes),
			sendMessage: (message: Outgoing) => {
				const stop = new AbortController();
				othersUploads.set(message.nonce, stop);
				return live()
					.sendMessage(message, { signal: stop.signal })
					.finally(() => othersUploads.get(message.nonce) === stop && othersUploads.delete(message.nonce));
			},
			cancelUpload: (nonce: string) => othersUploads.get(nonce)?.abort(),
			openFile: ({ key, attachmentId, sealed }: { key: string; attachmentId: string; sealed: Blob }) =>
				live().openFile(key, attachmentId, sealed),
			fileNames: () => live().fileNames(),
			fileFailed: () => live().fileFailed(),
			editMessage: ({ conversationId, messageId, text, drawn }: MessageParams) =>
				live().editMessage(conversationId, messageId ?? "", text ?? "", drawn),
			deleteMessage: ({ conversationId, messageId, drawn }: MessageParams) =>
				live().deleteMessage(conversationId, messageId ?? "", drawn),
			discardMessage: ({ conversationId, nonce }: MessageParams) => live().discardMessage(conversationId, nonce ?? ""),
			read: ({ conversationId, ids }: MessageParams) => live().read(conversationId, ids ?? []),
			search: (request: DeviceSearch) => live().search(request),
			heldBefore: ({ conversationId, seq }: MessageParams) => live().heldBefore(conversationId, seq ?? 0),
			pendingMessages: (conversationId: string) => live().pendingMessages(conversationId),
			removeDevice: ({ deviceId, changeKeys, named }: DeviceParams) =>
				live().removeDevice(deviceId, { changeKeys, named }),
			changeKeys: (named?: string[]) => live().changeKeys([], named),
			finishKeysWithout: () => live().finishKeysWithout(),
			alsoRemoved: () => live().alsoRemoved(),
			removeThisDevice: async (accountGone?: boolean) => {
				await live().removeThisDevice(accountGone === true);
				forgetDevice(userId);
				// Asked by another tab, which signs out next: this one's engine and lock don't outlive the data (M9).
				setTimeout(() => void logout(), 0);
			},
		},
		lead: async () => {
			engine = engineFor(userId, await platform.webHost(), platform);
			await engine.start();
		},
		// A lead that threw (a tab from before a deploy can't load the host's chunk) leads nothing (#575, M3): an engine
		// it made goes, the tab says so, and it asks for the lock again, the next tab leading meanwhile.
		onLeadFailed: (error) => {
			console.error("[e2e] This tab couldn't open encrypted conversations; it tries again soon:", error);
			const made = engine;
			engine = null;
			void made?.stop().catch((stopped: unknown) => console.error("[e2e] Its engine didn't stop:", stopped));
			encryption.state = { name: "failed", lostKey: false };
		},
		onLeader: () => void follow(),
		onState: () => void follow(),
		onChanged: (id, deleted) => {
			void followConversation(id);
			for (const message of deleted) decryptedFiles.forgetMessage(message);
			if (!tabs?.leader) refresh(id);
		},
	});
	if (typeof document !== "undefined") {
		document.addEventListener("visibilitychange", () => {
			if (!document.hidden) void follow();
		});
	}
	void follow();
}

/**
 * A READY of another user than the engine's (#612): the page's session is another account's now (another page's switch
 * of accounts, through the storage the app's pages share), which this engine, its core and database its own account's,
 * mustn't run on. It stops, as a sign-out stops it, and the page loads again as that account, no engine starting before.
 */
async function leaveForAnotherUser(): Promise<void> {
	await Promise.race([stopEngine(), new Promise((resolve) => setTimeout(resolve, signOutLimits.closeMs))]).catch(
		(error: unknown) => console.error("[e2e] The engine didn't stop:", error),
	);
	started = true;
	leavePage();
}

/** A tab that doesn't lead shows the leader's state: asked as a leader starts, and as the tab shows again. */
async function follow(): Promise<void> {
	// The tabs it asks: the engine may stop meanwhile, which closes them, and its calls then fail as they're made.
	const asked = tabs;
	if (!asked || asked.leader) return;
	encryption.state = await asked.call<EngineState>("state").catch(() => encryption.state);
	encryption.cutoverAt = await asked.call<string | null>("cutoverAt").catch(() => encryption.cutoverAt);
	encryption.serverKeyChanged = await asked.call<boolean>("serverKeyChanged").catch(() => encryption.serverKeyChanged);
	encryption.contacts = await asked.call<ContactsShown>("contacts").catch(() => encryption.contacts);
	encryption.backup = await asked.call<BackupShown>("backup").catch(() => encryption.backup);
	if (encryption.state.name === "ready") refreshAll();
}

/** A tab that doesn't lead shows what the leader says of a conversation it says changed, and what it offers. */
async function followConversation(conversationId: string): Promise<void> {
	if (!tabs || tabs.leader) return;
	const state = await tabs.call<ConversationState | null>("conversation", conversationId).catch(() => undefined);
	if (state !== undefined) showConversation(conversationId, state);
	const offers = await tabs.call<SharedOffer[]>("offers", conversationId).catch(() => undefined);
	if (offers !== undefined) showOffers(conversationId, offers);
}

/** The conversation opened: its group goes on, or is made where this user may (PLAN-E2E-CLIENTES.md, «Entrar a un grupo»). */
export function openConversation(conversationId: string): Promise<void> {
	if (tabs)
		return tabs.call<void>("openConversation", conversationId).finally(() => followConversation(conversationId));
	return openOnEngine(conversationId);
}
/**
 * Restart encryption, over a blocked group this user may restart: whom it would leave out that the person hasn't
 * confirmed (`leaving`), and nothing restarted while there are some; none once it restarts.
 */
export const restartGroup = (conversationId: string, leaving: readonly string[] = []) =>
	onMessages<string[]>("restartGroup", { conversationId, leaving: [...leaving] }, (made) =>
		made.restartGroup(conversationId, leaving),
	).finally(() => followConversation(conversationId));
/**
 * Open with these members, over a conversation whose members aren't those this device first saw: the yes to the people
 * its question named (`members_changed`'s), which this device goes in with (N-M10).
 */
export function acceptMembers(conversationId: string, people: LegacyRecord): Promise<void> {
	const params = { conversationId, people };
	if (tabs) return tabs.call<void>("acceptMembers", params).finally(() => followConversation(conversationId));
	return engine?.acceptMembers(conversationId, people) ?? Promise.resolve();
}

/** What a tab asks of the leader's engine about a conversation's messages, or its members. */
interface MessageParams {
	conversationId: string;
	/** The people the asking tab draws there (drawnHere). */
	drawn?: Drawn | null;
	ids?: string[];
	messageId?: string;
	text?: string;
	nonce?: string;
	seq?: number;
	userId?: string;
	leaving?: string[];
	range?: ShareRange;
	shareId?: string;
}

const NOT_READY = "encrypted conversations aren't ready on this device";

/** What a tab asks of the leader's engine about a contact's verification. */
interface ContactParams {
	userId: string;
	digits: string;
}

/** The person's yes to a new device of theirs, as a tab asks the leader's engine: the device, and the question's inbox
 * message, which the yes answers alone (desktop-electrobun#535). */
interface ApproveParams {
	deviceId: string;
	question: string;
}

/**
 * Whether the person verified the user, once the engine observed them as the API serves them now (a changed key leaves
 * its notice): what a contact's profile and DM show, read again as they open. False where no engine can say.
 */
export const contactOf = (userId: string) =>
	onMessages<boolean>("contact", userId, (made) => made.contact(userId)).catch(() => false);
/** The security number with a contact (decision 25): its 60 digits and its QR's text. */
export const safetyNumberOf = (userId: string) =>
	onMessages<SafetyNumber>("safetyNumber", userId, (made) => made.safetyNumber(userId));
/** The person marks the contact verified, having compared these digits: whether they're verified now. */
export const verifyContact = (userId: string, digits: string) =>
	onMessages<boolean>("verifyContact", { userId, digits }, (made) => made.verifyContact(userId, digits));
/**
 * The changed keys of the conversation's people, as the engine says them (its group's users here, with those the API
 * lists): what its notices show and its sends ask about. None where no engine can say.
 */
export const keyChangesIn = (conversationId: string) =>
	onMessages<Record<string, KeyChange>>("keyChangesIn", conversationId, (made) =>
		made.keyChangesIn(conversationId),
	).catch((): Record<string, KeyChange> => ({}));
/** The person closes the notice of the contact's change they were shown. */
export const closeKeyChange = (user: string, change: string) =>
	onMessages<void>("closeKeyChange", { user, change }, (made) => made.closeKeyChange(user, change));
/** The person's yes to sending, the changes they were shown known: what waited for it goes. */
export const confirmKeyChanges = (changes: ShownChange[]) =>
	onMessages<void>("confirmKeyChanges", changes, (made) => made.confirmKeyChanges(changes));

/** The leader's engine, for what another tab asks of it: none yet is a refusal, as the tab would show. */
function live(): E2EEngine {
	if (!engine) throw new CoreError("not_ready", NOT_READY);
	return engine;
}

/**
 * The people this tab draws in a conversation (N-I2): what's sent, edited or deleted from here carries them, and the tab
 * that leads holds its delivery to them beside its own drawing, as each tab draws from its own READY. Null where it
 * draws none.
 */
function drawnHere(conversationId: string): Drawn | null {
	const conv = get(conversations).find((one) => one.id === conversationId);
	if (!conv) return null;
	return { type: conv.type, owner_id: conv.owner_id, members: conv.members.map(({ user_id }) => ({ user_id })) };
}

/** The person's act on a conversation's messages: by this page's engine, or the tab that leads (Ruling 16). */
function onMessages<T>(method: string, params: unknown, run: (made: E2EEngine) => Promise<T>): Promise<T> {
	if (tabs) return tabs.call<T>(method, params);
	return engine ? run(engine) : Promise.reject(new CoreError("not_ready", NOT_READY));
}

/**
 * The person's message to a conversation (PLAN-E2E-CLIENTES.md, «Enviar»): the API's message, or null if it went
 * already. Its files go sealed («Adjuntos»), `upload` following them where this page runs the engine; from another tab,
 * its Cancel stops the leader's upload.
 */
export function sendEncrypted(message: Outgoing, upload?: UploadOptions): Promise<DirectMessage | null> {
	if (tabs && !tabs.leader) {
		upload?.signal?.addEventListener("abort", () => void tabs?.call("cancelUpload", message.nonce).catch(() => {}), {
			once: true,
		});
		return tabs.call<DirectMessage | null>("sendMessage", { ...message, drawn: drawnHere(message.conversation_id) });
	}
	// The page that leads carries its drawing too, on the web (T-M2): once it closes, the next leader holds what it left
	// waiting to it, as another tab's. The desktop app's one page holds its own by what it draws then.
	const own = tabs ? { ...message, drawn: drawnHere(message.conversation_id) } : message;
	return engine ? engine.sendMessage(own, upload) : Promise.reject(new CoreError("not_ready", NOT_READY));
}
/** An edit of the person's message, which shows at once. */
export const editEncrypted = (conversationId: string, messageId: string, text: string) =>
	onMessages<void>("editMessage", { conversationId, messageId, text, drawn: drawnHere(conversationId) }, (made) =>
		made.editMessage(conversationId, messageId, text),
	);
/** A deletion of the person's message, for everyone. */
export const deleteEncrypted = (conversationId: string, messageId: string) =>
	onMessages<void>("deleteMessage", { conversationId, messageId, drawn: drawnHere(conversationId) }, (made) =>
		made.deleteMessage(conversationId, messageId),
	);
/** The person's Dismiss of a message that never went: the API's ID of one the queue says went after all, else null. */
export const discardEncrypted = (conversationId: string, nonce: string) =>
	onMessages<string | null>("discardMessage", { conversationId, nonce }, (made) =>
		made.discardMessage(conversationId, nonce),
	);
/** Whether the device holds a message of the conversation older than this number, which its list pages on to. */
export const heldBeforeEncrypted = (conversationId: string, seq: number) =>
	onMessages<boolean>("heldBefore", { conversationId, seq }, (made) => made.heldBefore(conversationId, seq));
/** The person's messages of the conversation still being sent, in their order. */
export const pendingEncrypted = (conversationId: string) =>
	onMessages<Pending[]>("pendingMessages", conversationId, (made) => made.pendingMessages(conversationId));
/**
 * The person's share of the conversation's history with another member (Task 30), as far back as `range`: once the API
 * took it, whether it was cut to the newest; or why it didn't go.
 */
export const shareHistory = (conversationId: string, userId: string, range: ShareRange) =>
	onMessages<ShareOutcome>("shareHistory", { conversationId, userId, range }, (made) =>
		made.shareHistory(conversationId, userId, range),
	);
/** The person's yes to a share another member made of the conversation: it comes in on this device. */
export const importShared = (conversationId: string, shareId: string) =>
	onMessages<number>("importShared", { conversationId, shareId }, (made) => made.importShared(shareId)).finally(() =>
		followConversation(conversationId),
	);
/** The person's Dismiss of what the conversation offers: it shows no more, and the API is told it's done with here. */
export const dismissShared = (conversationId: string, shareId: string) =>
	onMessages<void>("dismissShared", { conversationId, shareId }, async (made) => made.dismissShared(shareId)).finally(
		() => followConversation(conversationId),
	);

/**
 * The person's new conversation (PLAN-E2E-CLIENTES.md, Task 22), by the engine of this tab or of the one that leads,
 * which makes its group at once: the API's conversation. A page without an engine (a browser that can't run one, or
 * its host still loading), or whose leading tab has none (task 22's review, M7), has the API make it alone, and its
 * group waits for a device that can.
 */
function createConversation(made: NewConversationRequest): Promise<Conversation> {
	if (tabs) {
		return tabs.call<Conversation>("createConversation", made).catch((error: unknown) => {
			if (!(error instanceof CoreError && error.code === "not_ready")) throw error;
			return madeAlone(made, (id) => openConversation(id));
		});
	}
	if (engine) return engine.createConversation(made);
	return madeAlone(made, openOnEngine);
}

/** The conversation as the API makes it alone, opened (`open`) for the engine that's to make its group. */
async function madeAlone(made: NewConversationRequest, open: (id: string) => Promise<void>): Promise<Conversation> {
	const conv = await e2eApi().createConversation(made);
	open(conv.id).catch((error: unknown) => {
		console.error("[e2e] The new conversation's group waits for its next open:", error);
	});
	return conv;
}
/** A DM with a friend: the one they have, or a new one, its group made at once. */
export const createDM = (userId: string) => createConversation({ type: 1, user_id: userId });
/** A group of friends the user owns, named, its group made at once: 20 members at most, the user among them. */
export const createGroup = (name: string, userIds: string[]) =>
	createConversation({ type: 2, name, user_ids: userIds });
/** The owner adds a user to the group, one commit of exactly them: the member added. */
export const addMember = (conversationId: string, userId: string) =>
	onMessages<ConversationMember>("addMember", { conversationId, userId }, (made) =>
		made.addMember(conversationId, userId),
	);
/** The owner removes a member from the group, one commit that takes their devices out with them. */
export const removeMember = (conversationId: string, userId: string) =>
	onMessages<void>("removeMember", { conversationId, userId }, (made) => made.removeMember(conversationId, userId));
/**
 * The person leaves a group, with the statement this device signs. A page without an engine leaves one that has no
 * group yet, which takes none, as the API does; one with a group needs the statement, which the API asks for.
 */
export function leaveConversation(conversationId: string): Promise<void> {
	if (!tabs && !engine) return e2eApi().leave(conversationId);
	return onMessages<void>("leaveConversation", conversationId, (made) => made.leaveConversation(conversationId));
}
/** The person's leave statement of each of these groups, signed by this device without leaving them: what the
 *  account's deletion carries (api#315). */
export const leaveStatements = (conversationIds: string[]) =>
	onMessages<LeaveStatement[]>("leaveStatements", conversationIds, (made) => made.leaveStatements(conversationIds));

type Tap =
	| "makeIdentity"
	| "keySaved"
	| "uploadLater"
	| "startOver"
	| "tryAgain"
	| "beginApproval"
	| "useCode"
	| "endApproval"
	| "resetIdentity"
	| "finishSetup";
type TapWith = "recover" | "acceptCode" | "declineDevice" | "confirmApproval";

/** One of the person's taps, run by the engine of this tab or of the one that leads: it settles with its state shown. */
function tap(method: Tap): Promise<void> {
	if (tabs) return tabs.call<void>(method).finally(follow);
	return engine?.[method]() ?? Promise.resolve();
}

/** A tap that carries what the person gave (a recovery key, a code, the device they answer about). */
function tapWith(method: TapWith, given: string): Promise<void> {
	if (tabs) return tabs.call<void>(method, given).finally(follow);
	return engine?.[method](given) ?? Promise.resolve();
}

export const makeIdentity = () => tap("makeIdentity");
export const keySaved = () => tap("keySaved");
export const uploadLater = () => tap("uploadLater");
export const startOver = () => tap("startOver");
/** A keyring that didn't open, opened again now (PLAN-E2E-PLATAFORMAS.md, Task 4): the desktop's, which has no tabs. */
export const tryAgain = () => tap("tryAgain");

/** A new device's setup (Task 26): with the recovery key, by another device's approval, or by starting over. */
export const setupActions = {
	recover: (recoveryKey: string) => tapWith("recover", recoveryKey),
	beginApproval: () => tap("beginApproval"),
	useCode: () => tap("useCode"),
	acceptCode: (code: string) => tapWith("acceptCode", code),
	endApproval: () => tap("endApproval"),
	resetIdentity: () => tap("resetIdentity"),
	finishSetup: () => tap("finishSetup"),
};

/** What the person answers about a new device of theirs that asks to be approved: a yes, to the question they saw. */
export const approvalActions = {
	approve: (deviceId: string, question: string): Promise<void> => {
		const given: ApproveParams = { deviceId, question };
		if (tabs) return tabs.call<void>("approveDevice", given).finally(follow);
		return engine?.approveDevice(deviceId, question) ?? Promise.resolve();
	},
	decline: (deviceId: string) => tapWith("declineDevice", deviceId),
	confirm: (deviceId: string) => tapWith("confirmApproval", deviceId),
};

/** Stops the engine and closes its core, whose database stays; on the web, this tab leaves the user's tabs after. */
export async function stopEngine(): Promise<void> {
	const stopping = engine;
	engine = null;
	started = false;
	toOpen.clear();
	// What the engine showed goes with it (#575, M6): a recovery key on screen, what each conversation said, the cutover.
	encryption.state = { name: "starting" };
	encryption.conversations = {};
	encryption.cutoverAt = null;
	encryption.serverKeyChanged = false;
	encryption.keyStorage = null;
	encryption.offers = {};
	// What the next user's engine shows of their contacts, and of their backup, is theirs.
	encryption.contacts = { changes: {}, verified: {} };
	encryption.backup = { state: "uploading" };
	// The next engine's first need of the conversations lists them again, as a new page would.
	pageListed = false;
	// What the device's database showed goes from memory, nothing searches it, and what it decrypted goes too.
	useReader(null);
	useDeviceSearch(null);
	decryptedFiles.useOpener(null);
	useNamer(null);
	await stopping?.stop();
	tabs?.close();
	tabs = null;
}

/** What a tab asks of the leader's engine about the user's devices. */
interface DeviceParams {
	deviceId: string;
	changeKeys: boolean;
	/** What the list leaves out beside the device that the person was shown (#575). */
	named?: string[];
}

/** The person's act on their devices, by this page's engine or the tab that leads: the state it leaves, shown. */
function onDevices<T>(method: string, params: unknown, run: (made: E2EEngine) => Promise<T>): Promise<T> {
	// The tab that leads runs its own engine: its tab method is another tab's, which signs this one out after.
	if (tabs && !tabs.leader) return tabs.call<T>(method, params).finally(follow);
	return engine ? run(engine) : Promise.reject(new Error("encrypted conversations aren't ready on this device"));
}

/**
 * Another device of the person's, taken off their account; with new keys for one that was lost (Settings → Devices).
 * `named`, what the list leaves out beside it that the person was shown (alsoRemoved, #575): nothing else goes.
 */
export const removeDevice = (deviceId: string, changeKeys = false, named: string[] = []) =>
	onDevices("removeDevice", { deviceId, changeKeys, named }, (made) =>
		made.removeDevice(deviceId, { changeKeys, named }),
	);
/**
 * Change security keys, leaving out only what the person was shown (`named`, #575), or Finish a change made before the
 * app closed: its new recovery key shows next.
 */
export const changeKeys = (named: string[] = []) =>
	onDevices("changeKeys", named, (made) => made.changeKeys([], named));
/** A change of keys that can't finish, gone on with without the devices another device took off (duvetchat/e2e#49). */
export const finishKeysWithout = () => onDevices("finishKeysWithout", undefined, (made) => made.finishKeysWithout());
/**
 * What the next list or change of keys leaves out beside what's asked: what an earlier removal that never went up takes
 * along (M3), and the devices the API no longer lists (#575).
 */
export const alsoRemoved = () => onDevices("alsoRemoved", undefined, (made) => made.alsoRemoved());

/**
 * Remove this device and delete its data (decision 13): its data goes, then the person is signed out, their account
 * leaving the saved ones first, as Settings' Sign out has it leave (#615): switching to it would land on signing in.
 */
export async function removeThisDevice(): Promise<void> {
	await onDevices("removeThisDevice", undefined, (made) => made.removeThisDevice());
	if (pageUser) {
		forgetDevice(pageUser);
		forgetAccount(pageUser);
	}
	await logout();
}

/**
 * The account was deleted (api#315): this device's data is of no use any more. The account and its device are
 * forgotten at once, as the session ended with them and any request's 401 lands on signing in; the data goes as
 * removeThisDevice deletes it, without asking the API; and the person is signed out, whether it went or not.
 */
export async function accountDeleted(): Promise<void> {
	if (pageUser) {
		forgetDevice(pageUser);
		forgetAccount(pageUser);
	}
	await onDevices("removeThisDevice", true, (made) => made.removeThisDevice(true)).catch((error: unknown) =>
		console.error("[e2e] This device's data stays after the account's deletion:", error),
	);
	await logout();
}
