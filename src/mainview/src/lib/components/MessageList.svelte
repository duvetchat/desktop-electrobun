<script lang="ts">
	import { isSticker, onlySticker } from "$lib/default-stickers";
	import { hasPermission, mentionableRooms, Permission } from "$lib/permissions";
	import { onDestroy, onMount, tick, untrack, type Snippet } from "svelte";
	import { SvelteSet } from "svelte/reactivity";
	import {
		ArrowDown as ArrowDownIcon,
		Copy as CopyIcon,
		MessageSquareShare as JumpIcon,
		RotateCcw as RetryIcon,
		X as DismissIcon,
		Ellipsis as EllipsisIcon,
		Eye as EyeIcon,
		Forward as ForwardIcon,
		Link as LinkIcon,
		LoaderCircle as SpinnerIcon,
		MessagesSquare as ThreadIcon,
		Pencil as PencilIcon,
		History as HistoryIcon,
		Phone as PhoneIcon,
		PhoneMissed as PhoneMissedIcon,
		Pin as PinIcon,
		PinOff as PinOffIcon,
		Reply as ReplyIcon,
		Trash2 as TrashIcon,
		User as UserIcon,
		Users as UsersIcon,
	} from "@lucide/svelte";
	import SmilePlusIcon from "$lib/components/ui/icons/SmilePlus.svelte";
	import InlineMessageEditor from "$lib/components/InlineMessageEditor.svelte";
	import { deleteMessage, getMessageThread, pinRoomMessage, unpinRoomMessage } from "$lib/api/messages";
	import { sendComponentInteraction, type ComponentUse } from "$lib/api/interactions";
	import {
		getConversationMessageThread,
		pinConversationMessage,
		unpinConversationMessage,
		type DirectMessage,
	} from "$lib/api/conversations";
	import { confirmAction } from "$lib/stores/confirm.svelte";
	import { keyboard } from "$lib/keyboard.svelte";
	import { rowKey, rowToward, staysWithRow, tabStop } from "$lib/message-focus";
	import { reducedMotion } from "$lib/motion";
	import { DropdownMenu, Popover } from "bits-ui";
	import { claimLayer, layerStyle, releaseLayer } from "$lib/overlay-layers";
	import { held, motionMs } from "$lib/motion";
	import { cubicIn } from "svelte/easing";
	import { scale } from "svelte/transition";
	import {
		currentUser,
		jumpToMessageRequest,
		pinsPanelRequest,
		gatewaySpaces,
		pageShown,
		pageVisible,
		conversations,
		dropEphemeral,
		friendsReady,
		openRoomMention,
		onOpenElsewhere,
		reactorsRequest,
		lastReadConvs,
		everyEmoji,
		activeCall,
		conversationsWithCalls,
		ownCallsRinging,
	} from "$lib/stores.svelte";
	import { toggleReaction } from "$lib/api/reactions";
	import { arrival, arrivalAction, listEnd, rowFades } from "$lib/arrivals";
	import { callNotice } from "$lib/call-notices";
	import { copyCode } from "$lib/code-copy";
	import { canForward, forwardRequest } from "$lib/forward";
	import { t } from "$lib/i18n";
	import { formatNumber, formatRelativeTime } from "$lib/i18n/format";
	import { belowIndicator } from "$lib/jumps";
	import { keyHeading, WINDOW_REST_MS, windowEnds, windowRows, type Heading } from "$lib/message-window";
	import { conversationThread, threadNow } from "$lib/threads";
	import { contentOf, want } from "$lib/e2e/conversation-content.svelte";
	import { sharedLine } from "$lib/e2e/sharing";
	import WaitingMessage from "$lib/components/e2e/WaitingMessage.svelte";
	import { keepPlace, takePlace } from "$lib/kept-places";
	import { largeEmojis, renderEmoji } from "$lib/emoji";
	import { mentionMapOf, sameNames } from "$lib/markdown";
	import { reactedWith, reactionKey } from "$lib/reactions";
	import { emojiUsed, quickReactions, recentEmoji } from "$lib/recent-emoji";
	import { nameColors } from "$lib/name-colors";
	import { clockTime, dayLabel, groupShapes, headTime, shortClockTime } from "$lib/message-groups";
	import { messageLayout } from "$lib/stores/message-layout.svelte";
	import {
		PRISM_BUBBLE,
		PRISM_LIGHT,
		PRISM_RIM,
		PRISM_WASH,
		PRISM_WASH_RUN,
		placePrismsIn,
		slidePrismsIn,
	} from "$lib/prism";
	import {
		MESSAGE_BODY,
		MESSAGE_CARD,
		MESSAGE_BUBBLE,
		MESSAGE_BUBBLE_FAILED,
		MESSAGE_BUBBLE_HIGHLIGHT,
		MESSAGE_BUBBLE_OTHER,
		MESSAGE_BUBBLE_OWN,
		MESSAGE_EMOJI_ONLY,
		MESSAGE_FLAT,
	} from "$lib/message-styles";

	import {
		gatewayMessageToMessage,
		isComponentsV2,
		isEphemeral,
		isLoading,
		isNotice,
		mentionsByReply,
		messageText,
		previewReplacesText,
	} from "$lib/types";
	import {
		authorLabel,
		MessageType,
		type MemberOnSidebar,
		type GatewaySpace,
		type Message,
		type SpaceEmoji,
	} from "$lib/types";
	import type { PickerGroup } from "$lib/space-emojis";

	import AuthorTag from "$lib/components/AuthorTag.svelte";
	import StatusEmoji from "$lib/components/StatusEmoji.svelte";
	import DeferredResponse from "$lib/components/DeferredResponse.svelte";
	import MessageCards from "$lib/components/MessageCards.svelte";
	import MessageReactions from "$lib/components/MessageReactions.svelte";
	import MessageReference from "$lib/components/MessageReference.svelte";
	import MessageText from "$lib/components/MessageText.svelte";
	import MessageAttachments from "$lib/components/MessageAttachments.svelte";
	import MessageComponents from "$lib/components/MessageComponents.svelte";
	import MessagePreview from "$lib/components/MessagePreview.svelte";
	import MascotPeek from "$lib/components/MascotPeek.svelte";
	import Rich from "$lib/components/Rich.svelte";
	import UserAvatar from "$lib/components/UserAvatar.svelte";
	import ContextMenu from "$lib/components/ui/ContextMenu.svelte";
	import IconButton from "$lib/components/ui/IconButton.svelte";
	import Sheet from "$lib/components/ui/Sheet.svelte";
	import MenuItem from "$lib/components/ui/MenuItem.svelte";
	import MenuSeparator from "$lib/components/ui/MenuSeparator.svelte";
	import MenuSub from "$lib/components/ui/MenuSub.svelte";
	import { buttonClass, countBadgeClass, FLOATING_CARD, MENU_PANEL } from "$lib/components/ui/recipes";
	import EmojiPicker from "$lib/components/EmojiPicker.svelte";
	import ImagePreview from "$lib/components/ImagePreview.svelte";
	import MemberProfilePopover from "$lib/components/MemberProfilePopover.svelte";
	import MemberMenu from "$lib/components/MemberMenu.svelte";
	import MentionProfile from "$lib/components/MentionProfile.svelte";
	import MessagePartItems from "$lib/components/MessagePartItems.svelte";
	import { getApiError } from "$lib/api/api";
	import { toast } from "$lib/stores/toast.svelte";
	import { get } from "svelte/store";
	import { callBackAction } from "$lib/call-history";
	import { failedMenu, menuPart, noticeMenu, repliedInThread, type MessagePart } from "$lib/context-menus";
	import { leftToDefault, withoutLongPress } from "$lib/default-menu";
	import { messageIn } from "$lib/jumps";
	import { personOf, type MenuPerson } from "$lib/member-menu";
	import { takeQuotes } from "$lib/quotes";
	import { duvetLinkUrl } from "$lib/urls";
	import { callBack } from "$lib/voice";

	let {
		messages,
		members = [],
		channelId = "",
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
		composerHeight = 0,
		onRetry = () => {},
		onDismiss = () => {},
		onReply = undefined,
		onDeleteMsg = undefined,
		failedNonces = new Set<string>(),
		editingMessageId = $bindable<string | null>(null),
		onSaveEdit = undefined,
		isAtBottom = $bindable(true),
		onUnreadMark = undefined,
		emojiGroups = [],
		intro = undefined,
		retryFirstPage = null,
		threadComposer = undefined,
		onThreadReply = undefined,
		onQuote = undefined,
		onMention = undefined,
		onRemoveMember = undefined,
	}: {
		messages: Message[];
		members?: MemberOnSidebar[];
		channelId?: string;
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
		/** Takes the list from a jump's pages to the present (the newest messages); true once it's there. */
		onJumpToPresent?: () => Promise<boolean>;
		/**
		 * Cuts the chat's list to its messages from `from` to `to` (by ID, an open end where null) once its reader rests:
		 * what they see and WINDOW_MARGIN more the way they were going (lib/message-window.ts, #865).
		 */
		onWindow?: (from: string | null, to: string | null) => void;
		/** The message box's height in px, which the list's foot and the jump button clear (--composer-h); 0 while unknown. */
		composerHeight?: number;
		onRetry?: (message: Message) => void;
		onDismiss?: (nonce: string) => void;
		onReply?: (message: Message) => void;
		onDeleteMsg?: (messageId: string) => Promise<void> | void;
		failedNonces?: Set<string>;
		/** The message being edited in its own row: its text becomes a box, and its hover bar goes. */
		editingMessageId?: string | null;
		/** Saves the edit of a message, in its own row: words for a refusal, false for the person's no. */
		onSaveEdit?: (messageId: string, content: string) => void | string | false | Promise<void | string | false>;
		isAtBottom?: boolean;
		onUnreadMark?: (messageId: string) => void;
		/** The custom emojis of every Space the user is in, by Space, as the reaction pickers show them. */
		emojiGroups?: PickerGroup<SpaceEmoji>[];
		/** Shown above the oldest message once there's nothing older to load, and alone in a chat with no messages. */
		intro?: Snippet;
		/**
		 * Set while the chat's first page has failed: with nothing of the chat here, the list says so, with Try again,
		 * which calls this, rather than showing the chat's start.
		 */
		retryFirstPage?: (() => void) | null;
		/** The message box of a thread (its root), under the thread's messages: it replies in the thread. */
		threadComposer?: Snippet<[Message]>;
		/** A message of the thread of root picked to reply to, from the thread. */
		onThreadReply?: (message: Message, root: Message) => void;
		/** Quote in reply, on a message's selected text (the default right-click menu): a reply to it, the text quoted. */
		onQuote?: (message: Message, text: string) => void;
		/** An author's Mention, in the chat's message box. */
		onMention?: (userId: string) => void;
		/** Takes an author out of the chat's group, for its owner. */
		onRemoveMember?: (userId: string) => Promise<void>;
	} = $props();

	// ── State ──────────────────────────────────────────────────────────────────
	let scrollEl: HTMLElement;
	// The list's newest end as the new-message effect last saw it.
	let prevEnd = listEnd([]);
	// Whether newer messages were still to load below (after a jump) when the new-message effect last ran: the last
	// page to load there comes with hasMoreMessagesBelow already off, so the list as it was before it is what tells.
	let newerBelow = false;
	// Non-reactive snapshot — updated by handleScroll, read by the new-message
	// effect BEFORE the DOM mutation triggers a synchronous scroll event that
	// would flip isAtBottom to false in flex-col-reverse.
	let wasAtBottom = true;
	// Newest confirmed message ID the user has seen (updated only while at bottom & visible).
	let lastSeenMsgId = "";
	let deletingMessageId = $state<string | null>(null);
	// The profile a click on an author's name or avatar opens, beside what was clicked: one popover for the list. A second
	// click on the same one closes it, whichever comes first: the click, with the profile still open, or the popover's own
	// closing on that press outside it (profileClosed), after which the click doesn't open it again.
	let profileFor = $state.raw<{ member: MemberOnSidebar; anchor: HTMLElement } | null>(null);
	let profileClosed: { anchor: HTMLElement; at: number } | null = null;
	function openProfile(member: MemberOnSidebar | undefined, anchor: HTMLElement) {
		if (!member) return;
		if (profileFor?.anchor === anchor) {
			profileFor = null;
			profileClosed = null;
			return;
		}
		const justClosed = profileClosed?.anchor === anchor && performance.now() - profileClosed.at < 500;
		profileClosed = null;
		if (!justClosed) profileFor = { member, anchor };
	}
	function closeProfile() {
		if (profileFor) profileClosed = { anchor: profileFor.anchor, at: performance.now() };
		profileFor = null;
	}
	// An author's Profile, from their menu: beside the avatar right-clicked, or from a message's menu beside that
	// message's avatar, or the message itself where it has none (a direct conversation's bubbles).
	function openAuthorProfile(member: MemberOnSidebar, anchor: HTMLElement | null, messageId?: string) {
		const row = messageId ? scrollEl.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(messageId)}"]`) : null;
		const at = anchor ?? row?.querySelector<HTMLElement>("[data-author-menu]") ?? row;
		if (at && profileFor?.anchor !== at) openProfile(member, at);
	}
	let mentionProfile: MentionProfile;
	const openMention = (e: MouseEvent) => mentionProfile.open(e);

	// The menu a right-click opens, one for the whole list: a message's, its author's from their avatar or their name
	// (beside which its Profile opens), or a part of its text's (#445: a mention, a room's, a link's chip, an emoji, a code
	// block). A message's More button opens the same items from the hover bar (moreMenuFor: its bar stays while its menu
	// is open).
	type MenuTarget =
		| { kind: "message"; id: string }
		| { kind: "author"; userId: string; anchor: HTMLElement }
		| { kind: "part"; part: MessagePart };
	let menuTarget = $state<MenuTarget | null>(null);
	let menuOpen = $state(false);
	let moreMenuFor = $state<string | null>(null);
	// The More menu leaving (#822), by the mark that outlasts its exit (lib/motion.ts): its message's bar, where its root
	// is, and its layer stay until it has gone.
	let moreMenuHold = $state<HTMLElement | null>(null);
	const moreMenuShown = $derived(moreMenuFor ?? moreMenuHold?.dataset.message ?? null);
	// The More menu's layer, claimed as it opens as ui/Menu.svelte's is: its author submenu, which claims the next,
	// is then in front of it wherever it lands (lib/overlay-layers.ts).
	const moreMenuLayer = $derived(moreMenuShown ? claimLayer() : 0);
	$effect(() => {
		const mine = moreMenuLayer;
		if (mine) return () => releaseLayer(mine);
	});
	const menuMessage = $derived.by(() => {
		const target = menuTarget;
		return target?.kind === "message" ? messages.find((m) => m.id === target.id) : undefined;
	});

	// What a right-click is on, and whether the list's menu is for it. A link, a picture, a video and the selected text
	// under the pointer have the default menu (DefaultContextMenu: open or copy the link, copy the picture, copy or quote
	// the selection); what has a menu of its own (a reaction, a card, a player, a quote) took it already. A message being
	// sent has no menu; one that failed has Retry, Copy text and Dismiss, a bot's ephemeral one Dismiss, and a notice what
	// its row offers (#445). A webhook's avatar and name have none.
	function pickMenu(e: MouseEvent): boolean {
		const el = e.target instanceof Element ? e.target : null;
		if (!el) return false;
		const anchor = el.closest<HTMLElement>("[data-author-menu]");
		const author = anchor?.dataset.authorMenu;
		if (anchor && author !== undefined) {
			if (author === "") return false;
			menuTarget = { kind: "author", userId: author, anchor };
			return true;
		}
		if (leftToDefault(e)) return false;
		const part = menuPart(el, { x: e.clientX, y: e.clientY }, $gatewaySpaces);
		if (part) {
			menuTarget = { kind: "part", part };
			return true;
		}
		const id = el.closest<HTMLElement>("[data-message-id]")?.dataset.messageId;
		const message = id ? messages.find((m) => m.id === id) : undefined;
		if (!message || (message.id === message.nonce && !failedNonces.has(message.nonce ?? ""))) return false;
		if (isNotice(message) && !noticeMenuOf(message)) return false;
		menuTarget = { kind: "message", id: message.id };
		return true;
	}

	// What a notice's row offers (lib/context-menus.ts): a pin's message and the pins, a call's call button as the call
	// history's, and Delete for whoever may.
	function noticeMenuOf(message: Message) {
		const conversation = isConversation ? $conversations.find((c) => c.id === channelId) : undefined;
		const action = conversation
			? callBackAction(conversation.id, $conversationsWithCalls, $ownCallsRinging, $activeCall)
			: null;
		return noticeMenu(message, { delete: canDeleteNotices, callBack: action });
	}

	// A call notice's Call or Join, as the call history's button does.
	function callBackHere() {
		const conversation = $conversations.find((c) => c.id === channelId);
		if (conversation) callBack(conversation);
	}

	// A member's name as the list shows them, by their user ID: the start of the ID for one it doesn't know.
	const memberName = (userId: string) => members.find((m) => m.id === userId)?.username ?? userId.slice(0, 8);

	// The custom status whose emoji goes after an author's name (#845): the member's, which USER_UPDATE keeps current,
	// else (one who left, or whose page isn't here) the one their message brought.
	const authorStatus = (message: Message) => members.find((m) => m.id === message.author_id) ?? message.author_status;

	// The author a menu is about, as the member menu takes them: the member the list has, else (one who left, or whose
	// page isn't here) the name their message has.
	function authorOf(userId: string): MenuPerson {
		const member = members.find((m) => m.id === userId);
		if (member) return personOf(member, space);
		const user = space?.users.find((u) => u.id === userId);
		const written = messages.find((m) => m.author_id === userId);
		return {
			id: userId,
			memberId: "",
			name: written ? authorLabel(written) : "",
			isBot: user?.is_bot ?? false,
			flags: user ? { flags: user.flags ?? 0, badges: user.badges ?? 0 } : null,
		};
	}

	// A selection of a message's text is quoted from the default right-click menu into this chat's box, as a reply to
	// it: a message a reply can be to (not one being sent, a bot's ephemeral one or a notice).
	const quotable = (id: string) => {
		const message = messages.find((m) => m.id === id);
		return !!message && message.id !== message.nonce && !isEphemeral(message) && !isNotice(message) ? message : null;
	};
	onMount(() => {
		if (!onQuote) return;
		return takeQuotes({
			el: scrollEl,
			takes: (id) => !!quotable(id),
			quote: (id, text) => {
				const message = quotable(id);
				if (message) onQuote?.(message, text);
			},
		});
	});

	let threadModalOpen = $state(false);
	let threadLoading = $state(false);
	let threadError = $state("");
	let threadMessages = $state.raw<Message[]>([]);
	// A conversation's thread as the API answers it: its rows become messages as they draw, as the list's do (#613).
	let threadRows = $state.raw<DirectMessage[]>([]);
	let threadRootMessage = $state.raw<Message | null>(null);
	// The thread as it is now, with the replies the list has since it loaded, the user's own being sent among them. A
	// conversation's messages and their quotes come without their text, which this device's database holds: asked for
	// as the thread draws, so a row its list let go is read again.
	const threadShown = $derived.by(() => {
		if (spaceId) return threadNow(threadMessages, messages);
		const quoted = threadRows.flatMap((m) => m.referenced_message?.message_id ?? []);
		want(channelId, [...threadRows.map((m) => m.id), ...quoted]);
		const inConversation = $conversations.find((c) => c.id === channelId)?.members ?? [];
		return threadNow(conversationThread(threadRows, inConversation, contentOf(channelId, $currentUser?.id)), messages);
	});
	// A reply that comes while the thread shows goes at its end, which scrolls into view.
	let threadScrollEl = $state<HTMLElement | null>(null);
	let threadCount = 0;
	$effect(() => {
		const count = threadShown.length;
		const grew = threadCount > 0 && count > threadCount;
		threadCount = count;
		if (grew) void tick().then(() => threadScrollEl?.scrollTo({ top: threadScrollEl.scrollHeight }));
	});
	// A thread's menu (#445), one for its messages: a part of a message's text (as the list's), or a message's own items,
	// Reply as its button, then Jump to message, Copy message link and Copy text. A message being sent has none.
	type ThreadMenu = { kind: "message"; message: Message } | { kind: "part"; part: MessagePart };
	let threadMenu = $state.raw<ThreadMenu | null>(null);
	function pickThreadMenu(e: MouseEvent): boolean {
		const el = e.target instanceof Element ? e.target : null;
		if (!el || e.defaultPrevented || leftToDefault(e)) return false;
		const part = menuPart(el, { x: e.clientX, y: e.clientY }, $gatewaySpaces);
		if (part) {
			threadMenu = { kind: "part", part };
			return true;
		}
		const id = el.closest<HTMLElement>("[data-thread-message]")?.dataset.threadMessage;
		const message = id ? threadShown.find((m) => m.id === id) : undefined;
		if (!message || message.id === message.nonce) return false;
		threadMenu = { kind: "message", message };
		return true;
	}
	const threadLink = (message: Message) => messageIn({ spaceId, channelId }, message.id);

	// What a thread's message opens elsewhere (its quote's message, a link's chip or card, an invite, who reacted) would
	// show under the thread: the thread closes first.
	onMount(() => onOpenElsewhere(() => (threadModalOpen = false)));
	let now = $state(Date.now());
	let intervalId: number;

	// The room's name, for the players' "now playing" (none in a conversation).
	const channelName = $derived(space?.rooms.find((r) => r.id === channelId)?.name ?? "");

	// How long ago a message was edited, in words ("yesterday" rather than "1 day ago"), in the app's language.
	const RELATIVE: Intl.RelativeTimeFormatOptions = { numeric: "auto" };

	// ── Load-more on scroll ───────────────────────────────────────────────────
	// Blocked until the visit is placed (placeVisit): before that, a scroll event (the skeleton→messages
	// swap fires one) would set isAtBottom from a position that isn't the visit's yet.
	let scrollUnlocked = false;

	function handleScroll() {
		if (!scrollEl) return;

		// In flex-col-reverse, scrollTop=0 means the user is at the visual bottom (newest messages).
		if (scrollUnlocked) {
			const val = scrollEl.scrollTop >= -50;
			isAtBottom = val;
			wasAtBottom = val;
		}
		// The jump button shows from 320 px above the bottom; told only when it changes, not with every scroll event.
		const far = scrollEl.scrollTop < -JUMP_BUTTON_FROM;
		if (far !== farFromBottom) farFromBottom = far;
		if (prisms.size > 0) slidePrisms();

		const scrollRect = scrollEl.getBoundingClientRect();

		if (!isLoadingMore && hasMoreMessages) {
			const sentinelTop = scrollEl.querySelector("[data-sentinel-top]");
			if (sentinelTop) {
				const r = sentinelTop.getBoundingClientRect();
				if (r.top < scrollRect.bottom && r.bottom > scrollRect.top) {
					void onLoadMore();
				}
			}
		}

		if (hasMoreMessagesBelow) checkBelow();
		if (barTop !== null && scrollEl.scrollTop !== barTop) {
			head(scrollEl.scrollTop < barTop ? "up" : "down");
			barTop = scrollEl.scrollTop;
		}
		restSoon();
	}

	// ── The window (#865) ─────────────────────────────────────────────────────
	// Which way the reader goes, toward older messages ("up") or newer ones ("down"), from what they do: the wheel, a
	// key, a finger, the scrollbar. Never from the list moving by itself (a page going in, an image loading), which the
	// browser does by scrolling it too.
	let heading: Heading = "up";
	let touchY: number | null = null;
	// Where the list was as a press on its own box (its scrollbar) last moved it, while the press goes on.
	let barTop: number | null = null;
	let restTimer: ReturnType<typeof setTimeout> | undefined;

	// Up the list, the reader takes it from its divider too, where it's kept no more (keepAtLine).
	function head(to: Heading) {
		heading = to;
		if (to === "up") atLine = false;
	}
	function headWheel(e: WheelEvent) {
		if (e.deltaY !== 0) head(e.deltaY < 0 ? "up" : "down");
	}
	function headKey(e: KeyboardEvent) {
		// Not the caret's keys in an edit's box.
		if (e.target instanceof HTMLElement && e.target.isContentEditable) return;
		const to = keyHeading(e.key, e.shiftKey);
		if (to) head(to);
	}
	function headTouch(e: TouchEvent) {
		const y = e.touches[0]?.clientY;
		if (y === undefined) return;
		// A finger going down the screen takes the list up, to older messages.
		if (touchY !== null && y !== touchY) head(y > touchY ? "up" : "down");
		touchY = y;
	}
	onMount(() => {
		const done = () => (barTop = null);
		window.addEventListener("pointerup", done);
		window.addEventListener("pointercancel", done);
		return () => {
			window.removeEventListener("pointerup", done);
			window.removeEventListener("pointercancel", done);
			clearTimeout(restTimer);
		};
	});

	function restSoon() {
		if (!onWindow) return;
		clearTimeout(restTimer);
		restTimer = setTimeout(rest, WINDOW_REST_MS);
	}

	// A row the window keeps wherever it is: one whose player plays (a framed player, a video or a sound), or that holds
	// the keyboard's focus. A click's focus keeps no row: a message clicked and scrolled away from kept every row between
	// it and the window (#876), and the page takes the focus back as the row goes.
	function mustStay(row: HTMLElement) {
		const keyed = focusedMessageId === row.dataset.messageId && row.contains(document.activeElement);
		if (keyed || row.querySelector("iframe")) return true;
		// The last message read while the page is hidden: the list goes to the line after it as the page shows again.
		if (!get(pageShown) && row.dataset.messageId === unreadAfterMessageId) return true;
		return [...row.querySelectorAll<HTMLMediaElement>("video, audio")].some((media) => !media.paused);
	}

	// Once the reader rests, the chat's list keeps the messages they see and WINDOW_MARGIN more the way they were going,
	// toward older or newer messages, and the one past them the other way, which keeps the loading row out of view; at
	// its bottom, all of its bottom and WINDOW_MARGIN more above. The others go from
	// it (onWindow), and load again, with the list's loading row, as the reader comes back to them. Not while a page is on
	// its way, an edit or a thread is open or text is selected in the list, nor before the visit is placed or while the
	// list is hidden. The reader stays where they are: the first message in view goes back where it was. `ahead` is how
	// many it keeps the way the reader goes, WINDOW_MARGIN when left out.
	function rest(ahead?: number) {
		if (!onWindow || gone || !scrollEl || scrollEl.clientHeight === 0) return;
		if (placedFor !== channelId || !scrollUnlocked || isInitialLoading || isLoadingMore || isLoadingMoreBelow) return;
		if (editingMessageId || threadModalOpen) return;
		const selection = document.getSelection();
		if (selection && !selection.isCollapsed && scrollEl.contains(selection.anchorNode)) return;
		const rows = [...scrollEl.querySelectorAll<HTMLElement>("[data-message-id]")];
		const view = scrollEl.getBoundingClientRect();
		const first = rows.findIndex((row) => row.getBoundingClientRect().bottom > view.top);
		const last = rows.findLastIndex((row) => row.getBoundingClientRect().top < view.bottom);
		const atBottom = scrollEl.scrollTop >= -50;
		const kept = windowRows(rows.length, first, last, heading, atBottom, (row) => mustStay(rows[row]!), ahead);
		if (!kept) return;
		const listed = new Set(sortedMessages.flatMap((m) => (m.id === m.nonce || isEphemeral(m) ? [] : [m.id])));
		const ends = windowEnds(
			rows.map((row) => row.dataset.messageId ?? ""),
			kept,
			(id) => listed.has(id),
		);
		const anchor = rows[first];
		if (!ends || !anchor) return;
		const top = anchor.getBoundingClientRect().top;
		onWindow(ends.from, ends.to);
		// The rows that went below were between the reader and the list's bottom, where a reversed list keeps its place:
		// without them (and with the loading row under the window) the rows in view would move down, where the browser
		// doesn't keep them in place (WebKit's has no scroll anchoring).
		void tick().then(() => {
			if (gone || !scrollEl || !anchor.isConnected) return;
			const moved = anchor.getBoundingClientRect().top - top;
			if (moved) scrollEl.scrollTop += moved;
		});
	}

	// What makes the list rest again: a change of its messages, a page landing, an edit or a thread closing.
	$effect(() => {
		void [messages, isLoadingMore, isLoadingMoreBelow, editingMessageId, threadModalOpen];
		untrack(restSoon);
	});

	// A reader who scrolls on through the chat may never rest, and each page they reach would stay: as a page lands,
	// the rows behind them go at once, all those ahead (the page among them) staying until they rest. Two frames on:
	// Chrome keeps the reader's place over a page that went in on the next frame, and rows that went before then
	// sometimes took the reader to the list's end.
	let pageOnItsWay = false;
	$effect(() => {
		const loading = isLoadingMore || isLoadingMoreBelow;
		if (pageOnItsWay && !loading) requestAnimationFrame(() => requestAnimationFrame(() => rest(Infinity)));
		pageOnItsWay = loading;
	});

	// The "newer messages below" indicator in view: the list stays a pixel off its very bottom (belowIndicator), also
	// while a page loads, and the page is asked for unless one is loading. The page goes in below what the reader sees,
	// and the browser keeps it in place (scroll anchoring), but not for a list scrolled to its very end, its bottom here.
	function checkBelow() {
		const sentinelBottom = scrollEl?.querySelector("[data-sentinel-bottom]");
		if (!scrollEl || !sentinelBottom) return;
		const scrollRect = scrollEl.getBoundingClientRect();
		const r = sentinelBottom.getBoundingClientRect();
		if (r.top >= scrollRect.bottom || r.bottom <= scrollRect.top) return;
		const next = belowIndicator(scrollEl.scrollTop, isLoadingMoreBelow);
		if (next.scrollTop !== null) scrollEl.scrollTop = next.scrollTop;
		if (next.ask) void onLoadMoreBelow();
	}

	function topObserverAction(_node: HTMLElement) {
		return { destroy() {} };
	}

	// ── Scroll to highlighted message ─────────────────────────────────────────
	// tick() waits for Svelte's DOM patch, but the browser still needs to
	// finish layout (especially with flex-col-reverse + many messages).
	// Two requestAnimationFrame calls ensure layout is complete before scrolling.
	$effect(() => {
		const id = highlightedMessageId;
		if (!id) return;
		void tick().then(() => {
			requestAnimationFrame(() => {
				requestAnimationFrame(() => {
					const el = scrollEl?.querySelector(`[data-message-id="${id}"]`);
					if (el) {
						el.scrollIntoView({ behavior: "instant", block: "center" });
					}
				});
			});
		});
	});

	onMount(() => {
		intervalId = window.setInterval(() => {
			now = Date.now();
		}, 30_000);
		scrollEl?.addEventListener("click", copyCode);
		// In the capture phase, so the quote a mention sits in doesn't jump to its message too.
		scrollEl?.addEventListener("click", openRoomMention, true);
		scrollEl?.addEventListener("click", openMention, true);
	});

	// Once the list is gone, what it still waits for (a frame, a tick) stops before reading its props: a conversation's
	// view, gone with it (another tab shows), hands it a null conversation (desktop-electrobun#164).
	let gone = false;
	onDestroy(() => {
		gone = true;
		if (typeof window === "undefined") return;
		if (intervalId) {
			window.clearInterval(intervalId);
		}
		if (prismFrame) cancelAnimationFrame(prismFrame);
		prismObserver?.disconnect();
		scrollEl?.removeEventListener("click", copyCode);
		scrollEl?.removeEventListener("click", openRoomMention, true);
		scrollEl?.removeEventListener("click", openMention, true);
	});

	// ── Sorting ────────────────────────────────────────────────────────────────
	// Each message's date read once, not twice per comparison (#324).
	const sortedMessages = $derived(
		messages
			.map((m, i) => ({ m, i, at: Date.parse(m.created_at) }))
			.sort((a, b) => {
				const aPending = a.m.id === a.m.nonce;
				const bPending = b.m.id === b.m.nonce;
				if (aPending !== bPending) {
					return aPending ? -1 : 1;
				}
				if (aPending && bPending) {
					return b.i - a.i;
				}
				return b.at - a.at;
			})
			.map(({ m }) => m),
	);

	// The user's membership here (their member_id): a conversation's, minted as they joined it, which its call notices
	// go by. A room has no call notices.
	const joined = $derived(members.find((m) => m.id === $currentUser?.id)?.member_id);
	// What each call notice says to this user, by its ID: its row, and the quote of a reply to it.
	const callNoticeLines = $derived(
		new Map(
			messages.flatMap((m) => {
				const line = callNotice(m, $currentUser?.id, joined);
				return line ? [[m.id, line] as const] : [];
			}),
		),
	);
	const authorColors = $derived(nameColors(members));
	// The names mentions show: a new map only when one of them changes, not with every change of the members (a
	// presence, a voice state), which drew every message's text again (#324).
	let mentionNames: Record<string, string> = {};
	const mentionMap = $derived.by(() => {
		const next = mentionMapOf(members);
		if (!sameNames(next, mentionNames)) mentionNames = next;
		return mentionNames;
	});
	// Every emoji of the user's Spaces, whatever room or chat this is: one they don't have draws from the API's /emojis.
	const customEmojiMap = $derived($everyEmoji);
	// The colour of each member's name where a message mentions them: their role's, as above their own messages. Kept
	// while every style stays, as the names are (#324).
	let mentionColours: Record<string, string> = {};
	const mentionStyles = $derived.by(() => {
		const next = Object.fromEntries(Object.entries(authorColors).filter(([, style]) => style !== ""));
		if (!sameNames(next, mentionColours)) mentionColours = next;
		return mentionColours;
	});

	// Uses a component of a bot's message. A modal the bot answers with opens with this room's members, roles
	// and rooms for its selects, under the bot's name.
	function interact(message: Message, use: ComponentUse) {
		return sendComponentInteraction(channelId, message.id, use, {
			space,
			members,
			from: { name: authorLabel(message), avatarUrl: message.author_avatar_url },
		});
	}

	// ── Image preview ─────────────────────────────────────────────────────────
	let previewSrc = $state("");
	let previewAlt = $state("");
	let previewOpen = $state(false);

	function openPreview(src: string, alt = "") {
		previewSrc = src;
		previewAlt = alt;
		previewOpen = true;
	}

	// ── Reaction helpers ──────────────────────────────────────────────────────
	let reactingMessageId = $state<string | null>(null);
	// The row the pointer is on, the one whose action toolbar is mounted, followed by one handler on the list: every row
	// mounted its own toolbar, hidden until hovered (#326).
	let hoveredMessageId = $state<string | null>(null);
	function hoverRow(e: MouseEvent) {
		const row = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-message-id]") : null;
		hoveredMessageId = row?.dataset.messageId ?? null;
	}

	// The keyboard's way to the same bar (lib/message-focus.ts): one message of the list is a tab stop, the arrows move
	// the focus between messages, and the one the keyboard put the focus in mounts its bar, which Tab then enters.
	// Enter, the menu key or Shift+F10 opens its menu. A click's focus mounts nothing: the pointer has its own way.
	let focusedMessageId = $state<string | null>(null);
	let lastFocusedId = $state<string | null>(null);
	const rowIds = $derived(sortedMessages.map((m) => m.id));
	const tabStopId = $derived(tabStop(rowIds, lastFocusedId));
	const rowOf = (target: EventTarget | null) =>
		target instanceof Element ? target.closest<HTMLElement>("[data-message-id]") : null;
	function focusRow(e: FocusEvent) {
		const id = rowOf(e.target)?.dataset.messageId ?? null;
		if (id) lastFocusedId = id;
		focusedMessageId = id && e.target instanceof Element && e.target.matches(":focus-visible") ? id : null;
	}
	function blurRow(e: FocusEvent) {
		const to = e.relatedTarget instanceof Element ? e.relatedTarget : null;
		const inList = !!to && scrollEl.contains(to);
		// Within the same message (its text, its bar), the next focusin says so.
		if (inList && rowOf(to)?.dataset.messageId === focusedMessageId) return;
		const layerOpen = moreMenuFor === focusedMessageId || reactingMessageId === focusedMessageId;
		if (!staysWithRow(to, inList, layerOpen)) focusedMessageId = null;
	}
	function rowKeys(e: KeyboardEvent) {
		// A key in a message's text, a link or a button of its bar is that element's.
		const row = e.target instanceof HTMLElement && e.target.matches("[data-message-id]") ? e.target : null;
		const id = row?.dataset.messageId;
		const key = id && !e.defaultPrevented ? rowKey(e) : null;
		if (!id || !key) return;
		if (key === "menu") {
			const message = messages.find((m) => m.id === id);
			// What has no bar has no menu to open: a notice, a message still sending, one only the user sees.
			if (!message || isNotice(message) || message.id === message.nonce || isEphemeral(message) || !$currentUser)
				return;
			e.preventDefault();
			focusedMessageId = id;
			moreMenuFor = id;
			return;
		}
		e.preventDefault();
		const to = rowToward(rowIds, id, key);
		if (to) scrollEl.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(to)}"]`)?.focus();
	}

	const isConversation = $derived(!spaceId);

	// ── Layout ─────────────────────────────────────────────────────────────────
	// Bubbles, or flat rows (the user's choice, lib/message-layout.ts). In bubbles, a direct conversation shows no
	// names and no avatars: the two sides say who wrote what. A group, a room and every flat row show both.
	const flat = $derived(messageLayout.value === "flat");
	const isDirect = $derived.by(() => {
		if (!isConversation) return false;
		const conversation = $conversations.find((c) => c.id === channelId);
		return !!conversation && conversation.type !== 2;
	});
	const showAuthors = $derived(flat || !isDirect);

	// What the hover bar and the menu's first row react with at one click: the Unicode emoji used most lately, then these,
	// as many as these (quickReactions, as the mobile app's quick reactions). Each row is ranked as it mounts (the bar on
	// its row's hover, the menu as it opens), so it doesn't reorder under the pointer.
	const QUICK_REACTIONS = ["😂", "❤️", "👍"];
	const MENU_REACTIONS = ["😀", "🙂", "🤭", "👍", "❤️"];

	// A quick reaction that adds the user's counts as a use of its emoji, as a pick in the picker does; taking one back
	// doesn't, as on the mobile app.
	function quickReact(message: Message, emoji: string) {
		if ($currentUser && !reactedWith(message, $currentUser.id, emoji)) emojiUsed(emoji);
		handleReactionToggle(message, emoji);
	}

	function copyLink(message: Message) {
		navigator.clipboard
			.writeText(duvetLinkUrl({ message: messageIn({ spaceId, channelId }, message.id) }))
			.catch(console.error);
	}

	// The message's whole text, as it is written: its content, or its text displays' when components are all of it.
	function copyText(message: Message) {
		const text = messageText(message);
		if (text) navigator.clipboard.writeText(text).catch(console.error);
	}

	// A hover bar sits beside its bubble; where there's no room for it there (a wide bubble in a narrow pane), it sits
	// along the bubble's top edge instead, as on a flat row. Measured once, as the bar mounts.
	function fitBar(node: HTMLElement) {
		if (!scrollEl || flat) return;
		const bar = node.getBoundingClientRect();
		const view = scrollEl.getBoundingClientRect();
		if (bar.left < view.left + 4 || bar.right > view.right - 4) node.dataset.above = "";
	}

	// ── Jump to the newest ─────────────────────────────────────────────────────
	const JUMP_BUTTON_FROM = 320;
	let farFromBottom = $state(false);

	// Down to the newest message: from a jump's pages, the list goes to the present first. A short way is scrolled
	// smoothly; a long one, or with reduced motion, at once.
	async function jumpToNewest() {
		const chId = channelId;
		if (hasMoreMessagesBelow && onJumpToPresent) {
			await onJumpToPresent().catch(() => false);
			await tick();
		}
		if (gone || channelId !== chId || !scrollEl) return;
		const near = -scrollEl.scrollTop < scrollEl.clientHeight * 3;
		const smooth = near && !reducedMotion();
		scrollEl.scrollTo({ top: 0, behavior: smooth ? "smooth" : "instant" });
	}

	// The message box's height on the two things that read it, the list and the jump button, and on nothing above them:
	// app.css registers --composer-h as a property that doesn't inherit, so a taller box restyles no row.
	const composerH = $derived(composerHeight > 0 ? `${composerHeight}px` : null);

	// ── Prism ──────────────────────────────────────────────────────────────────
	// The bubbles that mention the user (lib/prism.ts), each placed as it mounts and when its size changes; their side
	// lights follow the scroll, once a frame.
	// Each bubble with the id of the user it mentions; one observer watches the size of them all.
	const prisms = new Map<HTMLElement, string>();
	let prismObserver: ResizeObserver | null = null;
	let prismFrame = 0;
	function slidePrisms() {
		if (prismFrame) return;
		prismFrame = requestAnimationFrame(() => {
			prismFrame = 0;
			if (gone || !scrollEl) return;
			slidePrismsIn(prisms.keys(), scrollEl);
		});
	}
	function placePrisms(entries: ResizeObserverEntry[]) {
		if (!scrollEl) return;
		const sized: [HTMLElement, string][] = [];
		for (const { target } of entries) {
			const id = target instanceof HTMLElement ? prisms.get(target) : undefined;
			if (id && target instanceof HTMLElement) sized.push([target, id]);
		}
		placePrismsIn(sized, scrollEl);
	}
	// On a message's text; userId is the user's while the text is a bubble that mentions them, else null.
	function prism(node: HTMLElement, userId: string | null) {
		function light(id: string | null) {
			prismObserver?.unobserve(node);
			prisms.delete(node);
			if (!id || typeof ResizeObserver === "undefined") return;
			prisms.set(node, id);
			// Its first call comes as it starts to observe: the bubble is laid out by then.
			prismObserver ??= new ResizeObserver(placePrisms);
			prismObserver.observe(node);
		}
		light(userId);
		return { update: light, destroy: () => light(null) };
	}

	// Whether a message's text shows in a bubble: it has text, which isn't only emoji (those show large, with no bubble),
	// nor a lone link whose preview takes its place. A voice note, a sticker, a bot's pending answer and a message made of
	// components have no text of their own.
	function bubbled(message: Message): boolean {
		if (message.type === MessageType.Voice || onlySticker(message)) return false;
		if (isLoading(message) || isComponentsV2(message) || previewReplacesText(message)) return false;
		const text = message.content ?? "";
		return text !== "" && !largeEmojis(text);
	}
	const LONE = { first: true, last: true, newDay: false };

	function handleReactionToggle(message: Message, emojiName: string, emojiId?: string | null) {
		if (!$currentUser || !channelId) return;
		void toggleReaction({ spaceId, channelId }, message, $currentUser.id, emojiName, emojiId);
	}

	// Who reacted to a message: from its menu, on its first reaction, or from a reaction's right click, on that one.
	function showReactors(message: Message, picked = message.reactions?.[0] ? reactionKey(message.reactions[0]) : "") {
		reactorsRequest.set({
			messageId: message.id,
			reactions: message.reactions ?? [],
			picked,
			members,
			customEmojiMap,
			spaceId,
			onMention,
		});
	}

	function handleReactionPick(messageId: string, emoji: string) {
		reactingMessageId = null;
		const message = messages.find((m) => m.id === messageId);
		if (!message) return;
		// Custom emoji: <:id:>
		if (emoji.startsWith("<:") && emoji.endsWith(":>")) {
			const id = emoji.slice(2, -2);
			// Named as the user's Spaces name it: the reaction keeps it for those who don't know the emoji.
			handleReactionToggle(message, $everyEmoji[id]?.name ?? id, id);
		} else {
			// Unicode emoji
			handleReactionToggle(message, emoji);
		}
	}

	// ── Unread divider ─────────────────────────────────────────────────────────
	// UUID v7 is lexicographically sortable, so string comparison gives chronological order.
	// unreadDividerIdx = first index in sortedMessages where the message id <= unreadAfterMessageId
	// (i.e. that message is read). All messages before that index are unread.
	const unreadDividerIdx = $derived.by(() => {
		if (!unreadAfterMessageId) return null;
		for (let i = 0; i < sortedMessages.length; i++) {
			if (sortedMessages[i]!.id <= unreadAfterMessageId) {
				return i;
			}
		}
		return sortedMessages.length; // all loaded messages are unread
	});
	// The divider's count holds the most it reached until the divider moves: the window (#865) takes away messages after
	// it that are still new, as the reader rests away from them.
	let unreadPeak = { after: null as string | null, count: 0 };
	const unreadCount = $derived.by(() => {
		if (unreadPeak.after !== unreadAfterMessageId) unreadPeak = { after: unreadAfterMessageId, count: 0 };
		unreadPeak.count = Math.max(unreadPeak.count, unreadDividerIdx ?? 0);
		return unreadPeak.count;
	});
	// Each message's place in its group and its day (lib/message-groups.ts), in the list's order.
	const shapes = $derived(groupShapes(sortedMessages, unreadDividerIdx));

	// Mentions of the user that follow one another as one block: their washes and their left borders meet without a
	// gap. A day or the unread divider between them ends the block. sortedMessages is newest first (the list draws it
	// the other way, top to bottom), so "top" is the older side of a pair: the highest index of a run.
	type MentionRun = { mention: boolean; top: boolean; bottom: boolean; only: boolean };
	const NO_MENTION: MentionRun = { mention: false, top: false, bottom: false, only: false };
	const mentionRuns = $derived.by(() => {
		const user = $currentUser;
		const mentioned = sortedMessages.map(
			(message) =>
				!!user &&
				message.author_id !== user.id &&
				(messageText(message).includes(`<@${user.id}>`) || mentionsByReply(message, user.id)),
		);
		const joins = (index: number) =>
			index > 0 &&
			index < mentioned.length &&
			(unreadDividerIdx === null || unreadDividerIdx <= 0 || index !== unreadDividerIdx) &&
			!shapes[index - 1]?.newDay;
		return mentioned.map((mention, i) => {
			const newer = joins(i) && mentioned[i - 1]!;
			const older = joins(i + 1) && mentioned[i + 1]!;
			const top = mention && !older;
			const bottom = mention && !newer;
			const only = top && bottom;
			return { mention, top, bottom, only };
		});
	});

	// ── Where a visit opens ────────────────────────────────────────────────────
	// The list stays mounted across channels and while hidden (the friends view hides it), and a hidden
	// list has no size: it can't be scrolled, and it loses its position. So each visit (another channel,
	// or the list showing again) is placed once it's loaded and visible: at the unread divider, with the
	// last read message at the top, when there is one, else at the bottom (a jump to a highlighted
	// message places itself). Only then does isAtBottom follow the real position, which unblocks the acks.
	let visitChannel = "";
	let placedFor = "";
	// The dividers this visit has scrolled to: one placed later in it (new messages while away from the
	// bottom) is scrolled to once.
	let scrolledUnreadIds = new Set<string>();
	// The list went to a divider placed later in the visit with the window away, and all under it fits: it goes back there as
	// more comes (keepAtLine).
	let atLine = false;
	// Whether the list is on screen, as its size last said (the friends view hides it).
	let listShown = false;

	// ── The fade of what comes (#781) ──────────────────────────────────────────
	// A message that comes while the list is on screen fades up into its place (lib/arrivals.ts): someone's, or the
	// user's own as they send it. Its row fades whatever its kind (a notice, a flat row, a bubble's), and a new day's
	// label over it with it; a Prism bubble's light comes on after, 250 ms after its bubble (app.css). The rows fading,
	// each for its fade's 180 ms with time to spare: past that, a row drawn anew (the other layout picked, the list shown
	// again) would fade again.
	const FADE_KEPT_MS = 500;
	const fadeRows = rowFades();
	const fading = new SvelteSet<string>();
	// Before the rows are drawn, so that a row fades as it's first drawn. Only while the visit is settled: placed, on
	// screen, and at the chat's bottom rather than on a jump's pages, where what comes below is a page of history.
	$effect.pre(() => {
		const settled = placedFor === channelId && scrollUnlocked && listShown && !newerBelow && !hasMoreMessagesBelow;
		const fresh = fadeRows(channelId, messages, settled);
		if (fresh.length === 0) return;
		untrack(() => {
			for (const id of fresh) fading.add(id);
		});
		setTimeout(() => {
			for (const id of fresh) fading.delete(id);
		}, FADE_KEPT_MS);
	});

	function startVisit() {
		farFromBottom = false;
		placedFor = "";
		scrolledUnreadIds = new Set();
		scrollUnlocked = false;
		isAtBottom = false;
		atLine = false;
	}

	function placeVisit() {
		const chId = channelId;
		if (
			placedFor === chId ||
			isInitialLoading ||
			sortedMessages.length === 0 ||
			!scrollEl ||
			scrollEl.clientHeight === 0
		)
			return;
		placedFor = chId;
		const id = unreadAfterMessageId;
		const unread = !!id && !!unreadDividerIdx;
		if (id && unread) scrolledUnreadIds.add(id);
		const jumping = !!highlightedMessageId;
		const kept = takePlace(chId);
		void tick().then(() => {
			requestAnimationFrame(() => {
				requestAnimationFrame(() => {
					if (gone || channelId !== chId || !scrollEl) return;
					const keptEl = kept && scrollEl.querySelector(`[data-message-id="${kept.messageId}"]`);
					if (kept && keptEl && !jumping) {
						// Back where the reader was when a new gateway session unmounted the app (keepReaderPlace).
						const listTop = scrollEl.getBoundingClientRect().top;
						scrollEl.scrollTop += keptEl.getBoundingClientRect().top - listTop - kept.offset;
					} else if (!jumping) {
						const target = unread
							? (scrollEl.querySelector(`[data-message-id="${id}"]`) ?? scrollEl.querySelector("[data-unread-divider]"))
							: null;
						if (target) target.scrollIntoView({ behavior: "instant", block: "start" });
						else scrollEl.scrollTop = 0;
					}
					// One more frame, so the position read is the one just set.
					requestAnimationFrame(() => {
						if (gone || channelId !== chId || !scrollEl) return;
						isAtBottom = scrollEl.scrollTop >= -50;
						wasAtBottom = isAtBottom;
						atLine &&= isAtBottom;
						scrollUnlocked = true;
						// Placed at its bottom, the reader can only go up; at the unread divider, a jump or a place kept, they
						// read on down.
						heading = isAtBottom ? "up" : "down";
						restSoon();
						// A visit that opens on the indicator (a jump's pages shown again) needs no scroll to ask for the page
						// below: there, at the list's very bottom, scrolling down fires nothing.
						if (hasMoreMessagesBelow) checkBelow();
					});
				});
			});
		});
	}

	// A new gateway session (the gateway restarted, or the connection was lost for longer than a resume allows)
	// unmounts the app until that session's friends and conversations are in: its READY clears friendsReady. While the
	// list is still on screen then, the place of a reader up in it is kept, and the list mounted after it goes back
	// there (placeVisit) rather than to its bottom.
	function keepReaderPlace() {
		if (!scrollEl || !scrollUnlocked || wasAtBottom || scrollEl.clientHeight === 0) return;
		const view = scrollEl.getBoundingClientRect();
		// The message at the bottom of the view: the last one in the DOM wholly in it, as the rows run top to bottom, or
		// else the last one in it at all (a message taller than the view).
		let partly: { messageId: string; offset: number } | null = null;
		for (const el of [...scrollEl.querySelectorAll<HTMLElement>("[data-message-id]")].reverse()) {
			const r = el.getBoundingClientRect();
			if (r.bottom <= view.top || r.top >= view.bottom) continue;
			const place = { messageId: el.dataset.messageId ?? "", offset: r.top - view.top };
			if (r.top >= view.top && r.bottom <= view.bottom) {
				keepPlace(channelId, place);
				return;
			}
			partly ??= place;
		}
		if (partly) keepPlace(channelId, partly);
	}

	onMount(() => {
		let ready = get(friendsReady);
		return friendsReady.subscribe((isReady) => {
			if (ready && !isReady) keepReaderPlace();
			ready = isReady;
		});
	});

	$effect(() => {
		const chId = channelId;
		if (chId !== visitChannel) {
			visitChannel = chId;
			// Before the new-message effect below sees this channel's messages: compared with the last
			// channel's, they would pass for new ones.
			prevEnd = listEnd([]);
			lastSeenMsgId = "";
			startVisit();
		}
		placeVisit();
	});

	// The list showing again is a visit too; while hidden, it's at the bottom of nothing anyone sees, and a row's fade
	// that ran when it hid doesn't run as it shows again.
	$effect(() => {
		const el = scrollEl;
		let shown = el.clientHeight > 0;
		listShown = shown;
		const observer = new ResizeObserver(() => {
			const showing = el.clientHeight > 0;
			if (showing && !shown) {
				startVisit();
				placeVisit();
			} else if (!showing && shown) {
				isAtBottom = false;
				wasAtBottom = false;
				fading.clear();
			}
			shown = showing;
			listShown = showing;
		});
		observer.observe(el);
		return () => observer.disconnect();
	});

	// A divider placed later in the visit (new messages while the window was away) is gone to once, when the list was at
	// its bottom, as a visit that opens on it is placed: nothing counts as read, and the window waits, until the list is
	// there. Not while the user reads further up: there it only shows, rather than move them. Nor while the page is
	// hidden, which draws no frame to go there in: the list goes as it shows again. With the window away, the list then
	// stays at the divider as more comes (keepAtLine).
	$effect(() => {
		const id = unreadAfterMessageId;
		if (!$pageShown || placedFor !== channelId || !id || !unreadDividerIdx) return;
		if (scrolledUnreadIds.has(id) || !wasAtBottom) return;
		startVisit();
		placeVisit();
		atLine = !get(pageVisible);
	});

	// A list kept at its divider goes back to it as its rows grow (a message that comes, an embed's card, a picture
	// loading, an edit), and once more as the window is back, as a visit that opens on it would: all that fits under the
	// divider shows, and what no longer fits waits below it, unread. At its very bottom the browser follows what comes,
	// past the divider. Not once its reader takes it up the list (head).
	function keepAtLine() {
		const chId = channelId;
		void tick().then(() => {
			if (gone || channelId !== chId || !scrollEl || !atLine) return;
			const id = unreadAfterMessageId;
			const target =
				(id ? scrollEl.querySelector(`[data-message-id="${id}"]`) : null) ??
				scrollEl.querySelector("[data-unread-divider]");
			target?.scrollIntoView({ behavior: "instant", block: "start" });
			isAtBottom = scrollEl.scrollTop >= -50;
			wasAtBottom = isAtBottom;
			atLine = isAtBottom && !get(pageVisible);
		});
	}

	function keptAtLine(rows: HTMLElement) {
		const observer = new ResizeObserver(() => {
			if (atLine) keepAtLine();
		});
		observer.observe(rows);
		return () => observer.disconnect();
	}

	// ── Auto-scroll / unread divider when new messages arrive ──────────────────
	$effect(() => {
		const end = listEnd(messages);
		const visible = $pageVisible;

		// When page becomes visible again, sync scroll state with actual position
		// (it may be stale if messages arrived while the tab was hidden). Not before the visit is placed,
		// nor while the list is hidden: its scrollTop is then no position anyone sees.
		if (visible && scrollUnlocked && scrollEl && scrollEl.clientHeight > 0) {
			const val = scrollEl.scrollTop >= -50;
			wasAtBottom = val;
			isAtBottom = val;
		}
		if (visible && atLine) keepAtLine();

		// The list also grows when scrolling up loads older messages: only what made its newest end newer is new. And
		// after a jump, what loads below is history the reader scrolls into. A conversation's read position says what
		// the user has read already: a call notice of a call they saw (DM_MESSAGE_CREATE moved it there first).
		const arrived = arrival(prevEnd, end);
		const readUpTo = isConversation ? get(lastReadConvs)?.[channelId] : undefined;
		const action = arrived && arrivalAction(arrived, $currentUser?.id, wasAtBottom && visible, newerBelow, readUpTo);
		// What comes to a reader at the bottom without taking them down to it, as while the window is away, is what they
		// go on to.
		if (arrived && wasAtBottom && !newerBelow && action !== "bottom") heading = "down";
		if (action === "bottom") {
			// A message this window sends, or any while the user is at the bottom and looking.
			tick().then(() => {
				if (scrollEl) scrollEl.scrollTop = 0;
			});
		} else if (action === "present") {
			// A message this window sends from a jump's pages: the list goes to the present, then down to the message. Should
			// the newest messages not load, it goes down to the bottom it has, where the pages below load as before.
			const chId = channelId;
			void tick()
				.then(() => (onJumpToPresent ? onJumpToPresent() : false))
				.catch(() => false)
				.then(() => tick())
				.then(() => {
					if (!gone && channelId === chId && scrollEl) scrollEl.scrollTop = 0;
				});
		} else if (action === "unread" && lastSeenMsgId) {
			// Scrolled up or page hidden — place the unread divider.
			onUnreadMark?.(lastSeenMsgId);
		}

		// Keep lastSeenMsgId in sync while the user is actively viewing.
		// Update when at bottom AND (page visible OR first initialisation).
		// Without the init path, lastSeenMsgId stays "" and onUnreadMark
		// never fires when the page is hidden before any scroll event.
		if (wasAtBottom && (visible || !lastSeenMsgId) && end.newest) {
			lastSeenMsgId = end.newest.id;
		}

		prevEnd = end;
		newerBelow = hasMoreMessagesBelow;
	});

	// ── Formatting ─────────────────────────────────────────────────────────────
	function formatTimestamp(dateStr: string, _now: number) {
		const then = new Date(dateStr).getTime();
		if (Number.isNaN(then)) {
			return t("chat_time_just_now");
		}
		const seconds = Math.round((then - _now) / 1000);
		if (Math.abs(seconds) < 45) {
			return t("chat_time_just_now");
		}
		const minutes = Math.round(seconds / 60);
		if (Math.abs(minutes) < 60) {
			return formatRelativeTime(minutes, "minute", RELATIVE);
		}
		const hours = Math.round(minutes / 60);
		if (Math.abs(hours) < 24) {
			return formatRelativeTime(hours, "hour", RELATIVE);
		}
		const days = Math.round(hours / 24);
		if (Math.abs(days) < 7) {
			return formatRelativeTime(days, "day", RELATIVE);
		}
		return formatRelativeTime(Math.round(days / 7), "week", RELATIVE);
	}

	// ── Message actions ────────────────────────────────────────────────────────
	// The chat's message editor takes the edit (Chat.svelte): its own row turns its text into a box, which saves, or
	// cancels, and clears the id.
	function startEdit(message: Message) {
		if (!editable(message, message.author_id === $currentUser?.id)) return;
		editingMessageId = message.id;
	}

	// Whether a message's text can be edited in its row: its own, a text one, not a voice note, a sticker, a forward, a
	// bot's pending answer or one made of components.
	function editable(message: Message, mine: boolean): boolean {
		return (
			mine &&
			(message.content ?? "").trim() !== "" &&
			message.type !== MessageType.Voice &&
			!isSticker(message) &&
			!message.forwarded_from &&
			!isLoading(message) &&
			!isComponentsV2(message)
		);
	}

	// Forward: the app's dialog asks where to (ForwardDialog.svelte, #375).
	const forward = (message: Message) => forwardRequest.set({ message, spaceId, channelId });

	function handleCopy(e: ClipboardEvent) {
		const selection = window.getSelection();
		if (!selection || selection.rangeCount === 0) return;
		const fragment = selection.getRangeAt(0).cloneContents();
		function extractText(node: Node): string {
			if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
			if (node.nodeName === "IMG") return (node as HTMLImageElement).alt ?? "";
			return Array.from(node.childNodes).map(extractText).join("");
		}
		const text = extractText(fragment);
		e.clipboardData?.setData("text/plain", text);
		e.preventDefault();
	}

	// Asks first, as deleting a channel does: there's no undo. A failure shows in the dialog.
	function handleDelete(messageId: string) {
		return confirmAction(
			t("chat_delete_confirm"),
			t("chat_delete_confirm_button"),
			async () => {
				deletingMessageId = messageId;
				try {
					if (onDeleteMsg) {
						await onDeleteMsg(messageId);
					} else {
						await deleteMessage(messageId, channelId);
					}
				} finally {
					deletingMessageId = null;
				}
			},
			t("chat_delete_busy"),
		);
	}

	async function openThreadModal(message: Message) {
		threadModalOpen = true;
		threadLoading = true;
		threadError = "";
		threadMessages = [];
		threadRows = [];
		threadRootMessage = message;

		try {
			// A conversation's thread has an endpoint of its own: channelId is the conversation there.
			if (isConversation) threadRows = await getConversationMessageThread(channelId, message.id);
			else {
				const thread = await getMessageThread(channelId, message.id);
				threadMessages = thread.map((m) => gatewayMessageToMessage(m, $gatewaySpaces));
			}
		} catch (e) {
			threadError = getApiError(e, t("chat_thread_load_failed"));
		} finally {
			threadLoading = false;
		}
	}

	// An image of the thread opens over the app, and the thread closes first: under the image, it would keep
	// the keyboard, and Escape would close it instead of the image.
	function previewFromThread(src: string, alt?: string) {
		threadModalOpen = false;
		openPreview(src, alt);
	}

	// Whether the current user has a permission in this room (the owner has every one); false outside spaces.
	function currentUserCan(flag: number): boolean {
		if (!$currentUser || !space) {
			return false;
		}
		const room = space.rooms.find((r) => r.id === channelId);
		return !!room && hasPermission(space, room, flag);
	}

	// Pins are for those with PinMessages in a room, and for every member of a conversation.
	const canPin = $derived(isConversation || currentUserCan(Permission.PinMessages));

	// A notice isn't its author's to delete (a pin notice's pinner, a call notice's caller), as the API has it:
	// ManageMessages deletes it in a room, the owner in a group, and either member in a DM.
	const canDeleteNotices = $derived.by(() => {
		if (!isConversation) return currentUserCan(Permission.ManageMessages);
		const conversation = $conversations.find((c) => c.id === channelId);
		return !!conversation && (conversation.type !== 2 || conversation.owner_id === $currentUser?.id);
	});
	let pinningMessageId = $state<string | null>(null);

	async function togglePin(message: Message) {
		const pin = !message.pinned_at;
		pinningMessageId = message.id;
		try {
			if (isConversation) await (pin ? pinConversationMessage : unpinConversationMessage)(channelId, message.id);
			else await (pin ? pinRoomMessage : unpinRoomMessage)(channelId, message.id);
		} catch (err) {
			toast(getApiError(err, pin ? t("chat_pin_failed") : t("chat_unpin_failed")), "error");
		} finally {
			pinningMessageId = null;
		}
	}

	// A pin notice's link to the message it pinned.
	function jumpToPinned(message: Message) {
		const messageId = message.referenced_message?.message_id;
		if (!messageId) return;
		jumpToMessageRequest.set(
			isConversation
				? { id: crypto.randomUUID(), spaceId: "", roomId: "", messageId, conversationId: channelId }
				: { id: crypto.randomUUID(), spaceId, roomId: channelId, messageId },
		);
	}
</script>

<!-- The list keeps to its bottom (flex-col-reverse, around one column of the rows in their order) while pictures, fonts
     and the message box settle, and its newest message clears the message box over its foot by the box's height
     (--composer-h, which Chat sets), plus 14 px. Who's typing shows inside the box's height, under its field (#769),
     so it needs no room here. A pane's header that floats over the list says how tall it is (--pane-header-h). The
     space under the newest message is the list's padding, not that message's margin: a margin that changes when
     another message comes below it stops the browser from keeping the reader's place (scroll anchoring). -->
<!-- Its mouse handlers only follow the pointer's row, for that row's hover bar (hoverRow), as :hover did, and its
     focus and key handlers the keyboard's (focusRow, rowKeys); its wheel, touch, press and key handlers also note the
     way the reader goes, for the window (#865); its
     right-click opens the one menu of the list, for the message or the avatar under the pointer (pickMenu). -->
<ContextMenu
	bind:open={menuOpen}
	label={menuTarget?.kind === "author" ? t("chat_member_menu") : t("chat_message_menu")}
>
	{#snippet target(props)}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<!-- svelte-ignore a11y_mouse_events_have_key_events -->
		<div
			{...props}
			bind:this={scrollEl}
			style:--composer-h={composerH}
			class="@container flex flex-1 flex-col-reverse overflow-x-clip overflow-y-auto overscroll-contain pt-[calc(var(--pane-header-h,0px)+16px)] pb-[calc(var(--composer-h,76px)+14px)] {flat
				? 'px-[calc(var(--duvet-pad-x)-8px)]'
				: 'px-(--duvet-pad-x)'}"
			onscroll={handleScroll}
			onwheel={headWheel}
			ontouchmove={headTouch}
			ontouchend={() => (touchY = null)}
			onpointerdown={(e) => {
				// A press on the list's own box, its scrollbar: the way it then moves the list is the reader's.
				if (e.target === scrollEl) barTop = scrollEl.scrollTop;
				(props.onpointerdown as ((e: PointerEvent) => void) | undefined)?.(e);
			}}
			oncopy={handleCopy}
			onmouseover={hoverRow}
			onmouseleave={() => (hoveredMessageId = null)}
			onfocusin={focusRow}
			onfocusout={blurRow}
			onkeydown={(e) => {
				headKey(e);
				rowKeys(e);
			}}
			oncontextmenu={(e) => {
				// A menu of the message's own parts (a reaction, a card, a player, a quote) took it.
				if (e.defaultPrevented) return;
				// Shift+F10 opened the message's own menu already (rowKeys); where the system sends its menu event too,
				// that one isn't a second menu.
				if (moreMenuFor) {
					e.preventDefault();
					return;
				}
				if (pickMenu(e)) (props.oncontextmenu as ((e: MouseEvent) => void) | undefined)?.(e);
			}}
		>
			{#if isInitialLoading}
				<div class="flex flex-col-reverse gap-3 pb-2">
					{#each { length: 6 } as _, i}
						{@const wide = i % 3 === 0}
						{@const right = !flat && i % 4 === 1}
						<div class="flex items-end gap-2 {right ? 'flex-row-reverse' : ''}">
							{#if flat}
								<div class="bg-duvet-secondary-fill size-9 shrink-0 animate-pulse rounded-full"></div>
							{/if}
							<div class="flex flex-1 flex-col gap-1.5 {right ? 'items-end' : 'items-start'}">
								<div class="bg-duvet-secondary-fill h-9 animate-pulse rounded-2xl {wide ? 'w-3/5' : 'w-2/5'}"></div>
								{#if wide}
									<div class="bg-duvet-secondary-fill h-9 w-1/4 animate-pulse rounded-2xl"></div>
								{/if}
							</div>
						</div>
					{/each}
				</div>
			{:else if messages.length === 0}
				{#if retryFirstPage}
					<div class="my-auto flex flex-col items-center px-6 py-16 text-center" role="status">
						<MascotPeek class="w-24" mood="shy" />
						<p class="text-duvet-ink mt-4 font-serif text-[22px] leading-tight">{t("chat_list_load_failed")}</p>
						<button type="button" class="{buttonClass('secondary')} mt-5" onclick={() => retryFirstPage?.()}>
							{t("chat_list_retry")}
						</button>
					</div>
				{:else if intro}
					{@render intro()}
				{:else}
					<div class="text-duvet-ink2 mb-5 py-4 text-center text-[12.5px]">
						{t("chat_list_empty")}
					</div>
				{/if}
			{:else}
				<!-- The rows in one column, in the order they show, oldest first: a selection across messages takes the
				     DOM's order, and over rows laid out bottom to top it took the text outside its ends (desktop#660).
				     The list around them still keeps to its bottom. -->
				<div class="flex shrink-0 flex-col" {@attach keptAtLine}>
					{#if hasMoreMessages}
						<!-- Never the node the browser keeps in view (overflow-anchor none): first in the DOM, it was its
						     pick while in view, and kept in place as a page of older messages went in under it, it took the
						     reader up by the page's height. -->
						<div data-sentinel-top use:topObserverAction class="flex w-full justify-center py-4 [overflow-anchor:none]">
							{#if isLoadingMore}
								<SpinnerIcon class="text-duvet-ink2 size-5 animate-spin" />
							{/if}
						</div>
					{:else if intro}
						{@render intro()}
					{/if}

					{#each sortedMessages.toReversed() as message, j (message.id)}
						{@const i = sortedMessages.length - 1 - j}
						{@const shape = shapes[i] ?? LONE}
						{@const isPending = message.id === message.nonce}
						{@const isFailed = isPending && failedNonces.has(message.nonce ?? "")}
						{@const ephemeral = isEphemeral(message)}
						{@const isHighlighted = highlightedMessageId === message.id}
						{@const mine = !!$currentUser && message.author_id === $currentUser.id}
						{@const mentionRun = mentionRuns[i] ?? NO_MENTION}
						{@const isMention = mentionRun.mention}
						{@const callLine = callNoticeLines.get(message.id)}
						{@const barShown =
							(hoveredMessageId === message.id ||
								focusedMessageId === message.id ||
								reactingMessageId === message.id ||
								moreMenuShown === message.id) &&
							!isPending &&
							!ephemeral &&
							!!$currentUser &&
							editingMessageId !== message.id}
						{@const cursorOn = keyboard.cursor === message.id}
						{@const fadeIn = fading.has(message.id) ? "animate-message-in" : ""}
						{@const shareLine =
							message.type === MessageType.HistoryShare && message.history_share
								? sharedLine(message.author_name, message.history_share, $currentUser?.id, memberName)
								: null}
						{#if unreadDividerIdx !== null && unreadCount > 0 && i === unreadDividerIdx - 1}
							<div
								data-unread-divider
								class="text-duvet-ink mt-4 mb-2 flex items-center gap-3 text-[11.5px] leading-none font-medium select-none"
							>
								<div class="bg-duvet-line h-px flex-1"></div>
								<span class="shrink-0 whitespace-nowrap">
									{t("chat_unread_divider", { count: unreadCount })}
								</span>
								<div class="bg-duvet-line h-px flex-1"></div>
							</div>
						{/if}

						{#if shape.newDay}
							<!-- In its place in the list: it doesn't stick to the top. In flat rows it sits between two
							     hairlines, as the unread divider; bubbles, more minimal, show the day alone. -->
							<div
								data-day-separator
								class="text-duvet-ink2 pointer-events-none mt-[18px] mb-2 flex items-center justify-center gap-3 text-[11.5px] leading-none font-semibold tracking-[0.01em] select-none {fadeIn}"
							>
								{#if flat}<div data-day-rule class="bg-duvet-line h-px flex-1"></div>{/if}
								<span class="shrink-0 whitespace-nowrap">{dayLabel(message.created_at, now)}</span>
								{#if flat}<div data-day-rule class="bg-duvet-line h-px flex-1"></div>{/if}
							</div>
						{/if}

						{#if message.type === MessageType.PinNotice || callLine || shareLine}
							<!-- A notice: who pinned which message, a call of the conversation that ended, or its history shared -->
							<!-- The list's tab stop, or reached from it by the arrows (lib/message-focus.ts). -->
							<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
							<div
								data-message-id={message.id}
								tabindex={tabStopId === message.id ? 0 : -1}
								class="group/row text-duvet-ink2 relative my-3 flex flex-wrap items-center justify-center gap-1.5 rounded-xl px-10 py-1 text-[12.5px] leading-[1.3] {isHighlighted
									? 'bg-duvet-accent-tint'
									: ''} {cursorOn ? 'outline-duvet-accent outline-2 -outline-offset-2' : ''} {fadeIn}"
							>
								{#if callLine?.missed}
									<!-- Red for a call the user missed -->
									<PhoneMissedIcon class="text-duvet-danger size-3.5 shrink-0" />
								{:else if callLine}
									<PhoneIcon class="text-duvet-ink2 size-3.5 shrink-0" />
								{:else if shareLine}
									<HistoryIcon class="text-duvet-ink2 size-3.5 shrink-0" />
								{:else}
									<PinIcon class="text-duvet-ink2 size-3.5 shrink-0" />
								{/if}
								<!-- The message a pin notice pinned, which its words link to. -->
								{#snippet pinnedMessage(text: string)}<button
										type="button"
										class="text-duvet-ink font-medium hover:underline"
										onclick={() => jumpToPinned(message)}>{text}</button
									>{/snippet}
								<p class="min-w-0 text-center">
									{#if callLine}
										<Rich key={callLine.key} values={callLine.values} tags={{ b: noticeName }} />
									{:else if shareLine}
										{shareLine}
									{:else}
										<Rich
											key="chat_pin_notice"
											values={{ name: authorLabel(message), place: isConversation ? "chat" : "room" }}
											tags={{ b: noticeName, message: pinnedMessage, pins: pinsLink }}
										/>
									{/if}
									<span class="ml-1 text-[11px] tabular-nums opacity-75">{clockTime(message.created_at)}</span>
								</p>
								{#if canDeleteNotices && (hoveredMessageId === message.id || focusedMessageId === message.id)}
									<div class="{FLOATING_CARD} absolute top-1/2 right-1 z-10 flex -translate-y-1/2 rounded-xl p-0.5">
										{@render deleteButton(message)}
									</div>
								{/if}
							</div>
						{:else if flat}
							<!-- A flat row: the avatar's gutter, then the author's line on a group's first row, and the message -->
							<!-- The list's tab stop, or reached from it by the arrows (lib/message-focus.ts). -->
							<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
							<div
								data-message-id={message.id}
								tabindex={tabStopId === message.id ? 0 : -1}
								class="group/row relative -mx-[calc(var(--duvet-pad-x)-8px)] grid grid-cols-[52px_minmax(0,1fr)] py-[3px] {isMention
									? 'border-l-duvet-mention-lit border-l-3 pr-(--duvet-pad-x) pl-[calc(var(--duvet-pad-x)-3px)]'
									: 'px-(--duvet-pad-x)'} {shape.first
									? mentionRun.mention && !mentionRun.top
										? 'pt-1.5'
										: 'mt-3 pt-1.5'
									: ''} {isFailed
									? 'bg-duvet-danger/10'
									: isHighlighted
										? 'bg-duvet-accent-tint'
										: isMention
											? mentionRun.only
												? PRISM_WASH
												: PRISM_WASH_RUN
											: 'hover:bg-duvet-hover-soft'} {isPending && !isFailed
									? 'pointer-events-none opacity-50'
									: ''} {cursorOn ? 'outline-duvet-accent outline-2 -outline-offset-2' : ''} {fadeIn}"
							>
								{@render cursorHint(message, mine, isPending || ephemeral)}
								<div class="min-w-0">
									{#if shape.first}
										{@render avatar(message, 36)}
									{:else}
										<span
											class="text-duvet-ink2 block pt-[5px] text-[10.5px] leading-none tabular-nums opacity-0 select-none group-hover/row:opacity-100"
										>
											{shortClockTime(message.created_at)}
										</span>
									{/if}
								</div>
								<div class="flex min-w-0 flex-col items-start gap-1">
									<MessageReference
										{message}
										quotedCall={callNoticeLines.get(message.referenced_message?.message_id ?? "")}
										{mentionMap}
										{customEmojiMap}
										{spaceId}
										{channelId}
									/>
									{#if shape.first}
										<div class="flex max-w-full items-baseline gap-2 text-sm leading-[1.2] font-semibold">
											{@render authorName(message, "var(--duvet-ink)")}
											<AuthorTag {message} class="self-center" />
											<StatusEmoji status={authorStatus(message)} afterName class="self-center" />
											<span class="text-duvet-ink2 shrink-0 text-[11.5px] font-normal tabular-nums"
												>{headTime(message.created_at, now)}</span
											>
										</div>
									{/if}
									{@render content(message, mine, isFailed, isMention, isHighlighted)}
									<MessageReactions
										reactions={message.reactions ?? []}
										{customEmojiMap}
										onToggle={(r) => handleReactionToggle(message, r.emoji_name, r.emoji_id)}
										onShowReactors={(r) => showReactors(message, reactionKey(r))}
										onAdd={ephemeral || isPending ? undefined : () => (reactingMessageId = message.id)}
									/>
									{#if ephemeral}
										{@render ephemeralNote(message)}
									{/if}
									{#if isFailed && message.unsent_note}
										{@render unsentLine(message)}
									{/if}
								</div>
								{#if isFailed}
									{@render failedBar(message, mine)}
								{:else if barShown}
									{@render hoverBar(message, mine, null)}
								{/if}
							</div>
						{:else}
							<!-- A bubble's row: yours to the right. In a group or a room, the others' avatar sits beside their
						     group's last bubble and their name over its first; the time is under the last. -->
							<!-- The list's tab stop, or reached from it by the arrows (lib/message-focus.ts). -->
							<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
							<div
								data-message-id={message.id}
								tabindex={tabStopId === message.id ? 0 : -1}
								class="group/row relative flex flex-col rounded-2xl py-px {mine
									? 'items-end'
									: 'items-start'} {shape.first ? 'mt-2.5' : ''} {isPending && !isFailed
									? 'pointer-events-none opacity-50'
									: ''} {cursorOn ? 'outline-duvet-accent outline-2 outline-offset-2' : ''} {fadeIn}"
							>
								{@render cursorHint(message, mine, isPending || ephemeral)}
								<div class="flex w-full items-end gap-2 {mine ? 'flex-row-reverse' : ''}">
									{#if showAuthors && !mine}
										<div class="w-7 shrink-0">
											{#if shape.last}{@render avatar(message, 28)}{/if}
										</div>
									{/if}
									<div
										class="relative flex max-w-[65%] min-w-0 flex-col gap-1 @max-xl:max-w-[86%] {mine
											? 'items-end'
											: 'items-start'} {isHighlighted && !bubbled(message)
											? 'outline-duvet-accent rounded-2xl outline-[3px] outline-offset-2'
											: ''}"
									>
										{#if showAuthors && !mine && shape.first}
											<div class="flex max-w-full items-center gap-1.5 px-1 text-[12.5px] leading-[1.2] font-semibold">
												{@render authorName(message, "var(--duvet-ink2)")}
												<AuthorTag {message} />
												<StatusEmoji status={authorStatus(message)} afterName />
											</div>
										{/if}
										<MessageReference
											{message}
											quotedCall={callNoticeLines.get(message.referenced_message?.message_id ?? "")}
											{mentionMap}
											{customEmojiMap}
											{spaceId}
											{channelId}
										/>
										{@render content(message, mine, isFailed, isMention, isHighlighted)}
										{#if isFailed && message.unsent_note}
											{@render unsentLine(message)}
										{/if}
										{#if isFailed}
											{@render failedBar(message, mine)}
										{:else if barShown}
											{@render hoverBar(message, mine, shape.last ? null : clockTime(message.created_at))}
										{/if}
									</div>
								</div>
								{#if shape.last || ephemeral || message.reactions?.length}
									<div
										class="mt-1 flex max-w-[65%] flex-col gap-1 @max-xl:max-w-[86%] {mine
											? 'items-end'
											: 'items-start'} {showAuthors && !mine ? 'ml-9' : ''}"
									>
										<MessageReactions
											reactions={message.reactions ?? []}
											{customEmojiMap}
											end={mine}
											onToggle={(r) => handleReactionToggle(message, r.emoji_name, r.emoji_id)}
											onShowReactors={(r) => showReactors(message, reactionKey(r))}
											onAdd={ephemeral || isPending ? undefined : () => (reactingMessageId = message.id)}
										/>
										{#if ephemeral}
											{@render ephemeralNote(message)}
										{/if}
										{#if shape.last}
											<span class="text-duvet-ink2 px-1 text-[11px] leading-[1.3] tabular-nums select-none"
												>{clockTime(message.created_at)}</span
											>
										{/if}
									</div>
								{/if}
							</div>
						{/if}
					{/each}

					<!-- Bottom sentinel: under the newest message, in view at the bottom of a jump's pages. One height
					     whether it spins or not, and shrink-0, as a flex column would shrink it to its content: a change
					     would move the list (scroll anchoring), whose scroll asks for the page below again. Never the node
					     the browser keeps in view as a page goes in (overflow-anchor none): Firefox picked it, and so took
					     the reader to each new page's end. -->
					{#if hasMoreMessagesBelow}
						<div
							data-sentinel-bottom
							class="flex h-11 w-full shrink-0 flex-col items-center justify-center gap-1 [overflow-anchor:none]"
						>
							{#if isLoadingMoreBelow}
								<SpinnerIcon class="text-duvet-ink2 size-5 animate-spin" />
							{:else}
								<span class="text-duvet-ink2 text-xs">{t("chat_list_newer_below")}</span>
							{/if}
						</div>
					{/if}
				</div>
			{/if}
		</div>
	{/snippet}
	{#if menuTarget?.kind === "author"}
		{@render authorItems(menuTarget.userId, menuTarget.anchor)}
	{:else if menuTarget?.kind === "part"}
		<MessagePartItems
			part={menuTarget.part}
			{members}
			{space}
			conversationId={isConversation ? channelId : null}
			profiles={() => mentionProfile}
			{onMention}
		/>
	{:else if menuMessage}
		{@render messageItems(menuMessage)}
	{/if}
</ContextMenu>

<!-- Down to the newest message, once the list is well above its bottom or on a jump's pages, with how many are new. It
     leaves as it came (#822). Above the rows' bars (z-10), which drew over it from the row behind it. -->
{#if (farFromBottom || hasMoreMessagesBelow) && messages.length > 0 && !isInitialLoading}
	<button
		out:scale={{ start: 0.96, duration: motionMs(140), easing: cubicIn }}
		type="button"
		style:--composer-h={composerH}
		class="{FLOATING_CARD} animate-pop text-duvet-ink absolute right-[calc(var(--duvet-pad-x)+2px)] bottom-[calc(var(--composer-h,76px)+12px)] z-11 grid size-10 place-items-center rounded-full"
		title={t("chat_jump_newest")}
		aria-label={unreadCount > 0 ? t("chat_jump_newest_count", { count: unreadCount }) : t("chat_jump_newest")}
		onclick={jumpToNewest}
	>
		<ArrowDownIcon size={16} />
		{#if unreadCount > 0}
			<span class="{countBadgeClass()} absolute -top-[5px] -right-[5px]" aria-hidden="true"
				>{formatNumber(unreadCount)}</span
			>
		{/if}
	</button>
{/if}

<!-- An author's picture: a click opens their profile beside it (a second one closes it), a right-click their menu.
     A webhook has neither. -->
{#snippet avatar(message: Message, size: number)}
	{@const member = members.find((m) => m.id === message.author_id)}
	{#key message.author_avatar_url}
		<button
			type="button"
			class="block rounded-full {member ? 'cursor-pointer' : 'cursor-default'}"
			data-author-menu={message.webhook_id ? "" : message.author_id}
			aria-label={authorLabel(message)}
			onclick={(e) => openProfile(member, e.currentTarget)}
		>
			<UserAvatar src={message.author_avatar_url} name={authorLabel(message)} {size} />
		</button>
	{/key}
{/snippet}

<!-- An author's name, in their role's colour (or its gradient), or else in ink: a click opens their profile -->
{#snippet authorName(message: Message, ink: string)}
	{@const member = members.find((m) => m.id === message.author_id)}
	{@const style = authorColors[message.author_id] || `color: ${ink}`}
	<!-- A right-click on it opens their member menu, as on their avatar (#445): a webhook has none. -->
	{#if member}
		<button
			type="button"
			class="min-w-0 cursor-pointer truncate font-semibold hover:underline"
			{style}
			data-author-menu={message.webhook_id ? "" : message.author_id}
			onclick={(e) => openProfile(member, e.currentTarget)}>{authorLabel(message)}</button
		>
	{:else}
		<span
			class="min-w-0 cursor-default truncate font-semibold"
			{style}
			data-author-menu={message.webhook_id ? "" : message.author_id}>{authorLabel(message)}</span
		>
	{/if}
{/snippet}

<!-- What a message holds: its text (a bubble, unless the rows are flat or it's only emoji), its cards, its files and
     its components, each a piece of its own in the column -->
{#snippet content(message: Message, mine: boolean, isFailed: boolean, isMention: boolean, isHighlighted: boolean)}
	{@const own = mine && !flat}
	{#if message.type === MessageType.Voice || onlySticker(message)}
		<MessageAttachments
			{message}
			{channelName}
			link={messageIn({ spaceId, channelId }, message.id)}
			onPreview={openPreview}
		/>
	{:else if isLoading(message)}
		<!-- A bot's deferred response: it has 15 minutes to complete it -->
		<div class={flat ? "" : `${MESSAGE_CARD} px-3 py-2`}>
			<DeferredResponse {message} />
		</div>
	{:else if isComponentsV2(message)}
		<!-- The components are all of it: its files show where they place them -->
		<MessageComponents
			components={message.components ?? []}
			{space}
			{members}
			{mentionMap}
			{customEmojiMap}
			onPreview={openPreview}
			onInteract={isConversation ? undefined : (use) => interact(message, use)}
		/>
	{:else if message.loading}
		<!-- A conversation's message the engine hasn't applied or read yet: neither empty nor waiting -->
		<div class={flat ? "" : `${MESSAGE_CARD} px-3 py-2`}>
			<div class="bg-duvet-secondary-fill h-4 w-40 animate-pulse rounded-full" aria-hidden="true"></div>
			<span class="sr-only">{t("e2e_loading_message")}</span>
		</div>
	{:else if message.waiting}
		<!-- A conversation's message this device doesn't hold yet, or from before it joined the group -->
		<div class={flat ? "" : `${MESSAGE_CARD} px-3 py-2`}>
			<WaitingMessage beforeDevice={message.before_device} />
		</div>
	{:else}
		{#if editingMessageId === message.id}
			<InlineMessageEditor
				chat={channelId}
				message={message.id}
				content={message.content ?? ""}
				{mentionMap}
				{customEmojiMap}
				{members}
				rooms={space ? mentionableRooms(space) : []}
				{emojiGroups}
				spaceId={spaceId || null}
				onSave={(text) => onSaveEdit?.(message.id, text)}
				onCancel={() => (editingMessageId = null)}
			/>
		{:else if bubbled(message) || largeEmojis(message.content ?? "")}
			{@const emojiOnly = largeEmojis(message.content ?? "")}
			{@const lit = isMention && !flat && !emojiOnly}
			<div
				role="textbox"
				aria-readonly="true"
				tabindex="-1"
				use:prism={lit ? ($currentUser?.id ?? null) : null}
				class="{MESSAGE_BODY} {emojiOnly
					? MESSAGE_EMOJI_ONLY
					: flat
						? `${MESSAGE_FLAT} ${isFailed ? 'text-duvet-danger' : 'text-duvet-ink'}`
						: `${MESSAGE_BUBBLE} ${
								isFailed ? MESSAGE_BUBBLE_FAILED : lit ? PRISM_BUBBLE : own ? MESSAGE_BUBBLE_OWN : MESSAGE_BUBBLE_OTHER
							} ${isHighlighted ? MESSAGE_BUBBLE_HIGHLIGHT : lit ? '' : 'shadow-duvet-raised'}`}"
				onclick={(e) => {
					if (e.detail === 2 && editable(message, mine)) startEdit(message);
				}}
				onkeydown={(e) => {
					if (e.key === "Enter" && editable(message, mine)) startEdit(message);
				}}
			>
				{#if lit}
					<span class={PRISM_LIGHT} aria-hidden="true"></span>
					<span class={PRISM_RIM} aria-hidden="true"></span>
				{/if}
				<MessageText
					content={message.content ?? ""}
					large={emojiOnly}
					{mentionMap}
					mentionStyles={own ? undefined : mentionStyles}
					{customEmojiMap}
					{own}
					edited={message.updated_at !== message.created_at
						? t("chat_message_edited_ago", { time: formatTimestamp(message.updated_at, now) })
						: null}
				/>
			</div>
		{/if}
		{#if message.shared_by}
			<!-- A conversation's message a shared history brought to this device -->
			<span class="text-duvet-ink2 px-1 text-[11px]"
				>{t("e2e_shared_by", {
					name: memberName(message.shared_by),
				})}</span
			>
		{/if}
		<MessageCards content={message.content ?? ""} embeds={message.embeds} onPreview={(src) => openPreview(src)} />
		<MessageAttachments
			{message}
			{channelName}
			link={messageIn({ spaceId, channelId }, message.id)}
			onPreview={openPreview}
		/>
		{#if message.components?.length}
			<!-- Rows of buttons and selects below the content -->
			<MessageComponents
				components={message.components}
				{space}
				{members}
				{mentionMap}
				{customEmojiMap}
				onPreview={openPreview}
				onInteract={isConversation ? undefined : (use) => interact(message, use)}
			/>
		{/if}
	{/if}
{/snippet}

<!-- A bot's to this user alone, and not the room's: it lasts until dismissed or the app reloads. Nothing of the room's
     (reactions, replies, pins, links) applies to it, so it has no hover bar and no menu. -->
{#snippet ephemeralNote(message: Message)}
	<p class="text-duvet-ink2 flex items-center gap-1 px-1 text-xs">
		<EyeIcon class="size-3.5 shrink-0" />
		<span>{t("chat_ephemeral_note")}</span>
		<span aria-hidden="true">·</span>
		<button
			type="button"
			class="text-duvet-ink cursor-pointer hover:underline"
			onclick={() => dropEphemeral(channelId, message.id)}>{t("chat_ephemeral_dismiss")}</button
		>
	</p>
{/snippet}

<!-- What the keys do here, while keyboard navigation's cursor is on this message. -->
{#snippet cursorHint(message: Message, mine: boolean, bare: boolean)}
	{#if keyboard.cursor === message.id && !bare}
		<span
			class="{FLOATING_CARD} text-duvet-ink2 pointer-events-none absolute right-3 -bottom-3 z-10 flex items-center gap-2 rounded-lg px-[7px] py-px text-[11px] font-medium"
			aria-hidden="true"
		>
			<span><Rich key="chat_cursor_reply" values={{ key: "r" }} tags={{ kbd: hintKey }} /></span>
			{#if mine}
				<span><Rich key="chat_cursor_edit" values={{ key: "e" }} tags={{ kbd: hintKey }} /></span>
			{/if}
		</span>
	{/if}
{/snippet}

<!-- A message that didn't send: its bar stays, with Retry and Dismiss -->
{#snippet failedBar(message: Message, mine: boolean)}
	<div
		use:fitBar
		class="{FLOATING_CARD} pointer-events-auto absolute z-10 flex items-center gap-px rounded-xl p-0.5 whitespace-nowrap {flat
			? '-top-4 right-3.5'
			: mine
				? 'top-1/2 right-full mr-2 -translate-y-1/2 data-above:top-auto data-above:right-0 data-above:bottom-full data-above:mr-0 data-above:-mb-1 data-above:translate-y-0'
				: 'top-1/2 left-full ml-2 -translate-y-1/2 data-above:top-auto data-above:bottom-full data-above:left-0 data-above:-mb-1 data-above:ml-0 data-above:translate-y-0'}"
	>
		{#if !message.unsent_note}
			<button type="button" class={buttonClass("quiet", "sm")} onclick={() => onRetry(message)}
				>{t("chat_message_retry")}</button
			>
		{/if}
		<button type="button" class={buttonClass("quiet", "sm")} onclick={() => onDismiss(message.nonce!)}
			>{t("chat_message_dismiss")}</button
		>
	</div>
{/snippet}

<!-- Why a message that didn't send can only be dismissed -->
{#snippet unsentLine(message: Message)}
	<p class="text-duvet-danger px-1 text-xs">{message.unsent_note}</p>
{/snippet}

<!-- The hover bar: the time of a bubble that isn't its group's last (that one has it under it), three reactions at
     one click, the emoji picker, Reply, Edit on one's own, and More, which opens the message's menu. Mounted for the
     row under the pointer only, and while its picker or its menu is open (#326) or its menu leaving (#822). -->
{#snippet hoverBar(message: Message, mine: boolean, time: string | null)}
	<div
		use:fitBar
		class="{FLOATING_CARD} animate-tip-in absolute z-10 flex items-center gap-px rounded-xl p-0.5 whitespace-nowrap {flat
			? '-top-4 right-3.5'
			: mine
				? 'top-1/2 right-full mr-2 -translate-y-1/2 flex-row-reverse data-above:top-auto data-above:right-0 data-above:bottom-full data-above:mr-0 data-above:-mb-1 data-above:translate-y-0'
				: 'top-1/2 left-full ml-2 -translate-y-1/2 data-above:top-auto data-above:bottom-full data-above:left-0 data-above:-mb-1 data-above:ml-0 data-above:translate-y-0'}"
	>
		{#if time}
			<span class="text-duvet-ink2 px-1.5 text-[11px] leading-none font-medium tabular-nums select-none">{time}</span>
			<span class="bg-duvet-line mx-[3px] h-[18px] w-px" aria-hidden="true"></span>
		{/if}
		{#each quickReactions(QUICK_REACTIONS, recentEmoji()) as emoji (emoji)}
			<button
				type="button"
				class="hover:bg-duvet-hover grid size-7 place-items-center rounded-lg text-[13px] transition-transform duration-[120ms] hover:scale-[1.12] motion-reduce:transition-none"
				title={t("chat_react_with", { emoji })}
				aria-label={t("chat_react_with", { emoji })}
				onclick={() => quickReact(message, emoji)}
			>
				{@html renderEmoji(emoji)}
			</button>
		{/each}
		<span class="bg-duvet-line mx-[3px] h-[18px] w-px" aria-hidden="true"></span>
		<Popover.Root
			bind:open={() => reactingMessageId === message.id, (v) => (reactingMessageId = v ? message.id : null)}
		>
			<Popover.Trigger>
				{#snippet child({ props })}
					<IconButton {...props} label={t("chat_reaction_add")} title={t("chat_reaction_add")} size="sm">
						<SmilePlusIcon size={15} />
					</IconButton>
				{/snippet}
			</Popover.Trigger>
			<!-- Mounted only while open: bits-ui's Portal mounts what it holds as it's created, open or not (#319). -->
			{#if reactingMessageId === message.id}
				<Popover.Portal>
					<Popover.Content
						side="top"
						align={mine ? "start" : "end"}
						sideOffset={8}
						collisionPadding={10}
						class="z-100"
						role="dialog"
						aria-label={t("chat_reaction_add")}
					>
						<EmojiPicker onSelect={(emoji) => handleReactionPick(message.id, emoji)} groups={emojiGroups} />
					</Popover.Content>
				</Popover.Portal>
			{/if}
		</Popover.Root>
		<IconButton label={t("chat_reply")} title={t("chat_reply")} size="sm" onclick={() => onReply?.(message)}>
			<ReplyIcon size={15} />
		</IconButton>
		{#if canForward(message)}
			<IconButton label={t("chat_forward")} title={t("chat_forward")} size="sm" onclick={() => forward(message)}>
				<ForwardIcon size={15} />
			</IconButton>
		{/if}
		{#if editable(message, mine)}
			<IconButton
				label={t("chat_edit_message")}
				title={t("chat_edit_message")}
				size="sm"
				onclick={() => startEdit(message)}
			>
				<PencilIcon size={15} />
			</IconButton>
		{/if}
		<!-- The menu's own root and portal, as Menu.svelte draws them, but mounted only while open: a portal mounts what
		     it holds as it's created, and every row the pointer passes would leave its menu's behind (#319). -->
		<DropdownMenu.Root bind:open={() => moreMenuFor === message.id, (v) => (moreMenuFor = v ? message.id : null)}>
			<DropdownMenu.Trigger>
				{#snippet child({ props })}
					<IconButton
						{...props}
						label={t("chat_message_more")}
						title={t("chat_message_more")}
						size="sm"
						active={moreMenuFor === message.id}
					>
						<EllipsisIcon size={15} />
					</IconButton>
				{/snippet}
			</DropdownMenu.Trigger>
			{#if moreMenuShown === message.id}
				<DropdownMenu.Portal>
					<!-- The panel's positioner takes no layer of its own: this holds it, at the menu's. Leaving, it takes no
					     presses: the page under it has them at once (#822). -->
					<div class="fixed top-0 left-0" style={layerStyle(moreMenuLayer)} inert={moreMenuFor !== message.id}>
						<!-- Mounted while it's held (forceMount), as Menu.svelte's: bits-ui lifts its lock on the page as it
						     starts to close. -->
						<DropdownMenu.Content
							forceMount
							side="bottom"
							align={mine ? "start" : "end"}
							sideOffset={6}
							collisionPadding={10}
							aria-label={t("chat_message_menu")}
							class="{MENU_PANEL} origin-(--bits-floating-transform-origin)"
						>
							{@render messageItems(message)}
						</DropdownMenu.Content>
						{#if moreMenuFor === message.id}
							<span hidden data-message={message.id} bind:this={moreMenuHold} out:held></span>
						{/if}
					</div>
				</DropdownMenu.Portal>
			{/if}
		</DropdownMenu.Root>
	</div>
{/snippet}

<!-- A message's menu, from its More button and from a right-click: a row of reactions, then what the hover bar has and
     the rest: its thread, its link, who reacted, its pin, its author's menu, and Delete for those who may. A notice has
     what its row offers, a bot's ephemeral message its Dismiss, and one that didn't send its bar's Retry and Dismiss,
     with Copy text (#445). -->
{#snippet messageItems(message: Message)}
	{@const mine = !!$currentUser && message.author_id === $currentUser.id}
	{#if isNotice(message)}
		{@const notice = noticeMenuOf(message)}
		{#if notice?.jump}
			<MenuItem icon={JumpIcon} onSelect={() => jumpToPinned(message)}>{t("chat_jump_to_message")}</MenuItem>
		{/if}
		{#if notice?.pins}
			<MenuItem icon={PinIcon} onSelect={() => pinsPanelRequest.set({ id: crypto.randomUUID(), channelId })}
				>{t("chat_pins_title")}</MenuItem
			>
		{/if}
		{#if notice?.call}
			<MenuItem icon={PhoneIcon} onSelect={callBackHere}
				>{notice.call === "join" ? t("call_history_join_tip") : t("call_history_call_tip")}</MenuItem
			>
		{/if}
		{#if notice?.delete}
			{#if notice.jump || notice.pins || notice.call}<MenuSeparator />{/if}
			<MenuItem icon={TrashIcon} danger onSelect={() => void handleDelete(message.id)}
				>{t("chat_delete_message")}</MenuItem
			>
		{/if}
	{:else if isEphemeral(message)}
		<MenuItem icon={DismissIcon} onSelect={() => dropEphemeral(channelId, message.id)}
			>{t("chat_ephemeral_dismiss")}</MenuItem
		>
	{:else if message.id === message.nonce}
		{@const failed = failedMenu(message)}
		{#if failed.retry}
			<MenuItem icon={RetryIcon} onSelect={() => onRetry(message)}>{t("chat_message_retry")}</MenuItem>
		{/if}
		{#if failed.copyText}
			<MenuItem icon={CopyIcon} onSelect={() => copyText(message)}>{t("chat_copy_text")}</MenuItem>
		{/if}
		<MenuItem icon={DismissIcon} onSelect={() => onDismiss(message.nonce!)}>{t("chat_message_dismiss")}</MenuItem>
	{:else}
		<div class="border-duvet-line mb-1.5 flex items-center gap-0.5 border-b px-0.5 pt-0.5 pb-1.5">
			{#each quickReactions(MENU_REACTIONS, recentEmoji()) as emoji (emoji)}
				<DropdownMenu.Item
					class="data-highlighted:bg-duvet-hover grid size-9 cursor-pointer place-items-center rounded-[10px] text-base transition-transform duration-[120ms] outline-none hover:scale-[1.15] motion-reduce:transition-none"
					aria-label={t("chat_react_with", { emoji })}
					onSelect={() => quickReact(message, emoji)}
				>
					{@html renderEmoji(emoji)}
				</DropdownMenu.Item>
			{/each}
			<DropdownMenu.Item
				class="text-duvet-ink2 data-highlighted:bg-duvet-hover data-highlighted:text-duvet-ink ml-auto grid size-9 cursor-pointer place-items-center rounded-[10px] outline-none"
				aria-label={t("chat_reactions_more")}
				title={t("chat_reactions_more")}
				onSelect={() => (reactingMessageId = message.id)}
			>
				<SmilePlusIcon size={18} />
			</DropdownMenu.Item>
		</div>
		<MenuItem icon={ReplyIcon} onSelect={() => onReply?.(message)}>{t("chat_reply")}</MenuItem>
		{#if canForward(message)}
			<MenuItem icon={ForwardIcon} onSelect={() => forward(message)}>{t("chat_forward")}</MenuItem>
		{/if}
		<MenuItem icon={ThreadIcon} onSelect={() => void openThreadModal(message)}>{t("chat_thread_view")}</MenuItem>
		{#if messageText(message)}
			<MenuItem icon={CopyIcon} onSelect={() => copyText(message)}>{t("chat_copy_text")}</MenuItem>
		{/if}
		<MenuItem icon={LinkIcon} onSelect={() => copyLink(message)}>{t("chat_copy_link")}</MenuItem>
		{@render reactionsItem(message)}
		{#if editable(message, mine)}
			<MenuItem icon={PencilIcon} onSelect={() => startEdit(message)}>{t("chat_edit_message")}</MenuItem>
		{/if}
		{#if canPin}
			<MenuItem
				icon={message.pinned_at ? PinOffIcon : PinIcon}
				disabled={pinningMessageId === message.id}
				onSelect={() => void togglePin(message)}
			>
				{message.pinned_at ? t("chat_unpin") : t("chat_pin")}
			</MenuItem>
		{/if}
		{#if !message.webhook_id}
			<MenuSub label={authorLabel(message)} icon={UserIcon}>
				{@render authorItems(message.author_id, null, message.id)}
			</MenuSub>
		{/if}
		{#if mine || currentUserCan(Permission.ManageMessages)}
			<MenuSeparator />
			<MenuItem icon={TrashIcon} danger onSelect={() => void handleDelete(message.id)}
				>{t("chat_delete_message")}</MenuItem
			>
		{/if}
	{/if}
{/snippet}

<!-- Who reacted, in the menu of a message that has reactions -->
{#snippet reactionsItem(message: Message)}
	{#if message.reactions?.length}
		<MenuItem icon={UsersIcon} onSelect={() => showReactors(message)}>{t("chat_reactions")}</MenuItem>
	{/if}
{/snippet}

<!-- A member's menu (MemberMenu, every list's): from a right-click on their avatar, beside which its Profile opens, and
     under their name in their message's menu (in a direct conversation's bubbles there's no avatar to click), where
     their profile opens beside their name's message. -->
{#snippet authorItems(userId: string, anchor: HTMLElement | null, messageId?: string)}
	{@const member = members.find((m) => m.id === userId)}
	<MemberMenu
		person={authorOf(userId)}
		{space}
		onProfile={member ? () => openAuthorProfile(member, anchor, messageId) : undefined}
		{onMention}
		onRemoveFromGroup={onRemoveMember}
		conversationId={isConversation ? channelId : null}
	/>
{/snippet}

{#snippet deleteButton(message: Message)}
	<IconButton
		label={t("chat_delete_message")}
		title={t("chat_delete_message")}
		size="sm"
		class="hover:text-duvet-danger"
		disabled={deletingMessageId === message.id}
		onclick={() => handleDelete(message.id)}
	>
		{#if deletingMessageId === message.id}
			<SpinnerIcon size={15} class="animate-spin" />
		{:else}
			<TrashIcon size={15} />
		{/if}
	</IconButton>
{/snippet}

<!-- A message's thread: its messages, each replied to from here, over the thread's own message box. -->
<Sheet
	bind:open={threadModalOpen}
	title={t("chat_thread_title")}
	description={threadRootMessage ? t("chat_thread_from", { name: authorLabel(threadRootMessage) }) : undefined}
	class="min-w-[min(672px,calc(100%-48px))]"
>
	<div bind:this={threadScrollEl} class="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 py-1">
		{#if threadLoading}
			<div class="flex items-center justify-center py-8">
				<SpinnerIcon class="text-duvet-ink2 size-6 animate-spin" />
			</div>
		{:else if threadError}
			<p class="text-duvet-danger text-sm">{threadError}</p>
		{:else if threadShown.length === 0}
			<p class="text-duvet-ink2 text-sm">{t("chat_thread_empty")}</p>
		{:else}
			{@const threadMsgMap = new Map(threadShown.map((m) => [m.id, m]))}
			<ContextMenu label={threadMenu?.kind === "message" ? t("chat_message_menu") : undefined}>
				{#snippet target(props)}
					<div
						{...withoutLongPress(props)}
						class="flex flex-col gap-2"
						onclickcapture={openMention}
						oncontextmenu={(e) => {
							if (pickThreadMenu(e)) (props.oncontextmenu as ((e: MouseEvent) => void) | undefined)?.(e);
						}}
					>
						{@render threadCards(threadMsgMap)}
					</div>
				{/snippet}
				{#if threadMenu?.kind === "part"}
					<MessagePartItems
						part={threadMenu.part}
						{members}
						{space}
						conversationId={isConversation ? channelId : null}
						profiles={() => mentionProfile}
					/>
				{:else if threadMenu}
					{@const message = threadMenu.message}
					{@const root = threadRootMessage}
					{#if onThreadReply && root && repliedInThread(message)}
						<MenuItem icon={ReplyIcon} onSelect={() => onThreadReply(message, root)}>{t("chat_reply")}</MenuItem>
					{/if}
					<MenuItem
						icon={JumpIcon}
						onSelect={() => jumpToMessageRequest.set({ id: crypto.randomUUID(), ...threadLink(message) })}
						>{t("chat_jump_to_message")}</MenuItem
					>
					<MenuItem
						icon={LinkIcon}
						onSelect={() =>
							void navigator.clipboard.writeText(duvetLinkUrl({ message: threadLink(message) })).catch(console.error)}
						>{t("chat_copy_link")}</MenuItem
					>
					{#if messageText(message)}
						<MenuItem icon={CopyIcon} onSelect={() => copyText(message)}>{t("chat_copy_text")}</MenuItem>
					{/if}
				{/if}
			</ContextMenu>
		{/if}
	</div>
	<!-- The thread's own message box, which replies in it -->
	{#if threadComposer && threadRootMessage && !threadLoading && !threadError}
		<div class="-mx-4 -mb-4">
			{@render threadComposer(threadRootMessage)}
		</div>
	{/if}
</Sheet>

<!-- A thread's messages, each in its card, with Reply. -->
{#snippet threadCards(threadMsgMap: Map<string, Message>)}
	{#each threadShown as threadMsg (threadMsg.id)}
		{@const parentMsg = threadMsg.ref_message_id ? threadMsgMap.get(threadMsg.ref_message_id) : null}
		{@const parentCall = parentMsg ? callNotice(parentMsg, $currentUser?.id, joined) : null}
		{@const root = threadRootMessage}
		<div data-thread-message={threadMsg.id} class="group {MESSAGE_CARD} relative px-3 py-2.5">
			<!-- As the pins and the search show a message, a reply's quote above it: its quote of a call notice says what
			     the call's row does -->
			<MessagePreview
				message={threadMsg}
				{spaceId}
				{channelId}
				{members}
				{mentionMap}
				{customEmojiMap}
				quotedCall={parentCall}
				onPreview={previewFromThread}
			/>
			<!-- A message of the thread is replied to from here, as from the chat; not a notice, an ephemeral message,
			     nor one still being sent (its ID is its nonce) -->
			{#if onThreadReply && root && repliedInThread(threadMsg)}
				<IconButton
					label={t("chat_thread_reply_to", { name: authorLabel(threadMsg) })}
					title={t("chat_reply")}
					size="sm"
					class="absolute top-1.5 right-1.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100 motion-reduce:transition-none"
					onclick={() => onThreadReply(threadMsg, root)}
				>
					<ReplyIcon size={14} />
				</IconButton>
			{/if}
		</div>
	{/each}
{/snippet}

<ImagePreview src={previewSrc} alt={previewAlt} bind:open={previewOpen} />

<MentionProfile bind:this={mentionProfile} {members} {space} />

<!-- The profile a click on an author's name or avatar opens, beside it: one for the list, not one for each row -->
{#if profileFor}
	<MemberProfilePopover
		member={profileFor.member}
		{spaceId}
		{space}
		side="right"
		open
		anchor={profileFor.anchor}
		onOpenChange={(isOpen) => {
			if (!isOpen) closeProfile();
		}}
	/>
{/if}

<!-- A notice's name (who pinned, who called), and its link to the chat's pinned messages. -->
{#snippet noticeName(text: string)}<span class="text-duvet-ink font-medium">{text}</span>{/snippet}
{#snippet pinsLink(text: string)}<button
		type="button"
		class="text-duvet-accent-text font-medium hover:underline"
		onclick={() => pinsPanelRequest.set({ id: crypto.randomUUID(), channelId })}>{text}</button
	>{/snippet}

<!-- A key of the keyboard's cursor hint. -->
{#snippet hintKey(text: string)}<kbd class="text-duvet-ink font-bold">{text}</kbd>{/snippet}
