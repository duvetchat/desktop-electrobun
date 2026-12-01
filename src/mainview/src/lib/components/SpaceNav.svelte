<script lang="ts">
	import {
		CheckCheck as CheckCheckIcon,
		ChevronsDownUp as CollapseAllIcon,
		Ellipsis as EllipsisIcon,
		History as HistoryIcon,
		Layers as LayersIcon,
		LayoutGrid as LayoutGridIcon,
		LogOut as LogOutIcon,
		MessageCircle as MessageCircleIcon,
		PanelLeft as PanelLeftIcon,
		Pin as PinIcon,
		PinOff as PinOffIcon,
		Plus as PlusIcon,
		Search as SearchIcon,
		Settings as GearSixIcon,
		SquarePen as SquarePenIcon,
		Users as UsersIcon,
		X as XIcon,
	} from "@lucide/svelte";
	import { tick, untrack } from "svelte";
	import { ackRoom } from "$lib/api/messages";
	import { leaveSpace } from "$lib/api/spaces";
	import { confirmAction } from "$lib/stores/confirm.svelte";
	import { t, type MessageKey } from "$lib/i18n";
	import { formatNumber } from "$lib/i18n/format";
	import { hasSpacePermission, Permission } from "$lib/permissions";
	import {
		conversations,
		currentUser,
		gatewaySpaces,
		lastReadRooms,
		mentionCounts,
		pendingFriendRequests,
		typingNow,
		unreadChannels,
	} from "$lib/stores.svelte";
	import { shownMentionCounts, shownUnreadConversations, shownUnreadRooms } from "$lib/notification-marks";
	import { typingSentence } from "$lib/typing";
	import { motionMs } from "$lib/motion";
	import { newestKnownIn } from "$lib/jumps";
	import { groupSpaces, spaceListRows, spaceNews, spaceReadAll, type OpenChats, type SpaceNews } from "$lib/nav";
	import { navPrefs, togglePinned } from "$lib/nav-prefs.svelte";
	import { isSpaceOpen, noNews, sumSpaces } from "$lib/space-tree";
	import {
		collapseAllSpaces,
		ensureDefaultSpace,
		expandQuiet,
		expandSpace,
		loadSpaceTree,
		pruneSpaceTree,
		revealActiveChannel,
		spaceTree,
		treeFocus,
	} from "$lib/stores/space-tree.svelte";
	import { notificationLevels, spaceLevel } from "$lib/notification-levels";
	import { isConversationTab, tabDragData, tabNews, tabTitle } from "$lib/pane";
	import { currentShell } from "$lib/platform";
	import {
		chipCount,
		friendRequestsLabel,
		mentionsLabel,
		quietSpacesLabel,
		type OpenHow,
		type SidebarFilter,
	} from "$lib/shell-layout";
	import { sidebar } from "$lib/stores/sidebar.svelte";
	import type { Guild } from "$lib/types";
	import type { MessageLink } from "$lib/urls";
	import logoOnLight from "$lib/assets/logo/app-icon-rounded.svg";
	import logoOnDark from "$lib/assets/logo/app-icon-colored.svg";
	import AddSpaceModal from "$lib/components/AddSpaceModal.svelte";
	import CallHistory from "$lib/components/CallHistory.svelte";
	import ChannelsSidebar from "$lib/components/ChannelsSidebar.svelte";
	import DMSidebar from "$lib/components/DMSidebar.svelte";
	import DragRegion from "$lib/components/DragRegion.svelte";
	import MediaControls from "$lib/components/MediaControls.svelte";
	import { liveMedia } from "$lib/media-source";
	import { mediaPopOut } from "$lib/media-popout.svelte";
	import NotificationSubmenu from "$lib/components/NotificationSubmenu.svelte";
	import NowSection from "$lib/components/NowSection.svelte";
	import ProfileRow from "$lib/components/ProfileRow.svelte";
	import TabIcon from "$lib/components/TabIcon.svelte";
	import VoiceNoteBar from "$lib/components/VoiceNoteBar.svelte";
	import WindowControls from "$lib/components/WindowControls.svelte";
	import ContextMenu from "$lib/components/ui/ContextMenu.svelte";
	import Disclosure from "$lib/components/ui/Disclosure.svelte";
	import IconButton from "$lib/components/ui/IconButton.svelte";
	import Kbd from "$lib/components/ui/Kbd.svelte";
	import Menu from "$lib/components/ui/Menu.svelte";
	import MenuItem from "$lib/components/ui/MenuItem.svelte";
	import MenuSeparator from "$lib/components/ui/MenuSeparator.svelte";
	import Popover from "$lib/components/ui/Popover.svelte";
	import SidebarFilterSwitch from "$lib/components/SidebarFilterSwitch.svelte";
	import SpaceIcon from "$lib/components/ui/SpaceIcon.svelte";
	import Tooltip from "$lib/components/ui/Tooltip.svelte";
	import {
		countBadgeClass,
		FOCUS_RING_INSET,
		iconButtonClass,
		MENU_PANEL,
		menuItemClass,
	} from "$lib/components/ui/recipes";

	// The sidebar (#357, S-03 to S-07, S-09): one column. Its header is half of the window's title line; under it the
	// field that opens the quick switcher; then Chats and Spaces as two sections of one list, or one of them alone
	// (the switch at its foot); then what is going on now; and at the bottom the playback bar, the media controls, the
	// profile row and the All · Chats · Spaces switch. A Space is a tree under its row: its categories and rooms, each
	// voice room with who's in it. Busy Spaces are open and quiet ones folded.
	let {
		guilds,
		selectedSpaceId = null,
		activeChannelId = null,
		isFriendsActive = false,
		activeConversationId = null,
		openChats = null,
		shortcutLabel = undefined,
		showUser = true,
		onHideSidebar = null,
		sidebarKeys = undefined,
		onOpenMessage = undefined,
		onSpaceSelect,
		onRoomSelect,
		onFriendsSelect,
		onConversationSelect,
		onNewGroup,
		onOpenSwitcher,
		onFriend,
		forceExpand = false,
	}: {
		guilds: Guild[];
		/** The space the focused pane is in. */
		selectedSpaceId?: string | null;
		/** The focused pane's active room, which its row marks. */
		activeChannelId?: string | null;
		isFriendsActive?: boolean;
		activeConversationId?: string | null;
		openChats?: OpenChats | null;
		shortcutLabel?: string;
		/** Off while the sidebar is hidden: the folded edge has the user's own profile row then, and a second one here,
		 * mounted but not drawn, would answer Settings' shortcut and the menu bar's Settings… too, the edge's taking the
		 * menu's from it for good (lib/window-commands.ts keeps one per channel). */
		showUser?: boolean;
		/** Hides the sidebar (its header's button), to the folded edge. */
		onHideSidebar?: (() => void) | null;
		sidebarKeys?: string;
		/** Opens a call's notice in its conversation, from the call history. */
		onOpenMessage?: (link: MessageLink) => void;
		/** A Space, a room or a chat picked, and how its press opens it (lib/shell-layout.ts: openHow). */
		onSpaceSelect: (spaceId: string, how: OpenHow) => void;
		onRoomSelect: (spaceId: string, roomId: string, how: OpenHow) => void;
		onFriendsSelect: () => void;
		onConversationSelect: (conversationId: string, how: OpenHow) => void;
		onNewGroup: () => void;
		onOpenSwitcher: () => void;
		/** Opens the direct message with a friend, as the quick switcher's friends do. */
		onFriend: (userId: string) => void;
		/** An outside filter's override: every Space, category and quiet group shows its children, whatever was folded. */
		forceExpand?: boolean;
	} = $props();

	const shell = currentShell();
	const mac = shell.os === "mac";
	let callsOpen = $state(false);
	// The quick switcher's shortcut, as the page writes it for this system; Ctrl K where it says none.
	const switcherKeys = $derived(shortcutLabel ?? t("keys_ctrl_with", { key: "K" }));

	const newsBySpace = $derived(
		Object.fromEntries(
			guilds.map((g) => [g.id, spaceNews(g.channels, $shownUnreadRooms, $shownMentionCounts)]),
		) as Record<string, SpaceNews>,
	);

	// The selected space stays in the group it was in when it was selected: moving its row behind the quiet Spaces'
	// row would take its rooms' tree away, and close what was open in it (a room's settings, the create room dialog).
	let frozenNews = $state<{ spaceId: string; news: boolean } | null>(null);
	$effect(() => {
		const id = selectedSpaceId;
		untrack(() => {
			const news = id ? newsBySpace[id] : undefined;
			frozenNews = id && news ? { spaceId: id, news: news.unread } : null;
		});
	});

	// Pinned Spaces first, in the order pinned; then those with news; then the quiet ones.
	const groups = $derived(
		groupSpaces(
			guilds.map((g) => g.id),
			navPrefs.pinned,
			(id) => (frozenNews?.spaceId === id ? frozenNews.news : (newsBySpace[id]?.unread ?? false)),
		),
	);
	const guildById = $derived(new Map(guilds.map((g) => [g.id, g])));

	const expandedSpaceId = $derived(isFriendsActive ? null : selectedSpaceId);
	// The quiet Spaces wait behind their own row, the one the focused pane is in excepted, which shows under it
	// (spaceListRows). One list, keyed by Space, the quiet row among them: a Space that gets news, or is pinned, moves in
	// it without its tree being taken away.
	const rows = $derived(spaceListRows(groups, spaceTree.quietOpen, expandedSpaceId));
	// The quiet Spaces render inside their row, so the tree's group is theirs; a folded row still shows the focused
	// pane's quiet Space under it, as spaceListRows keeps it.
	const listRows = $derived(rows.filter((row) => row.kind !== "space" || !groups.quiet.includes(row.id)));
	const quietShown = $derived(
		spaceTree.quietOpen || forceExpand ? groups.quiet : groups.quiet.filter((id) => id === expandedSpaceId),
	);

	// What the tree shows: the user's explicit state once loaded, and the focused Space before that (and in a render
	// without effects, as the server tests make).
	function unfolded(guild: Guild): boolean {
		if (forceExpand) return true;
		return spaceTree.loaded ? isSpaceOpen(spaceTree, guild.id) : guild.id === expandedSpaceId;
	}

	// The focused pane's Space, its category and every category the tree knows: what "collapse all" and revealing a
	// channel need without scanning the gateway again in the template.
	const activeGuild = $derived(expandedSpaceId ? (guildById.get(expandedSpaceId) ?? null) : null);
	const activeCategoryId = $derived(
		activeChannelId && activeGuild
			? (activeGuild.channels.find((channel) => channel.id === activeChannelId)?.categoryId ?? null)
			: null,
	);
	const allCategoryIds = $derived(
		guilds.flatMap((guild) => guild.channels.filter((c) => c.type === "category").map((c) => c.id)),
	);
	// A Space the user silenced contributes nothing to the column's totals.
	const mutedSpaceIds = $derived(
		new Set(
			guilds
				.filter((guild) => {
					const space = $gatewaySpaces.find((s) => s.id === guild.id);
					return spaceLevel($notificationLevels, guild.id, space?.default_notifications) === 2;
				})
				.map((guild) => guild.id),
		),
	);

	// The tree loads once the signed-in user is known, keeps the active Space open until the first explicit change, and
	// drops saved IDs the gateway no longer sends.
	$effect(() => {
		const user = $currentUser;
		const active = expandedSpaceId;
		loadSpaceTree(user?.id ?? null, active);
	});
	$effect(() => {
		const active = expandedSpaceId;
		untrack(() => ensureDefaultSpace(active));
	});
	$effect(() => {
		if (guilds.length === 0) return;
		pruneSpaceTree(
			guilds.map((guild) => guild.id),
			allCategoryIds,
		);
	});

	const friendRequests = $derived($pendingFriendRequests.length);
	const unreadChats = $derived($shownUnreadConversations.size > 0 || friendRequests > 0);
	const unreadRooms = $derived(
		sumSpaces(
			guilds.map((guild) => ({
				news: newsBySpace[guild.id] ?? noNews,
				silenced: mutedSpaceIds.has(guild.id),
			})),
		).unread,
	);

	// ── The tree's focus and keys ──────────────────────────────────────────────
	let treeEl = $state<HTMLElement | null>(null);
	let scrollerEl = $state<HTMLElement | null>(null);
	let announcement = $state("");

	function visibleTreeRows(): HTMLElement[] {
		if (!treeEl) return [];
		// A row under a fold that is closing is still drawn while it slides away, and inert: no row to stop at.
		return [...treeEl.querySelectorAll<HTMLElement>('[role="treeitem"]')].filter(
			(row) => row.offsetParent !== null && !row.hasAttribute("disabled") && !row.closest("[inert]"),
		);
	}

	function scrollToChannel(channelId: string) {
		const row = scrollerEl?.querySelector<HTMLElement>(`[data-tree-channel="${channelId}"]`);
		row?.scrollIntoView({ block: "nearest" });
	}

	// A fold opens with a height transition, so the row is measured twice: now, and once the column has settled.
	function scrollToChannelAfterFolds(channelId: string) {
		void tick().then(() => {
			scrollToChannel(channelId);
			window.setTimeout(() => scrollToChannel(channelId), motionMs(180));
		});
	}

	// One tab stop at a time: the row the keys last reached, or the first visible one when that row is gone.
	$effect(() => {
		// Track what changes which rows exist, then let the DOM catch up before choosing a tab stop.
		void spaceTree.openSpaces;
		void spaceTree.foldedCategories;
		void spaceTree.quietOpen;
		void groups;
		const tree = treeEl;
		if (!tree) return;
		void tick().then(() => {
			const visible = visibleTreeRows();
			if (visible.some((row) => row.dataset.treeId === treeFocus.id)) return;
			treeFocus.id = visible[0]?.dataset.treeId ?? null;
		});
	});

	// The WAI-ARIA tree's keys: arrows move by visible row, Right opens or enters, Left folds or goes to the parent,
	// Home and End go to the ends, and Enter opens the channel (or folds a row that holds others).
	function onTreeKeyDown(event: KeyboardEvent) {
		const current = event.target instanceof Element ? event.target.closest<HTMLElement>('[role="treeitem"]') : null;
		if (!current) return;
		const visible = visibleTreeRows();
		const at = visible.indexOf(current);
		if (at === -1) return;
		if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") {
			event.preventDefault();
			const next =
				event.key === "ArrowDown"
					? Math.min(at + 1, visible.length - 1)
					: event.key === "ArrowUp"
						? Math.max(at - 1, 0)
						: event.key === "Home"
							? 0
							: visible.length - 1;
			visible[next]?.focus();
			return;
		}
		if (event.key === "ArrowRight") {
			event.preventDefault();
			if (current.getAttribute("aria-expanded") === "true") {
				const panel = document.getElementById(current.getAttribute("aria-controls") ?? "");
				panel?.querySelector<HTMLElement>('[role="treeitem"]')?.focus();
			} else if (current.getAttribute("aria-expanded") === "false") {
				current.click();
			}
			return;
		}
		if (event.key === "ArrowLeft") {
			event.preventDefault();
			if (current.getAttribute("aria-expanded") === "true") {
				current.click();
				return;
			}
			const group = current.closest('[role="group"]');
			let owner: Element | null = group?.previousElementSibling ?? null;
			while (owner && !owner.matches('[role="treeitem"]')) owner = owner.previousElementSibling;
			if (owner instanceof HTMLElement) owner.focus();
			return;
		}
		if (event.key === "Enter" || event.key === " ") {
			event.preventDefault();
			current.click();
		}
	}

	// Every Space and category folds but the active channel's, which stays visible.
	function collapseEverything() {
		collapseAllSpaces(expandedSpaceId, activeCategoryId, allCategoryIds);
		announcement = t("shell_collapsed_all");
		if (activeChannelId) scrollToChannelAfterFolds(activeChannelId);
	}

	// A new active channel (a click, a shortcut, a notification or a link) reveals its Space and category, and scrolls
	// it into view. The first paint keeps the user's saved tree exactly as it was.
	let lastActiveKey: string | null = null;
	$effect(() => {
		const channelId = activeChannelId;
		const spaceId = expandedSpaceId;
		const key = `${spaceId ?? ""}:${channelId ?? ""}`;
		untrack(() => {
			if (key === lastActiveKey) return;
			const first = lastActiveKey === null;
			lastActiveKey = key;
			if (first || !channelId || !spaceId || !spaceTree.loaded) return;
			const guild = guildById.get(spaceId);
			const categoryId = guild?.channels.find((channel) => channel.id === channelId)?.categoryId ?? null;
			revealActiveChannel(spaceId, categoryId);
			scrollToChannelAfterFolds(channelId);
		});
	});

	// The spaces the user owns, which the API won't let them leave: they can only delete one.
	const ownedSpaceIds = $derived(
		new Set($gatewaySpaces.filter((s) => s.owner_id === $currentUser?.id).map((s) => s.id)),
	);

	// The row itself is the fold's button (Disclosure). A double click, or a middle click, still takes the user to the
	// Space, so navigation isn't lost to the fold.
	function openSpaceHere(id: string) {
		onSpaceSelect(id, "here");
	}

	// ── The space's actions: its row's menu, from its … button or a right click ──────
	let trees = $state<Record<string, ReturnType<typeof ChannelsSidebar> | null>>({});
	let showAddSpace = $state(false);
	// How tall the rows are, all of them: the Now section below takes the rest of the column.
	let rowsHeight = $state(0);

	// The settings and the create room dialog belong to the space's tree: it opens for them, wherever the Space is.
	async function withTreeOf(spaceId: string, action: (tree: ReturnType<typeof ChannelsSidebar>) => void) {
		if (groups.quiet.includes(spaceId)) expandQuiet(true);
		expandSpace(spaceId, true);
		await tick();
		const tree = trees[spaceId];
		if (tree) action(tree);
	}

	function handleLeave(guild: Guild) {
		void confirmAction(
			t("shell_space_leave_question", { name: guild.name }),
			t("shell_space_leave"),
			() => leaveSpace(guild.id),
			t("shell_space_leave_busy"),
		);
	}

	// Every room of the space with news read, up to the newest message known there (spaceReadAll).
	function markAllRead(guild: Guild) {
		const read = spaceReadAll(
			guild.channels,
			{ unread: $unreadChannels, mentions: $mentionCounts, lastRead: $lastReadRooms },
			newestKnownIn,
		);
		unreadChannels.set(read.unread);
		mentionCounts.set(read.mentions);
		lastReadRooms.set(read.lastRead);
		for (const { roomId, messageId } of read.acks) {
			ackRoom(roomId, messageId).catch((err) => console.error("[ack] network error:", err));
		}
	}

	// A space's menus list these, then its Notifications submenu, then Leave Space for whoever doesn't own it.
	type SpaceAction = {
		label: string;
		icon: typeof PinIcon;
		onSelect: () => void;
	};

	function spaceActions(guild: Guild): SpaceAction[] {
		const space = $gatewaySpaces.find((s) => s.id === guild.id);
		const pinned = navPrefs.pinned.includes(guild.id);
		const actions: SpaceAction[] = [
			{
				label: pinned ? t("shell_unpin") : t("shell_pin_to_top"),
				icon: pinned ? PinOffIcon : PinIcon,
				onSelect: () => togglePinned(guild.id),
			},
			{
				label: t("shell_space_settings"),
				icon: GearSixIcon,
				onSelect: () => void withTreeOf(guild.id, (tree) => tree.openServerSettings()),
			},
		];
		// The API creates a room for ManageChannels in the space
		if (space && hasSpacePermission(space, Permission.ManageChannels)) {
			actions.push({
				label: t("shell_room_create"),
				icon: PlusIcon,
				onSelect: () => void withTreeOf(guild.id, (tree) => tree.openCreateChannel()),
			});
		}
		actions.push({ label: t("shell_mark_all_read"), icon: CheckCheckIcon, onSelect: () => markAllRead(guild) });
		return actions;
	}

	function conversationKind(conversationId: string) {
		return $conversations.find((c) => c.id === conversationId)?.type === 2
			? t("shell_chat_kind_group")
			: t("shell_chat_kind_dm");
	}

	function spaceNameOf(spaceId: string) {
		return guildById.get(spaceId)?.name ?? "";
	}

	// ── Open chats: drag to reorder ─────────────────────────────────────────────
	let draggedTabId = $state<string | null>(null);

	function dropTabOn(targetId: string) {
		if (!openChats || !draggedTabId || draggedTabId === targetId) return;
		const tabs = [...openChats.tabs];
		const from = tabs.findIndex((each) => each.channelId === draggedTabId);
		const to = tabs.findIndex((each) => each.channelId === targetId);
		if (from === -1 || to === -1) return;
		const [moved] = tabs.splice(from, 1);
		tabs.splice(to, 0, moved!);
		openChats.onReorder(tabs);
	}

	const FILTERS: { value: SidebarFilter; label: MessageKey; title: MessageKey; icon: typeof LayersIcon }[] = [
		{ value: "all", label: "shell_filter_all", title: "shell_filter_all_title", icon: LayersIcon },
		{ value: "chats", label: "shell_chats", title: "shell_filter_chats_title", icon: MessageCircleIcon },
		{ value: "spaces", label: "shell_spaces", title: "shell_filter_spaces_title", icon: LayoutGridIcon },
	];
	// The switch's choices in the language of the moment. A dot marks the side that isn't listed while something there
	// is unread.
	const filterOptions = $derived(
		FILTERS.map((filter) => ({
			...filter,
			label: t(filter.label),
			title: t(filter.title),
			dot:
				filter.value === "chats" && sidebar.filter === "spaces" && unreadChats
					? t("shell_unread_chats")
					: filter.value === "spaces" && sidebar.filter === "chats" && unreadRooms
						? t("shell_unread_rooms")
						: null,
		})),
	);

	const rowFocus = FOCUS_RING_INSET;
	const chip = countBadgeClass("md", false);
</script>

{#snippet mentionChip(count: number)}
	<span class="{chip} bg-duvet-accent text-duvet-on-accent" role="img" aria-label={mentionsLabel(count)}
		>{chipCount(count)}</span
	>
{/snippet}

{#snippet sectionHead(title: string)}
	<h3 class="text-duvet-ink2 flex h-[30px] items-end px-2.5 pb-0.5 text-[11.5px] font-semibold select-none">{title}</h3>
{/snippet}

<!-- Call history: the user's calls, in a panel beside the column. A row under Friends, where the title line had its
     icon; under the Spaces filter, which leaves the Chats out, over the Spaces, so it opens under every filter. -->
{#snippet callHistoryRow()}
	<Popover bind:open={callsOpen} side="right" align="start" label={t("shell_call_history")} class="w-[360px]">
		{#snippet trigger(props)}
			<button
				{...props}
				type="button"
				class="flex h-11 w-full shrink-0 items-center gap-2.5 rounded-[10px] pr-2.5 pl-2 text-left text-[13.5px] font-medium transition-colors duration-[120ms] motion-reduce:transition-none {rowFocus}
				{callsOpen ? 'bg-duvet-sb-hover' : 'hover:bg-duvet-sb-hover'}"
				data-jump
				data-call-history
			>
				<span
					class="bg-duvet-secondary-fill text-duvet-accent-text rounded-tile grid size-8 shrink-0 place-items-center"
				>
					<HistoryIcon class="size-4" />
				</span>
				<span class="min-w-0 flex-1 truncate">{t("shell_call_history")}</span>
			</button>
		{/snippet}
		<div class="flex max-h-[min(70vh,560px)] flex-col">
			<h2 class="text-duvet-ink shrink-0 px-4 pt-3.5 pb-2 font-serif text-[17px] leading-[1.2] font-medium">
				{t("shell_call_history")}
			</h2>
			<!-- MOUNT POINT (Calls & media): the call history's list, as that workstream draws it. -->
			<div class="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
				<CallHistory
					onOpen={(link) => {
						callsOpen = false;
						if (onOpenMessage) onOpenMessage(link);
					}}
				/>
			</div>
		</div>
	</Popover>
{/snippet}

<!-- A Space's menu, the same from its … button and from a right click on its row. -->
{#snippet spaceMenuItems(guild: Guild)}
	<!-- By place: a translation may give two of them the same words. -->
	{#each spaceActions(guild) as action, index (index)}
		<MenuItem icon={action.icon} onSelect={action.onSelect}>{action.label}</MenuItem>
	{/each}
{/snippet}

{#snippet leaveItem(guild: Guild)}
	{#if !ownedSpaceIds.has(guild.id)}
		<MenuSeparator />
		<MenuItem icon={LogOutIcon} danger onSelect={() => handleLeave(guild)}>{t("shell_space_leave_item")}</MenuItem>
	{/if}
{/snippet}

{#snippet spaceRow(guild: Guild)}
	{@const news = newsBySpace[guild.id]}
	{@const open = unfolded(guild)}
	{@const isSelected = guild.id === expandedSpaceId}
	{@const pinned = navPrefs.pinned.includes(guild.id)}
	{@const rowId = `space:${guild.id}`}
	<!-- What the space's Default notifies: its owner's choice, only mentions until they make one. -->
	{@const spaceDefault = $gatewaySpaces.find((s) => s.id === guild.id)?.default_notifications ?? 1}
	<li role="none">
		<ContextMenu>
			{#snippet target(props)}
				<div {...props} class="relative">
					<Disclosure
						id={`space-${guild.id}`}
						level={1}
						{rowId}
						{open}
						forceOpen={forceExpand}
						onOpenChange={(next) => expandSpace(guild.id, next)}
						tabindex={treeFocus.id === rowId ? 0 : -1}
						onfocus={() => (treeFocus.id = rowId)}
						class="hover:bg-duvet-sb-hover flex h-9 w-full items-center gap-[7px] rounded-[10px] pr-[38px] pl-1.5 text-left transition-colors duration-[120ms] motion-reduce:transition-none {rowFocus}"
						data-jump
						aria-current={isSelected ? "true" : undefined}
						title={open ? t("shell_space_fold", { name: guild.name }) : t("shell_space_unfold", { name: guild.name })}
						ondblclick={() => openSpaceHere(guild.id)}
						onauxclick={(e) => e.button === 1 && onSpaceSelect(guild.id, "tab")}
					>
						{#snippet header()}
							<!-- The row reads as the space's name, not its monogram as well. -->
							<span class="contents" aria-hidden="true"
								><SpaceIcon src={guild.icon_url || null} name={guild.name} size={22} /></span
							>
							<span
								class="text-duvet-ink min-w-0 flex-1 truncate text-[13.5px] leading-[1.2] {news?.unread
									? 'font-semibold'
									: 'font-medium'}">{guild.name}</span
							>
							{#if pinned}
								<PinIcon class="text-duvet-ink2 size-[11px] shrink-0" role="img" aria-label={t("shell_pinned")} />
							{/if}
							{#if news?.inVoice}
								<span
									class="text-duvet-ink2 flex shrink-0 items-center gap-1 text-[11.5px]"
									role="img"
									aria-label={t("shell_in_voice", { count: news.inVoice })}
								>
									<span class="bg-duvet-alive size-[7px] rounded-full"></span>{formatNumber(news.inVoice)}
								</span>
							{/if}
							<!-- Folded, the Space says what its rooms have: open, the rooms say it themselves. -->
							{#if news?.mentions && !open}
								{@render mentionChip(news.mentions)}
							{:else if news?.unread && !open}
								<span class="bg-duvet-ink size-[7px] shrink-0 rounded-full" role="img" aria-label={t("shell_unread")}
								></span>
							{/if}
						{/snippet}
						{#snippet actions()}
							<!-- Always shown, as the arrow is: at the row's end, 4 px in, under the Spaces' head's Join or
							     create. The arrow stands under its Collapse all: its middle 44 px from the end (pr-[38px]
							     and its 12 px). -->
							<Menu align="start" label={t("shell_space_menu")}>
								{#snippet trigger(menuProps)}
									<button
										{...menuProps}
										type="button"
										class="{iconButtonClass('sm')} mr-1"
										aria-label={t("shell_space_options", { name: guild.name })}
										title={t("shell_space_menu")}
									>
										<EllipsisIcon size={15} />
									</button>
								{/snippet}
								{@render spaceMenuItems(guild)}
								<NotificationSubmenu
									targetId={guild.id}
									target={0}
									inherited={spaceDefault}
									itemClass={menuItemClass()}
									contentClass={MENU_PANEL}
								/>
								{@render leaveItem(guild)}
							</Menu>
						{/snippet}
						{#snippet children()}
							<ChannelsSidebar
								bind:this={trees[guild.id]}
								{guild}
								channels={guild.channels}
								activeChannelId={isSelected ? activeChannelId : null}
								{mac}
								{forceExpand}
								onSelect={(roomId, how) => onRoomSelect(guild.id, roomId, how)}
							/>
						{/snippet}
					</Disclosure>
				</div>
			{/snippet}
			{@render spaceMenuItems(guild)}
			<NotificationSubmenu
				targetId={guild.id}
				target={0}
				inherited={spaceDefault}
				itemClass={menuItemClass()}
				contentClass={MENU_PANEL}
			/>
			{@render leaveItem(guild)}
		</ContextMenu>
	</li>
{/snippet}

<nav class="bg-duvet-sb-bg text-duvet-ink flex h-full w-full min-w-0 flex-col" aria-label={t("shell_sidebar")}>
	<p class="sr-only" role="status" aria-live="polite">{announcement}</p>
	<!-- The sidebar's half of the window's title line (S-03): the corner macOS's traffic lights keep, or the logo
	     elsewhere; room that drags the window; then the All · Chats · Spaces switch and Hide sidebar. -->
	<div class="flex h-[52px] shrink-0 items-center gap-px pr-2">
		{#if shell.chrome === "mac"}
			<WindowControls side="start" />
		{:else}
			<span class="ml-[18px] shrink-0" aria-hidden="true">
				<img src={logoOnLight} alt="" class="hidden size-[22px] rounded-md in-[.duvet-light]:block" draggable="false" />
				<img src={logoOnDark} alt="" class="size-[22px] rounded-md in-[.duvet-light]:hidden" draggable="false" />
			</span>
		{/if}
		<DragRegion class="h-full flex-1" />
		<div class="titlebar-actions flex min-w-0 shrink items-center gap-1">
			<!-- What the sidebar lists: Chats and Spaces, or one of them alone. -->
			<SidebarFilterSwitch options={filterOptions} bind:value={sidebar.filter} label={t("shell_sidebar_filter")} />
			{#if onHideSidebar}
				<Tooltip text={t("shell_hide_sidebar")} keys={sidebarKeys}>
					{#snippet trigger(props)}
						<IconButton {...props} label={t("shell_hide_sidebar")} onclick={onHideSidebar}>
							<PanelLeftIcon size={16} />
						</IconButton>
					{/snippet}
				</Tooltip>
			{/if}
		</div>
	</div>

	<!-- New chat, a button of its own above the search field: a direct message or a group (the new group dialog). Then
	     the search field (S-04), which opens the quick switcher. -->
	<div class="flex shrink-0 flex-col gap-2 px-2.5 pb-2">
		<button
			type="button"
			class="bg-duvet-card text-duvet-ink shadow-duvet-raised ring-duvet-line hover:bg-duvet-hover flex h-8 w-full items-center gap-2 rounded-[10px] pr-1.5 pl-2.5 text-left text-[13px] font-medium ring-[0.5px] transition-colors duration-[120ms] motion-reduce:transition-none {rowFocus}"
			onclick={onNewGroup}
			aria-haspopup="dialog"
			data-new-chat
		>
			<SquarePenIcon class="size-[15px] shrink-0" />
			<span class="min-w-0 flex-1 truncate">{t("shell_new_chat")}</span>
		</button>
		<button
			type="button"
			class="bg-duvet-sb-field text-duvet-ink2 ring-duvet-sb-edge hover:text-duvet-ink flex h-8 w-full items-center gap-2 rounded-[10px] pr-1.5 pl-2.5 text-left text-[13px] ring-[0.5px] transition-colors duration-[120ms] motion-reduce:transition-none {rowFocus}"
			onclick={onOpenSwitcher}
			aria-haspopup="dialog"
			aria-keyshortcuts={switcherKeys.startsWith("⌘") ? "Meta+K" : "Control+K"}
		>
			<SearchIcon class="size-[15px] shrink-0" />
			<span class="min-w-0 flex-1 truncate">{t("shell_search_or_jump")}</span>
			<Kbd>{switcherKeys}</Kbd>
		</button>
	</div>

	<!-- The Now section sits at the column's foot, right above the bottom block, and what's left of the column stays
	     between it and the rows, whose scroller grows into it. When both don't fit, the Now section takes the room the
	     rows don't need, and half of it at least; what doesn't fit scrolls in each. -->
	<div class="flex min-h-0 flex-1 flex-col" style="--rows-height: {rowsHeight}px">
		<div class="min-h-0 flex-1 overflow-y-auto" bind:this={scrollerEl}>
			<div class="flex flex-col gap-2 px-2 pb-3" bind:offsetHeight={rowsHeight}>
				<!-- With the open chats set to a vertical list: the focused pane's, in place of the title bar's tabs. -->
				{#if openChats}
					<section class="flex flex-col" aria-label={t("shell_open_chats")}>
						{@render sectionHead(t("shell_open_section"))}
						{#if openChats.tabs.length === 0}
							<p class="text-duvet-ink2 px-2.5 py-1 text-[13px]">{t("shell_open_chats_empty")}</p>
						{/if}
						<ul class="flex flex-col gap-px">
							{#each openChats.tabs as tab (tab.channelId)}
								{@const isActive = tab.channelId === openChats.activeChannelId && !isFriendsActive}
								{@const news = tabNews(tab, $shownUnreadRooms, $shownUnreadConversations, $shownMentionCounts)}
								{@const mentions = news.mentions}
								{@const unread = !isActive && news.unread}
								{@const title = tabTitle(tab, $conversations, $currentUser?.id)}
								<li
									class="group/open relative rounded-xl transition-colors duration-[120ms] motion-reduce:transition-none {isActive
										? 'bg-duvet-accent-tint'
										: 'hover:bg-duvet-sb-hover'} {draggedTabId === tab.channelId ? 'opacity-40' : ''}"
									draggable="true"
									ondragstart={(e) => {
										draggedTabId = tab.channelId;
										e.dataTransfer!.effectAllowed = "move";
										// The data a room's drag carries, so a pane takes it as a room or conversation to open.
										e.dataTransfer!.setData("text/plain", tabDragData(tab));
									}}
									ondragover={(e) => {
										if (!draggedTabId) return;
										e.preventDefault();
									}}
									ondrop={(e) => {
										if (!draggedTabId) return;
										e.preventDefault();
										dropTabOn(tab.channelId);
										draggedTabId = null;
									}}
									ondragend={() => (draggedTabId = null)}
								>
									<button
										type="button"
										class="flex h-11 w-full items-center gap-2.5 rounded-xl pr-8 pl-2 text-left {rowFocus}"
										aria-current={isActive ? "true" : undefined}
										data-jump
										onclick={() => openChats.onActivate(tab.channelId)}
									>
										<span class="grid size-7 shrink-0 place-items-center">
											<TabIcon {tab} size={isConversationTab(tab) ? 22 : 15} />
										</span>
										<span class="flex min-w-0 flex-1 flex-col leading-tight">
											<span
												class="truncate text-[13.5px] {isActive || unread
													? 'text-duvet-ink font-semibold'
													: 'text-duvet-ink2 font-medium'}">{title}</span
											>
											<span class="text-duvet-ink2 truncate text-[11.5px]"
												>{typingSentence($typingNow[tab.channelId]) ??
													(isConversationTab(tab) ? conversationKind(tab.channelId) : spaceNameOf(tab.spaceId))}</span
											>
										</span>
										{#if mentions && !isActive}
											<span class="group-focus-within/open:hidden group-hover/open:hidden">
												{@render mentionChip(mentions)}
											</span>
										{/if}
									</button>
									<span
										class="absolute top-1/2 right-1.5 flex -translate-y-1/2 opacity-0 group-focus-within/open:opacity-100 group-hover/open:opacity-100"
									>
										<button
											type="button"
											class={iconButtonClass("sm")}
											aria-label={t("shell_close_chat", { title })}
											onclick={() => openChats.onClose(tab.channelId)}
										>
											<XIcon class="size-3.5" />
										</button>
									</span>
								</li>
							{/each}
						</ul>
					</section>
				{/if}

				<!-- Chats (S-05): Friends first, then Call history, then the chats: the pinned ones, then the others, the latest
				     first. -->
				{#if sidebar.filter !== "spaces"}
					<section class="flex flex-col" aria-label={t("shell_chats")}>
						{#if sidebar.filter === "all"}{@render sectionHead(t("shell_chats"))}{/if}
						<button
							type="button"
							class="flex h-11 w-full shrink-0 items-center gap-2.5 rounded-[10px] pr-2.5 pl-2 text-left text-[13.5px] transition-colors duration-[120ms] motion-reduce:transition-none {rowFocus}
							{isFriendsActive ? 'bg-duvet-accent-tint' : 'hover:bg-duvet-sb-hover'}
							{friendRequests ? 'font-semibold' : 'font-medium'}"
							aria-current={isFriendsActive ? "page" : undefined}
							data-jump
							onclick={onFriendsSelect}
						>
							<span
								class="bg-duvet-secondary-fill text-duvet-accent-text grid size-8 shrink-0 place-items-center rounded-full"
							>
								<UsersIcon class="size-4" />
							</span>
							<span class="min-w-0 flex-1 truncate">{t("shell_friends")}</span>
							{#if friendRequests}
								<span
									class="{chip} bg-duvet-secondary-fill text-duvet-ink"
									role="img"
									aria-label={friendRequestsLabel(friendRequests)}
									title={friendRequestsLabel(friendRequests)}>{chipCount(friendRequests)}</span
								>
							{/if}
						</button>
						{@render callHistoryRow()}
						<DMSidebar {activeConversationId} onSelect={onConversationSelect} folded={sidebar.filter === "all"} {mac} />
					</section>
				{/if}

				{#if sidebar.filter === "spaces"}{@render callHistoryRow()}{/if}

				<!-- Spaces (S-06): each a tree under its row. Pinned ones first, then those with news; the quiet ones under
				     their own row, which folds them. -->
				{#if sidebar.filter !== "chats"}
					<section class="flex flex-col" aria-label={t("shell_spaces")}>
						<div class="flex h-[30px] items-end justify-between pr-1 pb-0.5 pl-2.5">
							<h3 class="text-duvet-ink2 text-[11.5px] font-semibold select-none">{t("shell_spaces")}</h3>
							<div class="flex items-center gap-px">
								<Tooltip text={t("shell_collapse_all")}>
									{#snippet trigger(props)}
										<IconButton
											{...props}
											size="sm"
											label={t("shell_collapse_all")}
											class="-mb-1"
											onclick={collapseEverything}
										>
											<CollapseAllIcon size={14} />
										</IconButton>
									{/snippet}
								</Tooltip>
								<Tooltip text={t("shell_join_or_create_space")}>
									{#snippet trigger(props)}
										<IconButton
											{...props}
											size="sm"
											label={t("shell_join_or_create_space")}
											class="-mb-1"
											onclick={() => (showAddSpace = true)}
										>
											<PlusIcon size={14} />
										</IconButton>
									{/snippet}
								</Tooltip>
							</div>
						</div>

						<ul
							class="flex flex-col"
							role="tree"
							aria-label={t("shell_spaces")}
							bind:this={treeEl}
							onkeydown={onTreeKeyDown}
						>
							{#each listRows as row (row.kind === "space" ? row.id : "quiet")}
								{#if row.kind === "space"}
									{@const guild = guildById.get(row.id)}
									{#if guild}{@render spaceRow(guild)}{/if}
								{:else}
									<!-- The quiet Spaces' own head, which folds them: in one place, and reading the same, whichever
									     Space is open. -->
									<li role="none">
										<Disclosure
											id="quiet-spaces"
											level={1}
											rowId="quiet"
											open={spaceTree.quietOpen || forceExpand}
											forceOpen={forceExpand}
											onOpenChange={expandQuiet}
											tabindex={treeFocus.id === "quiet" ? 0 : -1}
											onfocus={() => (treeFocus.id = "quiet")}
											class="text-duvet-ink2 hover:text-duvet-ink flex h-9 w-full items-center gap-1 rounded-[10px] px-2.5 text-left text-[11.5px] font-semibold transition-colors duration-[120ms] select-none motion-reduce:transition-none {rowFocus}"
											data-jump
										>
											{#snippet header()}
												<span class="truncate">{quietSpacesLabel(row.count)}</span>
											{/snippet}
											{#snippet children()}
												{#each groups.quiet as spaceId (spaceId)}
													{@const guild = guildById.get(spaceId)}
													{#if guild}{@render spaceRow(guild)}{/if}
												{/each}
											{/snippet}
										</Disclosure>
										{#if !spaceTree.quietOpen && !forceExpand}
											{#each quietShown as spaceId (spaceId)}
												{@const guild = guildById.get(spaceId)}
												{#if guild}{@render spaceRow(guild)}{/if}
											{/each}
										{/if}
									</li>
								{/if}
							{/each}
						</ul>

						{#if guilds.length === 0}
							<button
								type="button"
								class="text-duvet-ink2 hover:bg-duvet-sb-hover hover:text-duvet-ink flex h-11 w-full items-center gap-2.5 rounded-[10px] px-2 text-left text-[13.5px] font-medium {rowFocus}"
								onclick={() => (showAddSpace = true)}
							>
								<span
									class="border-duvet-line text-duvet-ink2 rounded-tile grid size-8 shrink-0 place-items-center border border-dashed"
								>
									<PlusIcon class="size-4" />
								</span>
								{t("shell_join_or_create_space")}
							</button>
						{/if}
					</section>
				{/if}
			</div>
		</div>

		<div class="flex max-h-[max(50%,calc(100%-var(--rows-height)))] shrink-0 flex-col">
			<NowSection
				{guilds}
				{isFriendsActive}
				{activeConversationId}
				onRoomSelect={(spaceId, roomId) => onRoomSelect(spaceId, roomId, "here")}
				onConversationSelect={(conversationId) => onConversationSelect(conversationId, "here")}
				{onFriend}
				{onFriendsSelect}
			/>
		</div>
	</div>

	<!-- The sidebar's bottom (S-07), top to bottom: the playback bar, the media controls when there is a voice, and the
	     profile row with the user's own controls. The profile row is the last, and stands beside the message box across
	     the column's edge as its equal: the same line over it, the same room over and under it (Chat.svelte's bar:
	     8 px and 14 px), and the same 48 px (ProfileRow.svelte's row, ChatInput.svelte's field). -->
	<div class="flex shrink-0 flex-col gap-1 px-2.5 pt-2 pb-3.5 shadow-[0_-1px_0_var(--duvet-sb-edge)]">
		{#if showUser}
			<!-- MOUNT POINT (Calls & media): the playback bar of a voice note or an audio file. It draws nothing while
			     nothing plays. -->
			<VoiceNoteBar />
			<!-- The media controls, Calls & media's (#357): outside a call, the row of the microphone (with its picker),
			     deafen and noise suppression; in a call they grow into the call panel, whose first row says where the user
			     is, with the ping and Disconnect. One block, above the user's bar. -->
			{#if $liveMedia.place || (mediaPopOut.available && mediaPopOut.out)}
				<div class="shrink-0" data-mount="media-controls">
					<MediaControls />
				</div>
			{/if}
			<ProfileRow />
		{/if}
	</div>
</nav>

<AddSpaceModal bind:open={showAddSpace} />
