<script lang="ts" module>
	import { channelMessages } from "$lib/stores.svelte";
	import { forgetUnlisted } from "$lib/uploads";
	import type { AllowedMentions, MessageReference } from "$lib/types";
	import type { SentNotice } from "$lib/typing";

	// The typing or recording notice the user last sent each chat (noticeDue in lib/typing.ts), by chat: a pane's Chat
	// stays as its rooms change, and two panes can show one chat, while the API's limit is per chat.
	const sentNotices = new Map<string, SentNotice>();

	// What each message being sent was sent with besides its text (files, ref, sticker, the reply's mention, or a voice
	// note's audio), and the draft it came from (a thread's, or else the room's), for its Retry. By nonce, and apart from
	// this view, which goes when a pane shows a conversation and on a READY: the message stays in its room's list, for its
	// Retry when the room shows again.
	const retryData = new Map<
		string,
		{
			files?: File[];
			ref?: MessageReference;
			stickerAttachmentId?: string;
			allowedMentions?: AllowedMentions;
			voiceNote?: Blob;
			draft?: string;
		}
	>();
	// A send's retry data goes once its message is in no list any more: nothing could retry or dismiss it (#323).
	channelMessages.subscribe((all) => forgetUnlisted(retryData, all));
</script>

<script lang="ts">
	import { isSticker, stickerRow } from "$lib/default-stickers";
	import {
		AtSign as AtIcon,
		Eye as EyeIcon,
		EyeOff as EyeOffIcon,
		MessageSquareShare as JumpIcon,
		Reply as ReplyIcon,
		Upload as UploadIcon,
		X as CloseIcon,
	} from "@lucide/svelte";
	import ContextMenu from "$lib/components/ui/ContextMenu.svelte";
	import MenuItem from "$lib/components/ui/MenuItem.svelte";
	import MenuSeparator from "$lib/components/ui/MenuSeparator.svelte";
	import { withoutLongPress } from "$lib/default-menu";

	import { onMount, onDestroy, tick, untrack, type Snippet } from "svelte";
	import ChatInput from "$lib/components/ChatInput.svelte";
	import Rich from "$lib/components/Rich.svelte";
	import CommandOptions from "$lib/components/CommandOptions.svelte";
	import MessageList from "$lib/components/MessageList.svelte";
	import type { CommandEntry } from "$lib/commands";
	import type {
		Message,
		MemberOnSidebar,
		GatewayMessage,
		GatewaySpace,
		Embed,
		SpaceCommandApplication,
	} from "$lib/types";
	import {
		authorLabel,
		gatewayMessageToMessage,
		isComponentsV2,
		isEphemeral,
		isLoading,
		isNotice,
		MessageReferenceType,
	} from "$lib/types";
	import {
		sendMessage,
		sendVoiceNote,
		sendTypingIndicator,
		sendRecordingIndicator,
		updateMessage,
	} from "$lib/api/messages";
	import { MessageType } from "$lib/types";
	import {
		currentUser,
		everyEmoji,
		gatewaySpaces,
		jumpToMessageRequest,
		noteOwnTyping,
		roomNames,
		spaceEmojis,
		spaceStickers,
	} from "$lib/stores.svelte";
	import { mentionMapOf, renderMarkdownLine } from "$lib/markdown";
	import { messageTextClass } from "$lib/message-styles";
	import { navPrefs } from "$lib/nav-prefs.svelte";
	import { pickerGroups } from "$lib/space-emojis";
	import { toast } from "$lib/stores/toast.svelte";
	import TypingIndicator from "$lib/components/TypingIndicator.svelte";
	import { noticeDue } from "$lib/typing";
	import { getAvatarURL } from "$lib/common/common";
	import { getApiError } from "$lib/api/api";
	import { t } from "$lib/i18n";
	import { getSpaceCommands, sendCommandInteraction } from "$lib/api/interactions";
	import { hasPermission, mentionableRooms, Permission } from "$lib/permissions";
	import { displayName, isSpoiler, withSpoiler } from "$lib/spoilers";
	import { withSentMessage } from "$lib/arrivals";
	import {
		changeDraft,
		chatDrafts,
		draftOf,
		putBack,
		threadDraft,
		withoutDeletedReply,
		type SentDraft,
	} from "$lib/drafts";
	import { CANCELLED, chatFileSize, sendFollowed, withoutSending } from "$lib/uploads";
	import { knowMessage, messageIn, newestKnownIn } from "$lib/jumps";
	import { threadReplyTarget } from "$lib/threads";
	import { chatRequest, keyboard, leaveMessageBox } from "$lib/keyboard.svelte";
	import { keptIn } from "$lib/edit-box.svelte";
	import { stepFrom, takesChatShortcut } from "$lib/keyboard";
	import { layoutPrefs } from "$lib/layout-prefs.svelte";
	import IconButton from "$lib/components/ui/IconButton.svelte";

	let {
		messages,
		members = [],
		channelName,
		channelId,
		spaceId = "",
		space = null,
		isInitialLoading = false,
		isLoadingMore = false,
		isLoadingMoreBelow = false,
		hasMoreMessages = true,
		hasMoreMessagesBelow = false,
		highlightedMessageId = null,
		unreadAfterMessageId = null,
		onLoadMore = () => {},
		onLoadMoreBelow = () => {},
		onJumpToPresent = undefined,
		onWindow = undefined,
		placeholder = undefined,
		failedNonces = $bindable(new Set<string>()),
		isAtBottom = $bindable(true),
		onSend = undefined,
		beforeSend = undefined,
		onSaveEdit = undefined,
		onDeleteMsg = undefined,
		onRetry = undefined,
		onDismiss = undefined,
		sendTyping = undefined,
		sendRecording = undefined,
		onUnreadMark = undefined,
		onVoiceNoteOverride = undefined,
		gifFile = undefined,
		fileLimit = null,
		intro = undefined,
		notice = undefined,
		retryFirstPage = null,
		paneFocused = true,
		onRemoveMember = undefined,
	}: {
		messages: Message[];
		members?: MemberOnSidebar[];
		channelName: string;
		channelId: string;
		spaceId?: string;
		space?: GatewaySpace | null;
		isInitialLoading?: boolean;
		isLoadingMore?: boolean;
		isLoadingMoreBelow?: boolean;
		hasMoreMessages?: boolean;
		hasMoreMessagesBelow?: boolean;
		highlightedMessageId?: string | null;
		unreadAfterMessageId?: string | null;
		onLoadMore?: () => Promise<void> | void;
		onLoadMoreBelow?: () => Promise<void> | void;
		/** Takes the list from a jump's pages to the present, as a message is sent from there; true once it's there. */
		onJumpToPresent?: () => Promise<boolean>;
		/** Cuts the chat's list to what its reader rests on and the way they go (MessageList's window, #865). */
		onWindow?: (from: string | null, to: string | null) => void;
		placeholder?: string;
		failedNonces?: Set<string>;
		isAtBottom?: boolean;
		/** A conversation's send. draft is the draft it came from (the conversation's, or a thread's), where a Cancel of its
		 * upload gives back what it took. */
		onSend?: (
			content: string,
			nonce: string,
			ref: MessageReference | undefined,
			files?: File[],
			stickerAttachmentId?: string,
			allowedMentions?: AllowedMentions,
			draft?: string,
		) => Promise<void>;
		/** A conversation's word before its send: false, and nothing goes (a verified contact's changed key, Task 28). */
		beforeSend?: () => Promise<boolean>;
		/** An edit's save: false, a conversation's no to it, keeps its box open with what was typed. */
		onSaveEdit?: (msgId: string, content: string) => void | boolean | string | Promise<void | boolean | string>;
		onDeleteMsg?: (msgId: string) => Promise<void>;
		onRetry?: (message: Message) => void;
		onDismiss?: (nonce: string) => void;
		/** Tell the others the user is typing, or recording a voice message; a room's go to its endpoints. */
		sendTyping?: () => void;
		sendRecording?: () => void;
		onUnreadMark?: (messageId: string) => void;
		onVoiceNoteOverride?: (blob: Blob) => void;
		/** A conversation's GIF pick as a file of its own (PLAN-E2E-CLIENTES.md, Ruling 12), which the chat then sends as
		 * any file; null when it can't be had. */
		gifFile?: (url: string) => Promise<File | null>;
		/** A conversation's: the cap of where its files go, which each is held to sealed before it's sent. */
		fileLimit?: number | null;
		/** The start of the chat, above its oldest message (ChatIntro). */
		intro?: Snippet;
		/** What the chat says of itself over its message box: a conversation's of its encrypted group (ConversationState). */
		notice?: Snippet;
		/** Set while the chat's first page has failed: an empty list says so, with Try again calling this (MessageList). */
		retryFirstPage?: (() => void) | null;
		/**
		 * Whether this chat's pane is the focused one, whose message box takes a key pressed outside any input. A chat
		 * outside the panes (the friends view's) is the one on screen.
		 */
		paneFocused?: boolean;
		/** Takes a member out of the chat's group, for its owner: its authors' menus have Remove from group. */
		onRemoveMember?: (userId: string) => Promise<void>;
	} = $props();
	// What's unsent in this chat, which stays when the user leaves it, whichever panes show it (lib/drafts.ts). The
	// message box keeps its text there, and this chat its reply and files.
	const draft = $derived(draftOf($chatDrafts, channelId));
	const replyTo = $derived(draft.replyTo);
	const replyMention = $derived(draft.replyMention);
	const pendingFiles = $derived(draft.files);
	// The names the reply bar's line gives its mentions, as a reply's quote gives them: read only while a bar shows.
	const replyNames = $derived(mentionMapOf(members));
	// The reply bar's @ is on for each new reply. key is the draft's: the chat's, or one of its threads'.
	function setReplyIn(key: string, message: Message | null) {
		changeDraft(key, { replyTo: message, replyMention: true });
	}
	function setReply(message: Message | null) {
		setReplyIn(channelId, message);
	}
	// Nobody to mention in a reply to one's own message, a webhook's, or a notice: a pin's or a call's is the room's or
	// the conversation's, not its pinner's or caller's.
	const canMention = (message: Message) =>
		message.author_id !== $currentUser?.id && !message.webhook_id && !isNotice(message);
	let chatInputRef = $state<{
		focus: () => void;
		focusAndInsert: (char: string) => void;
		addMention: (userId: string) => void;
		addQuote: (text: string) => void;
		takePress: (e: MouseEvent) => void;
	} | null>(null);
	// The message box of the thread open in this chat's list, which replies in it.
	let threadInputRef = $state<{ focus: () => void; takePress: (e: MouseEvent) => void } | null>(null);
	// What was picked from the "/" menu (a command, or one of its subcommands), which the message box gives its place to.
	let command = $state<{ entry: CommandEntry; app: SpaceCommandApplication } | null>(null);
	// Commands are for the rooms the user can write in, not for conversations.
	const canUseCommands = $derived.by(() => {
		const room = space?.rooms.find((r) => r.id === channelId);
		return !!space && !!room && hasPermission(space, room, Permission.SendMessages);
	});
	// The rooms "#" suggests; a conversation has none.
	const mentionRooms = $derived(space ? mentionableRooms(space) : []);

	// The emojis and stickers of every Space the user is in come with the session's lists (connection.ts): none is asked
	// for as a room opens.
	// Wherever the user writes, the emojis and stickers of every Space they're in, by Space: this one's first (a
	// conversation has none), then the column's pinned Spaces, then the rest.
	const emojiGroups = $derived(pickerGroups($spaceEmojis, $gatewaySpaces, navPrefs.pinned, spaceId || null));
	const stickerGroups = $derived(pickerGroups($spaceStickers, $gatewaySpaces, navPrefs.pinned, spaceId || null));

	// A command and an edit are of the chat they started in: they end on leaving it, as neither is a draft, but an edit
	// whose save went, which the chat keeps (lib/edit-box.svelte.ts, #584). Focus input when switching channels, unless
	// keyboard navigation switched them and goes on. The chat as its ID: an object around it that changes isn't another
	// chat, as a conversation's, which each message that comes replaces (#655).
	const shownChat = $derived(channelId);
	$effect(() => {
		shownChat;
		command = null;
		editingMessageId = null;
		editMessageIndex = null;
		replyMessageIndex = null;
		requestAnimationFrame(() => {
			if (!keyboard.keepNavigating) chatInputRef?.focus();
		});
	});

	function removePendingFile(key: string, index: number) {
		changeDraft(key, { files: draftOf($chatDrafts, key).files.filter((_, i) => i !== index) });
	}

	// A spoiler is a file named SPOILER_<name> (lib/spoilers): the toggle renames the file waiting to be
	// sent, so whatever sends it (a room's message, a conversation's, a retry) sends it as a spoiler.
	function toggleSpoiler(key: string, index: number) {
		changeDraft(key, {
			files: draftOf($chatDrafts, key).files.map((f, i) => (i === index ? withSpoiler(f, !isSpoiler(f.name)) : f)),
		});
	}

	// The file of a draft's strip a right-click is on, for its menu (#445): its spoiler toggle and Remove, as its buttons.
	let fileMenuFor = $state<{ key: string; index: number } | null>(null);
	function pickFile(e: MouseEvent, key: string): boolean {
		const at =
			e.target instanceof Element ? e.target.closest<HTMLElement>("[data-draft-file]")?.dataset.draftFile : null;
		if (at === undefined || at === null) return false;
		fileMenuFor = { key, index: Number(at) };
		return true;
	}
	let editingMessageId = $state<string | null>(null);
	// The edit open here: the one the person opened, else the one this chat keeps from its first save on, whatever
	// unmounted its box meanwhile (another chat, a READY's remount, its row leaving the list: #584).
	const editing = $derived(editingMessageId ?? keptIn(channelId)?.message ?? null);
	let editMessageIndex = $state<number | null>(null);
	let replyMessageIndex = $state<number | null>(null);

	$effect(() => {
		if (editing === null) {
			editMessageIndex = null;
		}
	});

	/**
	 * Opens the edit of the message (null: none) in the place of the edit open here, unless that one's save waits for its
	 * word: the chat keeps it until then, on every path (#584). Whether it opened.
	 */
	function editMessage(id: string | null): boolean {
		const open = keptIn(channelId);
		if (open && open.message === editing && open.message !== id && !open.close()) return false;
		editingMessageId = id;
		return true;
	}

	$effect(() => {
		if (replyTo === null) {
			replyMessageIndex = null;
		}
	});

	// The messages Ctrl+Shift+Up and Up in an empty message box edit: the user's own, which a notice of theirs (a pin's,
	// or a call's they placed) isn't, as nobody edits one, nor a forward of theirs (#375).
	function getOwnMessages() {
		const user = $currentUser;
		if (!user) return [];
		return [...messages]
			.filter(
				(m) =>
					m.author_id === user.id &&
					(m.content ?? "").trim() !== "" &&
					m.type !== MessageType.Voice &&
					!isSticker(m) &&
					!m.forwarded_from &&
					!isComponentsV2(m) &&
					!isLoading(m) &&
					!isNotice(m) &&
					!failedNonces.has(m.nonce ?? ""),
			)
			.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
	}

	function tryEditAtIndex(index: number) {
		const msg = getOwnMessages()[index];
		if (!msg || !editMessage(msg.id)) return false;
		editMessageIndex = index;
		return true;
	}

	function tryEditLastMessage() {
		// The user's newest message may be past what the list keeps (a jump's pages, or the window cut below its reader,
		// #865): the list goes to the present first, as the jump button takes it, and that message opens there.
		if (hasMoreMessagesBelow && onJumpToPresent) {
			const chat = channelId;
			void onJumpToPresent()
				.catch(() => false)
				.then(async (there) => {
					if (!there || chat !== channelId) return;
					await tick();
					tryEditAtIndex(0);
				});
			return true;
		}
		return tryEditAtIndex(0);
	}

	// The messages Ctrl+Up replies to: an ephemeral one isn't the room's, so nothing can reply to it, and a notice's row
	// has no Reply, which keyboard navigation's r skips too (decision 174).
	function getAllMessages() {
		return messages
			.filter((m) => !isEphemeral(m) && !isNotice(m))
			.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
	}

	function tryReplyAtIndex(index: number) {
		const msg = getAllMessages()[index];
		if (!msg) return false;
		replyMessageIndex = index;
		setReply(msg);
		return true;
	}

	function isOtherInputActive() {
		const active = document.activeElement;
		return (
			active &&
			(active.tagName === "INPUT" || active.tagName === "TEXTAREA" || (active as HTMLElement).isContentEditable)
		);
	}

	function handleGlobalKeyDown(event: KeyboardEvent) {
		// Keys pressed in a dialog or a menu (a modal, a picker, the image preview) are theirs, not the chat's.
		if (event.target instanceof Element && event.target.closest('[role="dialog"], [role="alertdialog"], [role="menu"]'))
			return;
		// Hidden (the friends view hides the panes), the chat takes no keys: they'd go into a draft nobody sees.
		if (!rootEl?.offsetParent) return;
		// Ctrl+Up and Ctrl+Down, with Shift to edit, are one chat's: the one with the focus, or else the focused pane's.
		const chatShortcut = event.ctrlKey && (event.key === "ArrowUp" || event.key === "ArrowDown");
		if (chatShortcut && !takesChatShortcut(document.activeElement, rootEl, paneFocused)) return;

		const isCtrlShiftUp = event.ctrlKey && event.shiftKey && event.key === "ArrowUp";
		const isCtrlShiftDown = event.ctrlKey && event.shiftKey && event.key === "ArrowDown";

		// Each steps on from its message, wherever the messages that came since moved it (#656).
		if (isCtrlShiftUp) {
			event.preventDefault();
			const at = stepFrom(editMessageIndex, getOwnMessages(), editing);
			tryEditAtIndex(at === null ? 0 : at + 1);
			return;
		}

		if (isCtrlShiftDown) {
			event.preventDefault();
			const at = stepFrom(editMessageIndex, getOwnMessages(), editing);
			if (at === null) return;
			if (at === 0) {
				if (editMessage(null)) editMessageIndex = null;
			} else {
				tryEditAtIndex(at - 1);
			}
			return;
		}

		const isCtrlUp = event.ctrlKey && !event.shiftKey && event.key === "ArrowUp";
		const isCtrlDown = event.ctrlKey && !event.shiftKey && event.key === "ArrowDown";

		if (isCtrlUp) {
			event.preventDefault();
			const at = stepFrom(replyMessageIndex, getAllMessages(), replyTo?.id);
			tryReplyAtIndex(at === null ? 0 : at + 1);
			return;
		}

		if (isCtrlDown) {
			event.preventDefault();
			const at = stepFrom(replyMessageIndex, getAllMessages(), replyTo?.id);
			if (at === null) return;
			if (at === 0) {
				setReply(null);
			} else {
				tryReplyAtIndex(at - 1);
			}
			return;
		}

		if (isOtherInputActive()) return;

		// Focus chat input when typing a printable character, in the focused pane only: every pane's chat hears the key,
		// and the first to take it put it in its own box, whichever pane the user was in. A command's row has no message
		// box: its keys (Space on its switch) are its own.
		if (paneFocused && chatInputRef && !event.ctrlKey && !event.metaKey && !event.altKey && event.key.length === 1) {
			event.preventDefault();
			chatInputRef?.focusAndInsert(event.key);
		}
	}

	onMount(() => window.addEventListener("keydown", handleGlobalKeyDown));
	onDestroy(() => {
		if (typeof window === "undefined") return;
		window.removeEventListener("keydown", handleGlobalKeyDown);
	});

	// What a message is sent from: a draft (key), the chat's or one of its threads', and the message it replies to, with
	// whether the reply mentions its author. The chat's message box sends its draft's reply.
	type Sending = { key: string; replyTo: Message | null; replyMention: boolean };

	async function handleSendMessage(
		content: string,
		files?: File[],
		stickerAttachmentId?: string,
		sending: Sending = { key: channelId, replyTo, replyMention },
	) {
		const nonce = crypto.randomUUID();
		const user = $currentUser;
		if (!user) return;
		const replied = sending.replyTo;

		const ref = replied
			? ({
					type: MessageReferenceType.Reply,
					message_id: replied.id,
					room_id: channelId,
				} as MessageReference)
			: undefined;
		// A reply mentions the author of the message it replies to unless the reply bar's @ is off.
		const allowedMentions: AllowedMentions | undefined = replied ? { replied_user: sending.replyMention } : undefined;
		// What a Cancel of its upload gives back to the draft. A conversation's send (onSend) keeps its own.
		const fromDraft: SentDraft = {
			text: content,
			files: files ?? [],
			replyTo: replied,
			replyMention: sending.replyMention,
		};

		setReplyIn(sending.key, null);

		if (onSend) {
			// The person may be asked first: their no gives back to the draft what the box handed over, its reply too.
			if (beforeSend && !(await beforeSend())) return putBack(channelId, nonce, fromDraft, sending.key);
			try {
				await onSend(content, nonce, ref, files, stickerAttachmentId, allowedMentions, sending.key);
			} catch (err) {
				failedNonces = new Set(failedNonces).add(nonce);
				toast(getApiError(err, t("chat_send_failed")), "error");
			}
			return;
		}

		const isoNow = new Date().toISOString();
		// The quote shows the message as the list has it, or else as it was picked: a thread's can be older than the list.
		const quoted = replied ? (messages.find((m) => m.id === replied.id) ?? replied) : null;
		const pendingAttachments =
			files?.map((f) => ({
				id: "",
				message_id: "",
				filename: f.name,
				content_type: f.type || "application/octet-stream",
				size_bytes: f.size,
				created_at: isoNow,
				pending: true,
			})) ?? [];
		const pendingMessage = {
			id: nonce,
			content,
			author_id: user.id,
			author_name: user.alias ?? user.username,
			author_avatar_url: getAvatarURL(user.id, user.avatar),
			author_is_bot: user.is_bot ?? false,
			created_at: isoNow,
			updated_at: isoNow,
			nonce,
			known_newest: newestKnownIn(channelId),
			attachments: pendingAttachments.length > 0 ? pendingAttachments : null,
			...stickerRow(stickerAttachmentId),
			...(ref && quoted
				? {
						referenced_message: {
							message_id: ref.message_id,
							content: quoted.content ?? "",
							author_id: quoted.author_id ?? "",
							// "" for an author the app doesn't know: MessageReference names them as it draws the pending copy.
							author_name: quoted.author_name,
							author_avatar: quoted.author_avatar_url ?? null,
							created_at: quoted.created_at ?? isoNow,
						},
					}
				: {}),
		} as any;

		// It shows at once, with no fade (#781): the API's copy takes its row's place a frame or two later, as a row of its
		// own, which would cut a fade short.
		channelMessages.update((all) => ({
			...all,
			[channelId]: [...(all[channelId] ?? []), pendingMessage],
		}));

		retryData.set(nonce, { files, ref, stickerAttachmentId, allowedMentions, draft: sending.key });
		const roomId = channelId;
		sendFollowed(nonce, files, (upload) =>
			sendMessage(roomId, content, nonce, ref, files, undefined, stickerAttachmentId, allowedMentions, upload),
		)
			.then((raw) => (raw === CANCELLED ? cancelled(roomId, nonce, fromDraft, sending.key) : sent(roomId, nonce)(raw)))
			.catch((err) => {
				failedNonces = new Set(failedNonces).add(nonce);
				toast(getApiError(err, t("chat_send_failed")), "error");
			});
	}

	// What follows a send of this window's that the API took: its retry data goes, and the API's copy takes the place of
	// its pending one, by its nonce, as MESSAGE_CREATE's does. That event can be missed (a connection that dropped and
	// didn't resume), and the message would stay pending. The room is the one it was sent to.
	function sent(roomId: string, nonce: string) {
		return (raw: GatewayMessage) => {
			retryData.delete(nonce);
			knowMessage(roomId, raw.id);
			const message = gatewayMessageToMessage(raw, $gatewaySpaces);
			channelMessages.update((all) => {
				const existing = all[roomId] ?? [];
				const shown = withSentMessage(existing, nonce, message);
				return shown === existing ? all : { ...all, [roomId]: shown };
			});
		};
	}

	// A send of this window's whose upload was cancelled (lib/uploads): the message leaves its room's list, and what it
	// took from the room's draft goes back (lib/drafts' putBack): its files, and its text and reply while the draft has
	// neither. When MESSAGE_CREATE has replaced it already, the message was posted after all: it stays, and nothing goes
	// back. One that comes later takes back out what's still as it went (connection.ts, lib/drafts' takeBack). into is the
	// draft the send came from: the room's, or one of its threads'.
	function cancelled(roomId: string, nonce: string, fromDraft: SentDraft, into = roomId) {
		retryData.delete(nonce);
		let sending: Message | undefined;
		channelMessages.update((all) => {
			const list = all[roomId] ?? [];
			const kept = withoutSending(list, nonce);
			if (!kept) return all;
			sending = list.find((m) => m.id === nonce);
			return { ...all, [roomId]: kept };
		});
		if (sending) putBack(roomId, nonce, withoutDeletedReply(fromDraft, sending), into);
	}

	function handleReply(message: Message) {
		// The box holds one thing at a time: a reply picked while a message is edited ends the edit, unless its save waits.
		if (editing !== null) cancelEdit();
		setReply(message);
		chatInputRef?.focus();
	}

	// A right-click menu's Mention of a member (#423), from this chat's list of members or of authors: at the end of the
	// box, which an edit gives back first, as a reply's does.
	export async function mention(userId: string) {
		if (editing !== null && cancelEdit()) await tick();
		chatInputRef?.addMention(userId);
	}

	// Quote in reply, on a message's selected text (#423): a reply to the message, the text quoted at the box's end.
	async function handleQuote(message: Message, text: string) {
		if (editing !== null && cancelEdit()) await tick();
		setReply(message);
		chatInputRef?.addQuote(text);
	}

	// An edit is made in the message's own row: its text becomes a box, with Save and Discard. An unchanged or empty
	// edit saves nothing.
	function cancelEdit(): boolean {
		return editMessage(null);
	}

	async function saveEdit(messageId: string, content: string): Promise<string | false | void> {
		const chat = channelId;
		const original = messages.find((m) => m.id === messageId)?.content;
		const trimmed = content.trim();
		if (trimmed && trimmed !== original) {
			if (onSaveEdit) {
				const saved = await Promise.resolve(onSaveEdit(messageId, trimmed)).catch((error: unknown) => {
					console.error(error);
				});
				// The person's no (a conversation's question before it goes): the box stays, with what they typed.
				if (saved === false) return false;
				// Refused, made nowhere: the box stays with what they typed, and says why (T-M1).
				if (typeof saved === "string") return saved;
			} else updateMessage(messageId, trimmed, channelId).catch(console.error);
		}
		// Done: the edit closes where it's still the one open, whichever chat this shows by now (#584).
		if (chat === channelId && editingMessageId === messageId) editingMessageId = null;
	}

	// The message box's height, for the list above it and the jump button (--composer-h): the list's newest message
	// clears the box however tall it grows, with a reply, files or several lines of text. Its height under its top
	// border (clientHeight): the line over it lies in the list's 14 px, as it did when it was a shadow above the box.
	let composerEl = $state<HTMLElement>();
	let composerHeight = $state(0);
	$effect(() => {
		const bar = composerEl;
		if (!bar || typeof ResizeObserver === "undefined") return;
		// Handed to the list, which sets it where it is read: on this root it would restyle every row with each change.
		const observer = new ResizeObserver(() => (composerHeight = bar.clientHeight));
		observer.observe(bar);
		return () => observer.disconnect();
	});

	// Esc in the message box drops the reply being written; with nothing to drop, keyboard navigation leaves the box
	// for the messages.
	function handleEscape() {
		if (replyTo) setReply(null);
		else if (layoutPrefs.keyboardNavigation) leaveMessageBox(rootEl ?? null);
	}

	// What keyboard navigation asks of this chat, when it's the focused pane's: reply to or edit the message under the
	// cursor, or go back to the message box. Only the user's own messages are edited, as their menu offers.
	let rootEl = $state<HTMLElement>();
	$effect(() => {
		const request = chatRequest.current;
		if (!request || !rootEl || !request.pane.contains(rootEl)) return;
		untrack(() => {
			chatRequest.current = null;
			if (request.kind === "write") {
				chatInputRef?.focus();
				return;
			}
			const message = messages.find((m) => m.id === request.messageId);
			if (
				!message ||
				isEphemeral(message) ||
				isNotice(message) ||
				!message.content?.trim() ||
				message.type === MessageType.Voice ||
				isSticker(message) ||
				isComponentsV2(message) ||
				isLoading(message)
			)
				return;
			if (request.kind === "reply") handleReply(message);
			else if (message.author_id === $currentUser?.id && !message.forwarded_from) editMessage(message.id);
		});
	});

	function retryMessage(message: Message) {
		if (onRetry) {
			onRetry(message);
			return;
		}
		const nonce = message.nonce!;
		const saved = retryData.get(nonce);
		const newSet = new Set(failedNonces);
		newSet.delete(nonce);
		failedNonces = newSet;
		// A voice note goes again as one: its audio, not its empty text.
		if (saved?.voiceNote) {
			sendVoiceNote(channelId, saved.voiceNote, nonce)
				.then(sent(channelId, nonce))
				.catch((err) => {
					failedNonces = new Set(failedNonces).add(nonce);
					toast(getApiError(err, t("chat_voice_note_send_failed")), "error");
				});
			return;
		}
		const roomId = channelId;
		// What a Cancel gives back: the saved data has the reply's reference, whose message is found in the room's list.
		const fromDraft: SentDraft = {
			text: message.content ?? "",
			files: saved?.files ?? [],
			replyTo: messages.find((m) => m.id === saved?.ref?.message_id) ?? null,
			replyMention: saved?.allowedMentions?.replied_user ?? true,
		};
		sendFollowed(nonce, saved?.files, (upload) =>
			sendMessage(
				roomId,
				message.content ?? "",
				nonce,
				saved?.ref,
				saved?.files,
				undefined,
				saved?.stickerAttachmentId,
				saved?.allowedMentions,
				upload,
			),
		)
			.then((raw) => (raw === CANCELLED ? cancelled(roomId, nonce, fromDraft, saved?.draft) : sent(roomId, nonce)(raw)))
			.catch((err) => {
				failedNonces = new Set(failedNonces).add(nonce);
				toast(getApiError(err, t("chat_send_failed")), "error");
			});
	}

	// A conversation's GIF, as a file of its own: sent as one once it's here.
	async function pickGif(url: string, send: (file: File) => void) {
		const file = await gifFile?.(url);
		if (file) send(file);
	}

	// A reply in the thread of root, from its draft (threadReplyTarget).
	function sendThreadReply(root: Message, content: string, files?: File[], stickerAttachmentId?: string) {
		const key = threadDraft(root.id);
		void handleSendMessage(content, files, stickerAttachmentId, {
			key,
			...threadReplyTarget(draftOf($chatDrafts, key), root),
		});
	}

	// A message of the thread of root picked to reply to: its draft's reply bar shows it, and the thread's box takes the
	// focus.
	function replyInThread(message: Message, root: Message) {
		setReplyIn(threadDraft(root.id), message);
		threadInputRef?.focus();
	}

	function handleTyping(text: string) {
		if (!text) return;
		notifyTyping(false);
	}

	// The user is typing, or recording a voice message. Their own row of the members column shows it (noteOwnTyping),
	// and nothing else: it isn't kept with the others' notices (typingUsers). The others are told at most every 3 seconds
	// in each chat, but at once when typing turns into recording or back (noticeDue).
	function notifyTyping(recording: boolean) {
		const now = Date.now();
		noteOwnTyping(channelId, recording);
		if (!noticeDue(sentNotices, channelId, recording, now)) return;
		if (recording) (sendRecording ?? (() => sendRecordingIndicator(channelId)))();
		else (sendTyping ?? (() => sendTypingIndicator(channelId)))();
	}

	function dismissFailedMessage(nonce: string) {
		if (onDismiss) {
			onDismiss(nonce);
			return;
		}
		retryData.delete(nonce);
		const newSet = new Set(failedNonces);
		newSet.delete(nonce);
		failedNonces = newSet;
		channelMessages.update((all) => ({
			...all,
			[channelId]: (all[channelId] ?? []).filter((m) => m.nonce !== nonce),
		}));
	}

	async function handleVoiceNote(blob: Blob) {
		if (onVoiceNoteOverride) {
			onVoiceNoteOverride(blob);
			return;
		}

		const nonce = crypto.randomUUID();
		const user = $currentUser;
		if (!user) return;

		const isoNow = new Date().toISOString();
		const pendingMessage = {
			id: nonce,
			content: "",
			type: MessageType.Voice,
			author_id: user.id,
			author_name: user.alias ?? user.username,
			author_avatar_url: getAvatarURL(user.id, user.avatar),
			author_is_bot: user.is_bot ?? false,
			created_at: isoNow,
			updated_at: isoNow,
			nonce,
			known_newest: newestKnownIn(channelId),
			attachments: [
				{
					id: "",
					message_id: "",
					filename: "voice-note.webm",
					content_type: "audio/webm;codecs=opus",
					size_bytes: blob.size,
					created_at: isoNow,
					pending: true,
				},
			],
		} as any;

		channelMessages.update((all) => ({
			...all,
			[channelId]: [...(all[channelId] ?? []), pendingMessage],
		}));

		retryData.set(nonce, { voiceNote: blob });
		sendVoiceNote(channelId, blob, nonce)
			.then(sent(channelId, nonce))
			.catch((err) => {
				failedNonces = new Set(failedNonces).add(nonce);
				toast(getApiError(err, t("chat_voice_note_send_failed")), "error");
			});
	}

	let fileDragOver = $state(false);

	function handleFileDragOver(e: DragEvent) {
		if (!e.dataTransfer?.types.includes("Files")) return;
		e.preventDefault();
		e.dataTransfer.dropEffect = "copy";
		fileDragOver = true;
	}

	function handleFileDragLeave(e: DragEvent) {
		const el = e.currentTarget as HTMLElement;
		if (!el.contains(e.relatedTarget as Node)) {
			fileDragOver = false;
		}
	}

	function handleFileDrop(e: DragEvent) {
		fileDragOver = false;
		if (!e.dataTransfer?.files.length) return;
		e.preventDefault();
		changeDraft(channelId, { files: [...pendingFiles, ...Array.from(e.dataTransfer.files)] });
		chatInputRef?.focus();
	}
</script>

<div
	bind:this={rootEl}
	data-chat
	class="bg-duvet-bg relative flex flex-1 flex-col overflow-hidden"
	ondragover={handleFileDragOver}
	ondragleave={handleFileDragLeave}
	ondrop={handleFileDrop}
	role="region"
	aria-label={t("chat_region_label")}
>
	{#if fileDragOver}
		<div class="bg-duvet-scrim pointer-events-none absolute inset-0 z-50 flex items-center justify-center">
			<div
				class="border-duvet-accent bg-duvet-card text-duvet-accent-text flex flex-col items-center gap-2 rounded-[20px] border-2 border-dashed px-10 py-8"
			>
				<UploadIcon size={36} strokeWidth={1.5} />
				<span class="text-sm font-medium">{t("chat_drop_files")}</span>
			</div>
		</div>
	{/if}
	<MessageList
		{messages}
		{members}
		{channelId}
		{spaceId}
		{space}
		{isInitialLoading}
		{isLoadingMore}
		{isLoadingMoreBelow}
		{hasMoreMessages}
		{hasMoreMessagesBelow}
		highlightedMessageId={replyTo?.id ?? highlightedMessageId}
		{unreadAfterMessageId}
		{onLoadMore}
		{onLoadMoreBelow}
		{onJumpToPresent}
		{onWindow}
		{composerHeight}
		{failedNonces}
		bind:isAtBottom
		{onDeleteMsg}
		bind:editingMessageId={() => editing, (id) => void editMessage(id)}
		onSaveEdit={saveEdit}
		onRetry={retryMessage}
		onDismiss={dismissFailedMessage}
		onReply={handleReply}
		onQuote={handleQuote}
		onMention={mention}
		{onRemoveMember}
		{onUnreadMark}
		{emojiGroups}
		{intro}
		{retryFirstPage}
		{threadComposer}
		onThreadReply={replyInThread}
	/>

	<!-- The message box: a bar docked over the list's foot, which scrolls under it. Its height is the list's
	     bottom padding (--composer-h), so no message hides behind it. Its last row is the strip that says who's typing
	     (TypingIndicator, #769), 20 px whether or not anyone types: it is the room under the field, where the bar has
	     no padding, and the sidebar's foot keeps as much under the profile row (SpaceNav), so the two stay level. The
	     line over it is its top border, which the bar grows 1 px up to hold. The field has no edge of its own (#803), so
	     the bar's padding round it and the strip show as the field's room: a press there goes into the box's text, as
	     one on the field's own room does (ChatInput's takePress). -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		bind:this={composerEl}
		class="bg-duvet-bg border-duvet-line absolute inset-x-0 bottom-0 z-4 flex flex-col border-t px-(--duvet-pad-x) pt-2"
		onmousedown={(e) => {
			if (e.target === e.currentTarget || (e.target as Element).closest("[data-typing-strip]"))
				chatInputRef?.takePress(e);
		}}
	>
		{@render notice?.()}
		{@render draftBars(channelId, () => chatInputRef?.focus())}
		{#if command}
			{@const active = command}
			<CommandOptions
				entry={active.entry}
				app={active.app}
				{space}
				{members}
				onSend={(data) =>
					sendCommandInteraction(channelId, active.app.id, data, {
						space,
						members,
						from: {
							name: active.app.bot.alias ?? active.app.bot.username,
							avatarUrl: getAvatarURL(active.app.bot.id, active.app.bot.avatar),
						},
					})}
				onExit={() => (command = null)}
			/>
		{:else}
			<!-- A box of its own for each chat: its text, undo steps, suggestions, pickers and recording are that chat's. -->
			{#key channelId}
				<ChatInput
					bind:this={chatInputRef}
					draftChat={channelId}
					bind:pendingFiles={() => pendingFiles, (files) => changeDraft(channelId, { files })}
					placeholder={placeholder ?? t("chat_input_placeholder_room", { room: channelName })}
					onSubmit={handleSendMessage}
					sealed={!!onSend}
					{fileLimit}
					onGif={gifFile ? (url) => void pickGif(url, (file) => handleSendMessage("", [file])) : undefined}
					onVoiceNote={handleVoiceNote}
					onRecording={() => notifyTyping(true)}
					onArrowUpWhenEmpty={tryEditLastMessage}
					onCancel={handleEscape}
					onValueChange={handleTyping}
					{members}
					rooms={mentionRooms}
					{emojiGroups}
					{stickerGroups}
					spaceId={spaceId || null}
					loadCommands={canUseCommands ? () => getSpaceCommands(spaceId) : undefined}
					onCommand={(entry, app) => (command = { entry, app })}
					autofocus={!keyboard.keepNavigating}
				/>
			{/key}
		{/if}
		<TypingIndicator {channelId} />
	</div>
</div>

<!-- Over a message box, the chat's or a thread's (key): the draft's strips, the message it replies to and its files.
     focus gives the box the focus back. -->
{#snippet draftBars(key: string, focus: () => void)}
	{@const pending = draftOf($chatDrafts, key)}
	{#if pending.replyTo}
		{@const replyTo = pending.replyTo}
		{@const own = pending.replyTo.author_id === $currentUser?.id}
		<!-- A right-click shows the message it replies to, and has the bar's @ and its Cancel (#445). As the bar's
		     buttons, it gives the box the focus back. -->
		<ContextMenu
			onCloseAutoFocus={(e) => {
				e.preventDefault();
				focus();
			}}
		>
			{#snippet target(props)}
				<div {...props} class="text-duvet-ink2 flex items-center gap-2 px-1.5 pb-2 text-[12.5px] leading-[1.2]">
					<ReplyIcon size={14} class="shrink-0" />
					<span class="shrink-0"
						><Rich
							key="chat_reply_to"
							values={{ own: own ? "yes" : "no", name: authorLabel(replyTo) }}
							tags={{ b: replyAuthor }}
						/></span
					>
					<!-- The message's text as its quote draws it, emojis, mentions and markdown included (#819) -->
					<span class="msg-content font-content min-w-0 flex-1 truncate {messageTextClass()}"
						>{@html renderMarkdownLine(replyTo.content ?? "", replyNames, $everyEmoji, $roomNames)}</span
					>
					{#if canMention(replyTo)}
						<!-- Whether the reply mentions the author of the message it replies to -->
						<button
							type="button"
							class="flex h-[26px] shrink-0 items-center gap-0.5 rounded-lg px-1.5 text-[11.5px] font-semibold transition-colors motion-reduce:transition-none {pending.replyMention
								? 'bg-duvet-accent-tint text-duvet-accent-text'
								: 'text-duvet-ink2 hover:bg-duvet-hover hover:text-duvet-ink'}"
							onclick={() => {
								changeDraft(key, { replyMention: !pending.replyMention });
								focus();
							}}
							aria-pressed={pending.replyMention}
							aria-label={t("chat_reply_mention_label", { name: authorLabel(replyTo) })}
							title={pending.replyMention
								? t("chat_reply_mention_on_hint", { name: authorLabel(replyTo) })
								: t("chat_reply_mention_off_hint", { name: authorLabel(replyTo) })}
							><AtIcon size={13} />{pending.replyMention
								? t("chat_reply_mention_on")
								: t("chat_reply_mention_off")}</button
						>
					{/if}
					<IconButton
						label={t("chat_reply_cancel")}
						title={t("chat_reply_cancel")}
						size="sm"
						onclick={() => setReplyIn(key, null)}
					>
						<CloseIcon size={14} />
					</IconButton>
				</div>
			{/snippet}
			<MenuItem
				icon={JumpIcon}
				onSelect={() =>
					jumpToMessageRequest.set({ id: crypto.randomUUID(), ...messageIn({ spaceId, channelId }, replyTo.id) })}
				>{t("chat_jump_to_message")}</MenuItem
			>
			{#if canMention(replyTo)}
				<MenuItem
					icon={AtIcon}
					checked={pending.replyMention}
					onSelect={() => changeDraft(key, { replyMention: !pending.replyMention })}
					>{t("chat_reply_mention_label", { name: authorLabel(replyTo) })}</MenuItem
				>
			{/if}
			<MenuSeparator />
			<MenuItem icon={CloseIcon} onSelect={() => setReplyIn(key, null)}>{t("chat_reply_cancel")}</MenuItem>
		</ContextMenu>
	{/if}
	{#if pending.files.length > 0}
		<!-- A right-click on a file has its spoiler toggle and Remove, as its buttons, which give the box the focus back. -->
		<ContextMenu
			onCloseAutoFocus={(e) => {
				e.preventDefault();
				focus();
			}}
		>
			{#snippet target(props)}
				<div
					{...withoutLongPress(props)}
					class="flex flex-wrap gap-1.5 px-0.5 pb-2"
					oncontextmenu={(e) => {
						if (pickFile(e, key)) (props.oncontextmenu as ((e: MouseEvent) => void) | undefined)?.(e);
					}}
				>
					{#each pending.files as file, i}
						{@const name = displayName(file.name)}
						{@const spoiler = isSpoiler(file.name)}
						<div
							data-draft-file={i}
							class="bg-duvet-card shadow-duvet-raised flex h-8 max-w-60 items-center gap-1.5 rounded-xl pr-1 pl-2.5"
						>
							<span class="text-duvet-ink truncate text-xs font-medium">{name}</span>
							<span class="text-duvet-ink2 shrink-0 text-[11px] tabular-nums">{chatFileSize(file.size)}</span>
							<button
								class="grid size-6 shrink-0 place-items-center rounded-md transition-colors motion-reduce:transition-none {spoiler
									? 'bg-duvet-accent-tint text-duvet-accent-text'
									: 'text-duvet-ink2 hover:bg-duvet-hover hover:text-duvet-ink'}"
								onclick={() => {
									toggleSpoiler(key, i);
									focus();
								}}
								aria-pressed={spoiler}
								aria-label={t("chat_file_spoiler_label", { name })}
								title={spoiler ? t("chat_file_spoiler_remove") : t("chat_file_spoiler_mark")}
							>
								{#if spoiler}
									<EyeOffIcon class="size-3.5" />
								{:else}
									<EyeIcon class="size-3.5" />
								{/if}
							</button>
							<button
								class="text-duvet-ink2 hover:bg-duvet-hover hover:text-duvet-ink grid size-6 shrink-0 place-items-center rounded-md transition-colors motion-reduce:transition-none"
								onclick={() => {
									removePendingFile(key, i);
									focus();
								}}
								aria-label={t("chat_file_remove", { name })}
							>
								<CloseIcon class="size-3.5" />
							</button>
						</div>
					{/each}
				</div>
			{/snippet}
			{@const picked = fileMenuFor?.key === key ? pending.files[fileMenuFor.index] : undefined}
			{#if picked && fileMenuFor}
				{@const index = fileMenuFor.index}
				{@const spoiler = isSpoiler(picked.name)}
				<MenuItem icon={spoiler ? EyeOffIcon : EyeIcon} onSelect={() => toggleSpoiler(key, index)}>
					{spoiler ? t("chat_file_spoiler_remove") : t("chat_file_spoiler_mark")}
				</MenuItem>
				<MenuItem icon={CloseIcon} onSelect={() => removePendingFile(key, index)}>
					{t("chat_file_remove", { name: displayName(picked.name) })}
				</MenuItem>
			{/if}
		</ContextMenu>
	{/if}
{/snippet}

<!-- The message box of the thread of root open in this chat's list, which replies in it (sendThreadReply): its own
     draft (threadDraft), with its reply bar and files, and the message box's suggestions and pickers, without a voice
     note, which replies to nothing, nor a command. -->
{#snippet threadComposer(root: Message)}
	{@const key = threadDraft(root.id)}
	<!-- Its padding round the field is the field's room, as the bar's is (#803): a press there goes into the text. -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="border-duvet-line relative flex shrink-0 flex-col border-t px-4 pt-2 pb-3"
		onmousedown={(e) => {
			if (e.target === e.currentTarget) threadInputRef?.takePress(e);
		}}
	>
		{@render draftBars(key, () => threadInputRef?.focus())}
		{#key key}
			<ChatInput
				bind:this={threadInputRef}
				draftChat={key}
				bind:pendingFiles={() => draftOf($chatDrafts, key).files, (files) => changeDraft(key, { files })}
				placeholder={t("chat_thread_placeholder")}
				onSubmit={(content, files, sticker) => sendThreadReply(root, content, files, sticker)}
				sealed={!!onSend}
				{fileLimit}
				onGif={gifFile ? (url) => void pickGif(url, (file) => sendThreadReply(root, "", [file])) : undefined}
				onValueChange={handleTyping}
				{members}
				rooms={mentionRooms}
				{emojiGroups}
				{stickerGroups}
				spaceId={spaceId || null}
				autofocus
			/>
		{/key}
	</div>
{/snippet}

<!-- The author of the message a draft replies to, or yourself, in the reply's strip. -->
{#snippet replyAuthor(text: string)}<span class="text-duvet-ink font-semibold">{text}</span>{/snippet}
