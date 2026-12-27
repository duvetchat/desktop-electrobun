<script lang="ts" module>
	/** The Friends page's lists, and adding a friend, which the sidebar's Friends menu opens too (#753). */
	export type FriendsTab = "friends" | "pending" | "sent" | "add";
</script>

<script lang="ts">
	import { onMount, type Snippet } from "svelte";
	import { getApiError } from "$lib/api/api";
	import type { PaneTitle } from "$lib/pane";
	import DragRegion from "$lib/components/DragRegion.svelte";
	import { get } from "svelte/store";
	import {
		currentUser,
		pendingFriendRequests,
		sentFriendRequests,
		friends,
		conversations,
		userActivities,
	} from "$lib/stores.svelte";
	import {
		sendFriendRequest,
		getPendingRequests,
		getSentRequests,
		rejectFriendRequest,
		getFriends,
		unfriend,
		type FriendRequest,
		type Friend,
	} from "$lib/api/friends";
	import { getConversations } from "$lib/api/conversations";
	import { createDM, createGroup } from "$lib/e2e/engine.svelte";
	import {
		UserPlus,
		UserCheck,
		UserX,
		Users,
		Clock,
		Send,
		MessageSquare,
		Check,
		Copy,
		ChevronLeft,
		Gamepad2 as GameIcon,
		Music as MusicIcon,
		Search,
		User as UserIcon,
		X as XIcon,
	} from "@lucide/svelte";
	import MascotPeek from "$lib/components/MascotPeek.svelte";
	import MemberMenu from "$lib/components/MemberMenu.svelte";
	import ContextMenu from "$lib/components/ui/ContextMenu.svelte";
	import MenuItem from "$lib/components/ui/MenuItem.svelte";
	import MenuSeparator from "$lib/components/ui/MenuSeparator.svelte";
	import { withoutLongPress } from "$lib/default-menu";
	import { personOf } from "$lib/member-menu";
	import DuvetCode from "$lib/components/people/DuvetCode.svelte";
	import { activityLine, shownActivities } from "$lib/activity";
	import { confirmAction } from "$lib/stores/confirm.svelte";
	import UserAvatar from "$lib/components/UserAvatar.svelte";
	import { presenceCut } from "$lib/components/ui/cut-outs";
	import StatusDot from "$lib/components/StatusDot.svelte";
	import StatusEmoji from "$lib/components/StatusEmoji.svelte";
	import type { CustomStatus } from "$lib/custom-status";
	import ConversationView from "$lib/components/ConversationView.svelte";
	import {
		buttonClass,
		cardIconButtonClass,
		countBadgeClass,
		FOCUS_RING,
		FOCUS_RING_INSET,
	} from "$lib/components/ui/recipes";
	import { scrollSideways } from "$lib/sideways-scroll";
	import { FRIEND_ROW_TRIGGER } from "$lib/components/people/recipes";
	import Sheet from "$lib/components/ui/Sheet.svelte";
	import { ERROR_NOTE, FIELD_LABEL, fieldClass } from "$lib/overlay-forms";
	import MessageSearch from "$lib/components/MessageSearch.svelte";
	import type { MessageLink } from "$lib/urls";
	import MemberProfilePopover from "$lib/components/MemberProfilePopover.svelte";
	import PersonButton from "$lib/components/PersonButton.svelte";
	import { getAvatarURL } from "$lib/common/common";
	import { acceptRequest, declineRequest } from "$lib/friend-requests";
	import {
		getUserMobileOnly,
		getUserOnlineStatus,
		rememberConversationStatuses,
		rememberFriendStatuses,
	} from "$lib/api/ws/connection";
	import { friendMember, friendUser } from "$lib/friends";
	import { newConversation, pickFriend, startsDirectMessage, type NewChatKind } from "$lib/groups";
	import { userStatusToString, type MemberOnSidebar } from "$lib/types";
	import Rich from "$lib/components/Rich.svelte";
	import { t, type MessageKey } from "$lib/i18n";
	import { formatDate, formatNumber } from "$lib/i18n/format";

	let {
		activeConversationId = $bindable<string | null>(null),
		showGroupModal = $bindable(false),
		newChatKind = "group",
		tab: activeTab = $bindable<FriendsTab>("friends"),
		onOpenConversation,
		onOpenMessage,
		title = null,
	}: {
		activeConversationId?: string | null;
		showGroupModal?: boolean;
		/** What the new group dialog opens for: a group, or a direct message with one friend (the Create chooser's Chat,
		 * #771). The page sets it each time it opens the dialog. */
		newChatKind?: NewChatKind;
		/** What the page shows: a list, or Add friend. */
		tab?: FriendsTab;
		/** Opens a conversation somewhere else (a tab in a pane); without it, it opens here. */
		onOpenConversation?: (conversationId: string) => void;
		/** Opens a message the bar's search found, a room's in a pane, which this view would hide. */
		onOpenMessage?: (link: MessageLink) => void;
		/** While the tabs are hidden, the bar is the window's title line, with both its corners (#834), as a pane's. */
		title?: PaneTitle<Snippet>;
	} = $props();

	function openConversation(id: string) {
		if (onOpenConversation) onOpenConversation(id);
		else activeConversationId = id;
	}

	// The lists in the bar's segmented control; adding a friend is the bar's own button. Requests waiting on the user
	// are counted in the accent. The call history, a list here until the redesign (#357), opens from the sidebar's
	// header.
	const tabs = $derived<{ id: FriendsTab; label: string; count: number; alert?: boolean }[]>([
		{ id: "friends", label: t("people_friends_tab_all"), count: $friends.length },
		{ id: "pending", label: t("people_friends_tab_pending"), count: $pendingFriendRequests.length, alert: true },
		{ id: "sent", label: t("people_friends_tab_sent"), count: $sentFriendRequests.length },
	]);
	const focusRing = FOCUS_RING;

	// The friends, those matching the search, online first (idle and do not disturb are there too), with what each is
	// playing or listening to.
	let query = $state("");
	const friendGroups = $derived.by(() => {
		const q = query.trim().toLowerCase();
		const rows = $friends
			.map((friend) => ({
				friend,
				member: friendMember(
					friend,
					$currentUser?.id,
					friendStatus(friend),
					getUserMobileOnly(getFriendUserId(friend)),
				),
			}))
			.filter(
				({ member }) =>
					!q || member.username.toLowerCase().includes(q) || member.raw_username.toLowerCase().includes(q),
			)
			.map(({ friend, member }) => {
				const activity = shownActivities($userActivities[member.id])[0];
				return { friend, member, activity: activity ? activityLine(activity) : null };
			});
		const groups = [
			{ id: "online", title: t("people_presence_online"), friends: rows.filter((r) => r.member.status !== "offline") },
			{
				id: "offline",
				title: t("people_presence_offline"),
				friends: rows.filter((r) => r.member.status === "offline"),
			},
		];
		return groups.some((g) => g.friends.length > 0) ? groups : [];
	});
	// The friends online now (idle and do not disturb are there too), for the line under the page's title.
	const onlineFriends = $derived($friends.filter((friend) => friendStatus(friend) !== "offline").length);
	const activeConversation = $derived($conversations.find((c) => c.id === activeConversationId) ?? null);
	// An open conversation that leaves the list (the user left its group, or was removed from it) closes, and stays
	// closed should it come back.
	$effect(() => {
		if (activeConversationId && !activeConversation) activeConversationId = null;
	});

	let addUserId = $state("");
	// The API's error, or its fallback. The form's own notices are flags, drawn in the app's language of the moment.
	let addError = $state("");
	let addMissingId = $state(false);
	let addSent = $state(false);
	let loading = $state(false);

	// What the last copy of the user's ID, under their Duvet code, came to: copied, which its button says and a screen
	// reader is told for two seconds, or a failure, said under the button until the next try.
	let idCopy = $state<"copied" | "failed" | null>(null);
	let idCopiedTimer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => () => clearTimeout(idCopiedTimer));

	async function copyMyId(id: string) {
		clearTimeout(idCopiedTimer);
		try {
			await navigator.clipboard.writeText(id);
		} catch (err) {
			console.error("[Friends] Failed to copy the user's ID:", err);
			idCopy = "failed";
			return;
		}
		idCopy = "copied";
		idCopiedTimer = setTimeout(() => (idCopy = null), 2000);
	}

	// Group creation state
	let groupName = $state("");
	let selectedFriendIds = $state(new Set<string>());
	// The API's error, or the dialog's own refusal as a key, drawn in the app's language of the moment.
	let groupError = $state("");
	let groupRefusal = $state<MessageKey | null>(null);

	function toggleFriend(uid: string) {
		selectedFriendIds = pickFriend(selectedFriendIds, uid, newChatKind);
		groupError = "";
		groupRefusal = null;
	}
	// The dialog's title and button say a chat while it starts one: opened for a chat, or a group's with one friend.
	const startsChat = $derived(startsDirectMessage(newChatKind, selectedFriendIds.size));

	function closeGroupModal() {
		showGroupModal = false;
		groupName = "";
		selectedFriendIds = new Set();
		groupError = "";
		groupRefusal = null;
	}

	onMount(async () => {
		try {
			let pending = get(pendingFriendRequests);
			let sent = get(sentFriendRequests);
			let friendList = get(friends);
			let convList = get(conversations);

			// Only fetch if the WS READY handler hasn't populated the stores yet
			const needsFetch = pending.length === 0 && sent.length === 0 && friendList.length === 0 && convList.length === 0;
			if (needsFetch) {
				[pending, sent, friendList, convList] = await Promise.all([
					getPendingRequests(),
					getSentRequests(),
					getFriends(),
					getConversations(),
				]);
				pendingFriendRequests.set(pending);
				sentFriendRequests.set(sent);
				rememberFriendStatuses(friendList);
				friends.set(friendList);
				rememberConversationStatuses(convList);
				conversations.set(convList);
			}
		} catch (err) {
			console.error("[Friends] Failed to load:", err);
		}
	});

	async function handleSendRequest() {
		addError = "";
		addMissingId = false;
		addSent = false;
		if (!addUserId.trim()) {
			addMissingId = true;
			return;
		}
		loading = true;
		try {
			await sendFriendRequest(addUserId.trim());
			addSent = true;
			addUserId = "";
			const sent = await getSentRequests();
			sentFriendRequests.set(sent);
		} catch (err) {
			addError = getApiError(err, t("people_friends_send_failed"));
		} finally {
			loading = false;
		}
	}

	async function handleAccept(request: FriendRequest) {
		try {
			await acceptRequest(request);
		} catch (err) {
			console.error("[Friends] Accept failed:", err);
		}
	}

	async function handleReject(request: FriendRequest) {
		try {
			await declineRequest(request);
		} catch (err) {
			console.error("[Friends] Reject failed:", err);
		}
	}

	async function handleCancelSent(request: FriendRequest) {
		try {
			await rejectFriendRequest(request.id);
			sentFriendRequests.update((reqs) => reqs.filter((r) => r.id !== request.id));
		} catch (err) {
			console.error("[Friends] Cancel failed:", err);
		}
	}

	// Removing a friend can't be undone from here: it asks first.
	function confirmUnfriend(friend: Friend) {
		const other = friendUser(friend, get(currentUser)?.id);
		void confirmAction(
			t("people_friend_remove_confirm", { name: other.alias ?? other.username }),
			t("people_remove_action"),
			() => handleUnfriend(friend),
			t("people_remove_busy"),
		);
	}

	async function handleUnfriend(friend: Friend) {
		const me = get(currentUser);
		if (!me) return;
		const otherUserId = friend.sender_id === me.id ? friend.recipient_id : friend.sender_id;
		try {
			await unfriend(otherUserId);
			friends.update((list) => list.filter((f) => f.id !== friend.id));
		} catch (err) {
			console.error("[Friends] Unfriend failed:", err);
		}
	}

	function getFriendUserId(friend: Friend): string {
		const me = get(currentUser);
		if (!me) return "";
		return friend.sender_id === me.id ? friend.recipient_id : friend.sender_id;
	}

	// A friend's status, offline included, as the DM list shows it: friends hear each other's, with or without a space
	// in common.
	function friendStatus(friend: Friend): MemberOnSidebar["status"] {
		return userStatusToString(getUserOnlineStatus(getFriendUserId(friend)));
	}

	// The row whose profile card is open: a friend's, or a request's in Pending. Not in Sent, where the card would offer
	// to send the request again, which the API refuses while it waits.
	let profileOpenFor = $state<string | null>(null);

	// The row a right-click is on, for its menu (#445): a friend's member menu, which holds the row's Message and Remove; a
	// request received, its Accept and Decline, Profile and Copy user ID; a request sent, its Cancel and Copy user ID.
	type RowMenu =
		| { kind: "friend"; friend: Friend; member: MemberOnSidebar }
		| { kind: "received"; request: FriendRequest }
		| { kind: "sent"; request: FriendRequest };
	let rowMenu = $state.raw<RowMenu | null>(null);
	function pickRow(e: MouseEvent): boolean {
		const row = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-friend-row]") : null;
		const [kind, id] = row?.dataset.friendRow?.split(":") ?? [];
		if (kind === "friend") {
			const found = friendGroups.flatMap((g) => g.friends).find((r) => r.friend.id === id);
			rowMenu = found ? { kind, friend: found.friend, member: found.member } : null;
		} else if (kind === "received" || kind === "sent") {
			const request = (kind === "received" ? $pendingFriendRequests : $sentFriendRequests).find((r) => r.id === id);
			rowMenu = request ? { kind, request } : null;
		} else rowMenu = null;
		return rowMenu !== null;
	}
	const copyId = (id: string) => void navigator.clipboard.writeText(id).catch(console.error);

	// A friend's banner shows faintly behind their row, and one that fails to load is tried again, as in the member list.
	const MAX_BANNER_RETRIES = 3;
	const BANNER_RETRY_DELAY = 2000;
	let bannerErrors = $state(new Set<string>());
	let bannerRetryCounts = $state(new Map<string, number>());

	function handleBannerError(userId: string) {
		const count = (bannerRetryCounts.get(userId) ?? 0) + 1;
		bannerRetryCounts.set(userId, count);
		if (count < MAX_BANNER_RETRIES) {
			bannerErrors.add(userId);
			bannerErrors = new Set(bannerErrors);
			setTimeout(() => {
				bannerErrors.delete(userId);
				bannerErrors = new Set(bannerErrors);
			}, BANNER_RETRY_DELAY * count);
		} else {
			bannerErrors.add(userId);
			bannerErrors = new Set(bannerErrors);
		}
	}

	async function handleOpenDM(friend: Friend) {
		const me = get(currentUser);
		if (!me) return;
		const otherUserId = getFriendUserId(friend);
		try {
			const conv = await createDM(otherUserId);
			conversations.update((list) => {
				if (list.some((c) => c.id === conv.id)) return list;
				return [conv, ...list];
			});
			openConversation(conv.id);
		} catch (err) {
			console.error("[DM] Failed to open DM:", err);
		}
	}

	async function handleCreateGroup() {
		groupError = "";
		groupRefusal = null;
		const plan = newConversation(selectedFriendIds, groupName, newChatKind);
		if (plan.kind === "refused") {
			groupRefusal = plan.why;
			return;
		}
		try {
			const conv = plan.kind === "dm" ? await createDM(plan.userId) : await createGroup(plan.name, plan.userIds);
			conversations.update((list) => {
				if (list.some((c) => c.id === conv.id)) return list;
				return [conv, ...list];
			});
			closeGroupModal();
			openConversation(conv.id);
		} catch (err) {
			groupError = getApiError(err, plan.kind === "dm" ? t("people_new_chat_failed") : t("people_new_group_failed"));
		}
	}
</script>

{#snippet empty(
	mood: "awake" | "shy" | "peek",
	title: string,
	line: string,
	action?: { label: string; run: () => void },
)}
	<div class="flex flex-col items-center px-6 py-16 text-center">
		<MascotPeek class="w-24" {mood} />
		<p class="text-duvet-ink mt-4 text-base font-bold">{title}</p>
		<p class="text-duvet-ink2 mt-1 max-w-80 text-sm">{line}</p>
		{#if action}
			<button
				type="button"
				class="bg-duvet-accent text-duvet-on-accent shadow-duvet-raised mt-5 flex h-9 items-center gap-2 rounded-xl px-4 text-sm font-bold transition hover:brightness-110 motion-reduce:transition-none {focusRing}"
				onclick={action.run}
			>
				<UserPlus class="size-4" />
				{action.label}
			</button>
		{/if}
	</div>
{/snippet}

{#snippet tabular(text: string)}<span class="tabular-nums">{text}</span>{/snippet}

{#snippet person(
	id: string,
	avatar: string | null,
	name: string,
	username: string,
	custom: CustomStatus | null | undefined,
	status?: MemberOnSidebar["status"],
)}
	<div class="relative shrink-0">
		<UserAvatar
			src={getAvatarURL(id, avatar)}
			{name}
			size={40}
			cut={status && presenceCut(40, { right: 2, bottom: 2 })}
		/>
		{#if status}
			<StatusDot {status} avatar={40} class="absolute -right-0.5 -bottom-0.5" />
		{/if}
	</div>
	<div class="flex min-w-0 flex-1 flex-col leading-tight">
		<!-- Their custom status's emoji after their name (#845), as the friends' rows have it. -->
		<span class="flex min-w-0 items-center gap-1 text-sm">
			<span class="text-duvet-ink truncate font-bold">{name}</span>
			<StatusEmoji status={custom} afterName />
		</span>
		<span class="text-duvet-ink2 truncate text-xs">@{username}</span>
	</div>
{/snippet}

<div class="bg-duvet-bg text-duvet-ink flex h-full flex-col">
	{#if activeConversation}
		<div class="flex h-full flex-col overflow-hidden">
			<div class="border-duvet-line flex h-9 shrink-0 items-center border-b px-2">
				<button
					class="text-duvet-ink2 hover:bg-duvet-card hover:text-duvet-ink flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold transition-colors motion-reduce:transition-none {focusRing}"
					onclick={() => {
						activeConversationId = null;
					}}
				>
					<ChevronLeft class="size-3.5" />
					{t("people_friends_back")}
				</button>
			</div>
			{#key activeConversationId}
				<ConversationView
					conversation={activeConversation}
					onMemberAdded={(m) => {
						if (!activeConversationId) return;
						conversations.update((list) =>
							list.map((c) => {
								if (c.id !== activeConversationId) return c;
								if (c.members.some((x) => x.id === m.id || x.user_id === m.user_id)) return c;
								return { ...c, members: [...c.members, m] };
							}),
						);
					}}
				/>
			{/key}
		</div>
	{:else}
		<!-- The bar, as a pane's header (S-11, S-34): the title with how many friends are online, the lists as a segmented
		     control, the search everywhere, as the mobile app has on its home, and adding a friend. Its parts fold by the
		     room they have between the window's corners (#906): the search to its icon, then the button to its own, and
		     past that the lists scroll sideways. -->
		<div class="border-duvet-line flex h-[52px] shrink-0 items-center border-b">
			{@render title?.start?.()}
			<div class="@container/pane flex h-full min-w-0 flex-1 items-center gap-3 pl-3 {title?.end ? 'pr-3' : 'pr-2.5'}">
				<div class="flex shrink-0 items-center gap-2.5">
					<span
						class="bg-duvet-secondary-fill text-duvet-accent-text grid size-7 shrink-0 place-items-center rounded-full"
					>
						<Users class="size-4" />
					</span>
					<div class="flex flex-col @max-lg/pane:sr-only">
						<h2 class="text-duvet-ink text-[16.5px] leading-[1.15] font-semibold tracking-[-0.012em]">
							{t("people_friends_title")}
						</h2>
						<span class="text-duvet-ink2 text-[11.5px] leading-[1.3]"
							>{t("people_friends_online", { count: onlineFriends })}</span
						>
					</div>
				</div>
				<div
					class="bg-duvet-seg-track rounded-control flex min-w-0 items-center overflow-x-auto p-[3px] [scrollbar-width:none]"
					role="tablist"
					aria-label={t("people_friends_title")}
					onwheel={(e) => scrollSideways(e, e.currentTarget)}
				>
					{#each tabs as tab (tab.id)}
						{@const chosen = activeTab === tab.id}
						<button
							type="button"
							role="tab"
							aria-selected={chosen}
							class="flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-3 text-[12.5px] font-medium transition-colors duration-[120ms] motion-reduce:transition-none {FOCUS_RING_INSET} {chosen
								? 'bg-duvet-seg-thumb text-duvet-ink shadow-duvet-control'
								: 'text-duvet-ink2 hover:text-duvet-ink'}"
							onclick={() => (activeTab = tab.id)}
						>
							{tab.label}
							{#if tab.count}
								<span
									class="{countBadgeClass('sm', false)} {tab.alert
										? 'bg-duvet-accent text-duvet-on-accent'
										: 'bg-duvet-secondary-fill text-duvet-ink2'}">{formatNumber(tab.count)}</span
								>
							{/if}
						</button>
					{/each}
				</div>
				{#if title}
					<DragRegion class="h-full flex-1" />
				{:else}
					<span class="flex-1"></span>
				{/if}
				<MessageSearch everywhere onJump={onOpenMessage} />
				<button
					type="button"
					class="{buttonClass(
						activeTab === 'add' ? 'secondary' : 'primary',
					)} {focusRing} @max-2xl/pane:w-[34px] @max-2xl/pane:px-0"
					title={t("people_friends_add")}
					aria-pressed={activeTab === "add"}
					onclick={() => (activeTab = "add")}
				>
					<UserPlus class="size-4" />
					<span class="@max-2xl/pane:sr-only">{t("people_friends_add")}</span>
				</button>
			</div>
			{@render title?.end?.()}
		</div>

		<div class="flex-1 overflow-y-auto">
			<ContextMenu label={rowMenu?.kind === "friend" ? t("shell_member_menu") : undefined}>
				{#snippet target(props)}
					<div
						{...withoutLongPress(props)}
						class="mx-auto w-full max-w-3xl px-4 py-4"
						oncontextmenu={(e) => {
							if (pickRow(e)) (props.oncontextmenu as ((e: MouseEvent) => void) | undefined)?.(e);
						}}
					>
						{#if activeTab === "friends"}
							{#if $friends.length === 0}
								{@render empty("awake", t("people_friends_empty_title"), t("people_friends_empty_line"), {
									label: t("people_friends_empty_action"),
									run: () => (activeTab = "add"),
								})}
							{:else}
								<label
									class="bg-duvet-sunk shadow-duvet-press text-duvet-ink2 focus-within:outline-duvet-accent mb-4 flex h-10 items-center gap-2.5 rounded-xl px-3 focus-within:outline-2"
								>
									<Search class="size-4 shrink-0" />
									<input
										type="text"
										class="focus-override text-duvet-ink placeholder:text-duvet-ink2 min-w-0 flex-1 bg-transparent text-sm outline-none"
										placeholder={t("people_friends_search")}
										aria-label={t("people_friends_search")}
										bind:value={query}
									/>
								</label>
								{#each friendGroups as group (group.id)}
									{#if group.friends.length > 0}
										<h3 class="text-duvet-ink2 mx-2 mt-2 mb-1 text-[13px] font-bold">
											<Rich
												key="people_friends_group_heading"
												values={{ group: group.title, count: group.friends.length }}
												tags={{ num: tabular }}
											/>
										</h3>
										<ul class="mb-3 flex flex-col gap-px">
											{#each group.friends as { friend, member, activity } (friend.id)}
												<li
													data-friend-row="friend:{friend.id}"
													class="group rounded-row hover:bg-duvet-card/70 relative flex items-center gap-3 overflow-hidden px-2 py-3 transition-colors motion-reduce:transition-none"
												>
													{#if member.banner_url && !bannerErrors.has(member.id)}
														<div
															class="pointer-events-none absolute inset-y-1.5 right-1.5 left-6 overflow-hidden rounded-lg"
														>
															<img
																src="{member.banner_url}{bannerRetryCounts.get(member.id)
																	? `?r=${bannerRetryCounts.get(member.id)}`
																	: ''}"
																alt=""
																class="h-full w-full object-cover object-right {member.status === 'offline'
																	? 'opacity-25'
																	: 'opacity-40'}"
																onerror={() => handleBannerError(member.id)}
																draggable="false"
															/>
														</div>
													{/if}
													<PersonButton
														{member}
														side="bottom"
														open={profileOpenFor === friend.id}
														onOpenChange={(o) => (profileOpenFor = o ? friend.id : null)}
														triggerClass={FRIEND_ROW_TRIGGER}
														size="lg"
														statusEmoji
													>
														{#snippet subtitle()}
															<span class="text-duvet-ink2 flex min-w-0 items-center gap-1 text-xs">
																{#if activity}
																	{#if activity.kind === "playing"}<GameIcon
																			class="size-3 shrink-0"
																			aria-hidden="true"
																		/>{:else}<MusicIcon class="size-3 shrink-0" aria-hidden="true" />{/if}
																	<span class="truncate">{activity.text}</span>
																{:else}
																	<span class="truncate">@{member.raw_username}</span>
																{/if}
															</span>
														{/snippet}
													</PersonButton>
													<button
														type="button"
														class={cardIconButtonClass()}
														aria-label={t("people_friends_message_label", { name: member.username })}
														title={t("people_friends_message")}
														onclick={() => handleOpenDM(friend)}
													>
														<MessageSquare class="size-4" />
													</button>
													<button
														type="button"
														class={cardIconButtonClass(true)}
														aria-label={t("people_friends_remove_label", { name: member.username })}
														title={t("people_friends_remove")}
														onclick={() => confirmUnfriend(friend)}
													>
														<UserX class="size-4" />
													</button>
												</li>
											{/each}
										</ul>
									{/if}
								{:else}
									<p class="text-duvet-ink2 px-2 py-8 text-center text-sm">{t("people_friends_no_match", { query })}</p>
								{/each}
							{/if}
						{:else if activeTab === "pending"}
							{#if $pendingFriendRequests.length === 0}
								{@render empty("shy", t("people_requests_empty_title"), t("people_requests_empty_line"))}
							{:else}
								<ul class="flex flex-col gap-2">
									{#each $pendingFriendRequests as req (req.id)}
										{@const other = friendUser(req, $currentUser?.id)}
										<li
											data-friend-row="received:{req.id}"
											class="rounded-card bg-duvet-card shadow-duvet-raised flex items-center gap-3 p-3"
										>
											<!-- Its card offers to accept the request, as the row's button does. -->
											<MemberProfilePopover
												member={friendMember(
													req,
													$currentUser?.id,
													userStatusToString(getUserOnlineStatus(other.id)),
													getUserMobileOnly(other.id),
												)}
												side="bottom"
												open={profileOpenFor === req.id}
												onOpenChange={(o) => (profileOpenFor = o ? req.id : null)}
												triggerClass={FRIEND_ROW_TRIGGER}
											>
												{#snippet children()}
													{@render person(
														other.id,
														other.avatar,
														other.alias ?? other.username,
														other.username,
														req.user,
													)}
												{/snippet}
											</MemberProfilePopover>
											{#if !Number.isNaN(Date.parse(req.created_at))}
												<span class="text-duvet-ink2 hidden text-xs sm:block"
													>{formatDate(new Date(req.created_at))}</span
												>
											{/if}
											<button
												type="button"
												class="bg-duvet-accent text-duvet-on-accent shadow-duvet-raised flex h-9 items-center gap-1.5 rounded-xl px-3 text-[13px] font-bold transition hover:brightness-110 motion-reduce:transition-none {focusRing}"
												onclick={() => handleAccept(req)}
											>
												<UserCheck class="size-4" />
												{t("people_requests_accept")}
											</button>
											<button
												type="button"
												class="text-duvet-ink2 hover:bg-duvet-bg hover:text-duvet-danger flex size-9 items-center justify-center rounded-xl transition-colors motion-reduce:transition-none {focusRing}"
												aria-label={t("people_requests_decline_label", { name: other.alias ?? other.username })}
												title={t("people_requests_decline")}
												onclick={() => handleReject(req)}
											>
												<XIcon class="size-4" />
											</button>
										</li>
									{/each}
								</ul>
							{/if}
						{:else if activeTab === "sent"}
							{#if $sentFriendRequests.length === 0}
								{@render empty("peek", t("people_sent_empty_title"), t("people_sent_empty_line"), {
									label: t("people_friends_empty_action"),
									run: () => (activeTab = "add"),
								})}
							{:else}
								<ul class="flex flex-col gap-2">
									{#each $sentFriendRequests as req (req.id)}
										{@const other = friendUser(req, $currentUser?.id)}
										<li
											data-friend-row="sent:{req.id}"
											class="rounded-card bg-duvet-card shadow-duvet-raised flex items-center gap-3 p-3"
										>
											{@render person(other.id, other.avatar, other.alias ?? other.username, other.username, req.user)}
											<span class="text-duvet-ink2 flex items-center gap-1.5 text-xs"
												><Clock class="size-3.5" />{t("people_sent_waiting")}</span
											>
											<button
												type="button"
												class="text-duvet-ink2 hover:bg-duvet-bg hover:text-duvet-danger flex h-9 items-center rounded-xl px-3 text-[13px] font-semibold transition-colors motion-reduce:transition-none {focusRing}"
												onclick={() => handleCancelSent(req)}
											>
												{t("dialog_cancel")}
											</button>
										</li>
									{/each}
								</ul>
							{/if}
						{:else if activeTab === "add"}
							<div
								class="rounded-card bg-duvet-card shadow-duvet-raised relative mx-auto mt-10 max-w-lg px-6 pt-14 pb-6"
							>
								<MascotPeek
									class="absolute -top-12 left-1/2 w-24 -translate-x-1/2"
									mood={addUserId ? "awake" : "peek"}
									look={0}
								/>
								<h3 class="text-center text-lg font-bold">{t("people_friends_add_title")}</h3>
								<p class="text-duvet-ink2 mt-1 text-center text-sm">{t("people_friends_add_line")}</p>
								<form
									class="mt-5 flex gap-2"
									onsubmit={(e) => {
										e.preventDefault();
										void handleSendRequest();
									}}
								>
									<input
										class="{fieldClass()} min-w-0 flex-1"
										type="text"
										placeholder={t("people_friends_user_id")}
										aria-label={t("people_friends_user_id")}
										bind:value={addUserId}
									/>
									<button
										type="submit"
										class="bg-duvet-accent text-duvet-on-accent shadow-duvet-raised flex h-10 items-center gap-1.5 rounded-xl px-4 text-sm font-bold whitespace-nowrap transition hover:brightness-110 disabled:opacity-60 motion-reduce:transition-none {focusRing}"
										disabled={loading}
									>
										{#if loading}
											{t("people_friends_sending")}
										{:else}
											<Send class="size-4" />
											{t("people_friends_send_request")}
										{/if}
									</button>
								</form>
								{#if addMissingId || addError}
									<p class="text-duvet-danger mt-3 text-sm" role="alert">
										{addMissingId ? t("people_friends_enter_id") : addError}
									</p>
								{/if}
								{#if addSent}
									<p class="text-duvet-alive-text mt-3 text-sm font-semibold" role="status">
										{t("people_friend_request_sent")}
									</p>
								{/if}
							</div>
							<!-- The user's own Duvet code: their ID as a QR, which a friend scans with Duvet on their phone. -->
							{#if $currentUser}
								{@const me = $currentUser}
								{@const shownName = me.alias || me.username}
								<!-- Side by side where the pane leaves the words room, one over the other in a narrow one. -->
								<section
									class="rounded-card bg-duvet-card shadow-duvet-raised @container mx-auto mt-4 max-w-lg p-6"
									aria-labelledby="friends-code-title"
								>
									<div class="flex flex-col items-center gap-6 @md:flex-row">
										<DuvetCode
											id={me.id}
											name={shownName}
											avatar={getAvatarURL(me.id, me.avatar)}
											label={t("people_code_image")}
										/>
										<div class="flex w-full min-w-0 flex-1 flex-col text-center @md:text-left">
											<h3 id="friends-code-title" class="text-lg font-bold">{t("people_code_title")}</h3>
											<p class="text-duvet-ink2 mt-1 text-sm">{t("people_code_line")}</p>
											<p class="text-duvet-ink mt-4 truncate text-sm font-semibold">{shownName}</p>
											<p class="text-duvet-ink2 truncate text-xs">@{me.username}</p>
											<p class="text-duvet-ink2 mt-2 font-mono text-[11px] leading-snug break-all select-all">
												{me.id}
											</p>
											<button
												type="button"
												class="{buttonClass('secondary', 'sm')} {focusRing} mt-3 self-center @md:self-start"
												onclick={() => void copyMyId(me.id)}
											>
												{#if idCopy === "copied"}
													<Check class="size-3.5" />
													{t("people_invite_copied")}
												{:else}
													<Copy class="size-3.5" />
													{t("people_menu_copy_id")}
												{/if}
											</button>
											<!-- Said to a screen reader as it changes: Copied, which the button shows too, or the failure, shown here. -->
											<p class={idCopy === "failed" ? "text-duvet-danger mt-2 text-xs" : "sr-only"} role="status">
												{#if idCopy === "copied"}
													{t("people_invite_copied")}
												{:else if idCopy === "failed"}
													{t("people_code_copy_failed")}
												{/if}
											</p>
										</div>
									</div>
								</section>
							{/if}
						{/if}
					</div>
				{/snippet}
				{#if rowMenu?.kind === "friend"}
					{@const { friend, member } = rowMenu}
					<MemberMenu person={personOf(member, null)} onProfile={() => (profileOpenFor = friend.id)} />
				{:else if rowMenu?.kind === "received"}
					{@const request = rowMenu.request}
					<MenuItem icon={UserCheck} onSelect={() => void handleAccept(request)}>{t("people_requests_accept")}</MenuItem
					>
					<MenuItem icon={UserX} danger onSelect={() => void handleReject(request)}
						>{t("people_requests_decline")}</MenuItem
					>
					<MenuSeparator />
					<!-- Once the menu has handed the focus back: the card's popover takes it then. -->
					<MenuItem icon={UserIcon} onSelect={() => setTimeout(() => (profileOpenFor = request.id), 0)}
						>{t("people_menu_profile")}</MenuItem
					>
					<MenuItem icon={Copy} onSelect={() => copyId(friendUser(request, $currentUser?.id).id)}
						>{t("people_menu_copy_id")}</MenuItem
					>
				{:else if rowMenu?.kind === "sent"}
					{@const request = rowMenu.request}
					<MenuItem icon={XIcon} onSelect={() => void handleCancelSent(request)}>{t("people_requests_cancel")}</MenuItem
					>
					<MenuItem icon={Copy} onSelect={() => copyId(friendUser(request, $currentUser?.id).id)}
						>{t("people_menu_copy_id")}</MenuItem
					>
				{/if}
			</ContextMenu>
		</div>
	{/if}
</div>

<!-- New chat opens over whatever is on screen: a sheet, in the page's body, as the friends list that holds it is
     hidden while a chat shows (#206). It opens for a group, or, from the Create chooser's Chat, for a direct message:
     one friend, picked as a press on another moves the pick (#771). -->
<Sheet
	bind:open={
		() => showGroupModal,
		(v) => {
			if (!v) closeGroupModal();
		}
	}
	title={startsChat ? t("people_new_chat_title") : t("people_new_group_title")}
	class="max-w-[420px]"
>
	<div class="flex min-h-0 flex-col gap-1.5">
		<p class={FIELD_LABEL}>
			{t("people_new_chat_friends")}
			{#if selectedFriendIds.size > 0}
				<span class="text-duvet-accent-text ml-1">{t("people_new_chat_chosen", { count: selectedFriendIds.size })}</span
				>
			{/if}
		</p>
		<div class="bg-duvet-card shadow-duvet-well max-h-60 overflow-y-auto rounded-[11px] p-1">
			{#if $friends.length === 0}
				<p class="text-duvet-ink2 p-4 text-center text-[13px]">{t("people_new_chat_no_friends")}</p>
			{:else}
				{#each $friends as f (f.id)}
					{@const uid = getFriendUserId(f)}
					{@const selected = selectedFriendIds.has(uid)}
					{@const other = friendUser(f, $currentUser?.id)}
					<button
						type="button"
						aria-pressed={selected}
						class="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors motion-reduce:transition-none {focusRing} {selected
							? 'bg-duvet-accent-tint'
							: 'hover:bg-duvet-hover'}"
						onclick={() => toggleFriend(uid)}
					>
						<UserAvatar src={getAvatarURL(other.id, other.avatar)} name={other.alias ?? other.username} size={32} />
						<span class="min-w-0 flex-1 truncate text-[13.5px] font-medium">{other.alias ?? other.username}</span>
						{#if selected}
							<Check class="text-duvet-accent-text size-4 shrink-0" />
						{/if}
					</button>
				{/each}
			{/if}
		</div>
	</div>
	<!-- A name only for a group: one friend picked opens the DM with them. Its place is kept while it's hidden, so that
	     it showing doesn't move the row the pointer is about to click. Opened for a chat, which takes one friend, the
	     dialog has none (#771). -->
	{#if newChatKind === "group"}
		<div class="flex flex-col gap-1.5 {selectedFriendIds.size > 1 ? '' : 'invisible'}">
			<label for="group-name" class={FIELD_LABEL}>{t("people_new_group_name")}</label>
			<input
				id="group-name"
				class={fieldClass()}
				type="text"
				placeholder={t("people_new_group_name_placeholder")}
				disabled={selectedFriendIds.size <= 1}
				bind:value={groupName}
			/>
		</div>
	{/if}
	{#if groupRefusal || groupError}
		<p class={ERROR_NOTE} role="alert">{groupRefusal ? t(groupRefusal) : groupError}</p>
	{/if}
	{#snippet foot()}
		<span></span>
		<button type="button" class={buttonClass("quiet")} onclick={closeGroupModal}>{t("dialog_cancel")}</button>
		<button type="button" class={buttonClass("primary")} onclick={handleCreateGroup}>
			{startsChat ? t("people_new_chat_start") : t("people_new_group_create")}
		</button>
	{/snippet}
</Sheet>
