<script lang="ts">
	import { toast } from "$lib/stores/toast.svelte";
	import { getApiError } from "$lib/api/api";
	import { t } from "$lib/i18n";
	import Rich from "$lib/components/Rich.svelte";
	import {
		AppWindow as AppWindowIcon,
		Columns2 as ColumnsIcon,
		Hash as HashIcon,
		Volume2 as SpeakerSimpleHighIcon,
		Lock as LockSimpleIcon,
		Settings as GearSixIcon,
		Trash2 as TrashSimpleIcon,
		Copy as CopySimpleIcon,
		Link2 as LinkSimpleIcon,
		MicOff as MicrophoneSlashIcon,
		Headphones as HeadphonesIcon,
		Video as VideoIcon,
		Pencil as PencilIcon,
		Plus as PlusIcon,
	} from "@lucide/svelte";

	import { categoryDropPosition, topLevelEnd, type Guild, type Channel, type RoomType } from "$lib/types";
	import { hasPermission, Permission } from "$lib/permissions";
	import { roomColumn } from "$lib/nav";
	import { categoryNews, isCategoryOpen, noNews } from "$lib/space-tree";
	import { expandCategory, spaceTree, treeFocus } from "$lib/stores/space-tree.svelte";
	import ServerSettings from "$lib/components/ServerSettings.svelte";
	import ChannelSettings from "$lib/components/ChannelSettings.svelte";
	import { createRoom, deleteRoom, updateRoom } from "$lib/api/rooms";
	import InviteModal from "$lib/components/InviteModal.svelte";
	import UserAvatar from "$lib/components/UserAvatar.svelte";
	import Button from "$lib/components/ui/Button.svelte";
	import Disclosure from "$lib/components/ui/Disclosure.svelte";
	import ContextMenu from "$lib/components/ui/ContextMenu.svelte";
	import Dialog from "$lib/components/ui/Dialog.svelte";
	import Sheet from "$lib/components/ui/Sheet.svelte";
	import { SELECT } from "$lib/components/settings/recipes";
	import { FIELD_LABEL, fieldClass } from "$lib/overlay-forms";
	import MenuItem from "$lib/components/ui/MenuItem.svelte";
	import MenuSeparator from "$lib/components/ui/MenuSeparator.svelte";
	import { countBadgeClass, iconButtonClass, MENU_PANEL, menuItemClass, OVERLINE } from "$lib/components/ui/recipes";
	import { chipCount, keysFor, mentionsLabel, openHow, SHELL_KEYS, type OpenHow } from "$lib/shell-layout";
	import { speakingUsers, activeVoiceRoomId, gatewaySpaces, typingNow } from "$lib/stores.svelte";
	import { shownMentionCounts, shownUnreadRooms } from "$lib/notification-marks";
	import { notificationLevels, spaceLevel } from "$lib/notification-levels";
	import NotificationSubmenu from "$lib/components/NotificationSubmenu.svelte";
	import MemberMenu from "$lib/components/MemberMenu.svelte";
	import ServerVoiceMark from "$lib/components/ServerVoiceMark.svelte";
	import MemberProfilePopover from "$lib/components/MemberProfilePopover.svelte";
	import { spaceMember } from "$lib/components/MemberList.svelte";
	import { withoutLongPress } from "$lib/default-menu";
	import { personOf } from "$lib/member-menu";
	import type { MemberOnSidebar, VoiceUser } from "$lib/types";
	import { typingSentence } from "$lib/typing";
	import TypingMark from "$lib/components/TypingMark.svelte";

	// props
	let {
		guild,
		channels,
		activeChannelId = null,
		onSelect = () => {},
		mac = false,
		forceExpand = false,
	}: {
		guild: Guild;
		channels: Channel[];
		activeChannelId?: string | null;
		/** An outside filter's override: every category shows its rooms, whatever the user folded. */
		forceExpand?: boolean;
		/** A room picked, and how: a click opens it in the current tab, ⌘-click or a middle click in a new one, ⌥-click
		 * beside (lib/shell-layout.ts: openHow). */
		onSelect?: (channelId: string, how: OpenHow) => void;
		/** Whose keys the menu's hints name: ⌘-click on macOS, Ctrl-click elsewhere. */
		mac?: boolean;
	} = $props();

	// The rooms of a Space, drawn as a tree under its row in the sidebar (#357, S-06), which has the Space's name and
	// menu: the rooms in no category, then each category with its rooms, each voice room with who's in it.

	const space = $derived($gatewaySpaces.find((s) => s.id === guild.id));

	// ── A voice room's people (#423) ──────────────────────────────────────────
	// Each has the member menu on a right-click (one for the room's list, for the row picked), whose Profile opens their
	// card beside the row.
	let voiceMenuFor = $state.raw<{ user: VoiceUser; row: HTMLElement } | null>(null);
	let voiceProfile = $state.raw<{ member: MemberOnSidebar; anchor: HTMLElement } | null>(null);
	function pickVoiceUser(e: MouseEvent, people: VoiceUser[]): boolean {
		const row = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-member-id]") : null;
		const user = row ? people.find((u) => u.id === row.dataset.memberId) : undefined;
		if (!row || !user) return false;
		voiceMenuFor = { user, row };
		return true;
	}
	// Who the menu is about: the Space's member, with their member ID once a page of members has brought it, or else
	// their name as the room shows it.
	function voicePerson(user: VoiceUser) {
		const member = space ? spaceMember(space, user.id) : null;
		return personOf(member ?? { id: user.id, member_id: "", username: user.username, is_bot: false }, space ?? null);
	}
	let showCreateModal = $state(false);
	let newChannelName = $state("");
	let newChannelType = $state<RoomType>(1);
	let newChannelCategory = $state<string | null>(null);
	let isCreating = $state(false);
	let roomNameField = $state<HTMLInputElement | null>(null);

	let confirmDeleteChannel = $state<Channel | null>(null);
	let isDeletingChannel = $state(false);

	let showInviteModal = $state(false);
	let inviteModalChannel = $state<Channel | null>(null);

	let showChannelSettings = $state(false);
	let channelSettingsTarget = $state<Channel | null>(null);

	function openChannelSettings(channel: Channel) {
		channelSettingsTarget = channel;
		showChannelSettings = true;
	}

	function openInviteModal(channel: Channel) {
		inviteModalChannel = channel;
		showInviteModal = true;
	}

	let showServerSettings = $state(false);
	// The space the settings were opened for. When it goes (deleted, or left) while they're open, the sidebar
	// shows the next space: the settings close rather than show that one's.
	let settingsSpaceId: string | null = null;

	// The spaces column opens these from the space's row, as the header's menu does.
	export function openServerSettings() {
		settingsSpaceId = guild.id;
		showServerSettings = true;
	}

	$effect(() => {
		if (showServerSettings && guild.id !== settingsSpaceId) showServerSettings = false;
	});

	// From the Space's menu with no category picked; from a category's + with that one, so the room is made in it.
	export function openCreateChannel(categoryId: string | null = null) {
		newChannelCategory = categoryId;
		if (categoryId && newChannelType === 3) newChannelType = 1;
		showCreateModal = true;
	}

	// A room's settings, as its row's menu opens them, from a pane's title (#753).
	export function openRoomSettings(roomId: string) {
		const channel = channels.find((c) => c.id === roomId);
		if (channel) openChannelSettings(channel);
	}

	async function handleCreateChannel() {
		if (!newChannelName.trim() || isCreating) return;
		isCreating = true;
		try {
			const categoryToPass = newChannelType !== 3 ? newChannelCategory : null;
			await createRoom(guild.id, newChannelName.trim(), newChannelType, categoryToPass);
			showCreateModal = false;
			newChannelName = "";
			newChannelType = 1;
			newChannelCategory = null;
		} catch (e) {
			console.error(e);
			toast(getApiError(e, t("shell_room_create_failed")), "error");
		} finally {
			isCreating = false;
		}
	}

	async function handleDeleteChannel() {
		if (!confirmDeleteChannel || isDeletingChannel) return;
		isDeletingChannel = true;
		try {
			await deleteRoom(guild.id, confirmDeleteChannel.id);
			confirmDeleteChannel = null;
		} catch (err) {
			console.error("Failed to delete channel:", err);
			toast(getApiError(err, t("shell_room_delete_failed")), "error");
		} finally {
			isDeletingChannel = false;
		}
	}

	// The rooms in the column's order (roomColumn), which a click on the Space follows too: those in no category, then
	// each category with its rooms.
	const column = $derived(roomColumn(channels));
	const categories = $derived(column.categories.map((c) => c.category));
	const newsByCategory = $derived(
		new Map(
			column.categories.map(({ category, rooms }) => [
				category.id,
				categoryNews(rooms, $shownUnreadRooms, $shownMentionCounts),
			]),
		),
	);

	type SidebarItem = { kind: "channel"; channel: Channel; indent: boolean } | { kind: "category"; channel: Channel };

	const sidebarItems = $derived([
		...column.topLevel.map(
			(ch): SidebarItem => ({
				kind: "channel",
				channel: ch,
				indent: false,
			}),
		),
		...column.categories.flatMap(({ category: cat, rooms }): SidebarItem[] => [
			{ kind: "category", channel: cat },
			// A folded category renders no rooms: a long list under a header that says nothing is what folds it away.
			...(isCategoryOpen(spaceTree, cat.id) || forceExpand ? rooms : []).map(
				(ch): SidebarItem => ({
					kind: "channel",
					channel: ch,
					indent: true,
				}),
			),
		]),
	] as SidebarItem[]);

	// The same rows, with each category's open rooms inside its Disclosure: the flat list keeps the drag indexes,
	// this keeps the tree's group where ARIA wants it.
	type RenderRow =
		| { kind: "channel"; channel: Channel; indent: boolean; idx: number }
		| { kind: "category"; channel: Channel; idx: number; rooms: { channel: Channel; idx: number }[] };
	const rendered = $derived.by(() => {
		const rows: RenderRow[] = [];
		let at = 0;
		while (at < sidebarItems.length) {
			const item = sidebarItems[at]!;
			if (item.kind === "channel") {
				rows.push({ kind: "channel", channel: item.channel, indent: item.indent, idx: at });
				at++;
				continue;
			}
			const rooms: { channel: Channel; idx: number }[] = [];
			let next = at + 1;
			while (next < sidebarItems.length && sidebarItems[next]!.kind === "channel") {
				rooms.push({ channel: sidebarItems[next]!.channel, idx: next });
				next++;
			}
			rows.push({ kind: "category", channel: item.channel, idx: at, rooms });
			at = next;
		}
		return rows;
	});

	// ── Drag & Drop reorder ───────────────────────────────────────────────────
	let draggedChannelId = $state<string | null>(null);
	let dropTargetIdx = $state<number | null>(null);

	function handleDragStartReorder(e: DragEvent, channelId: string) {
		draggedChannelId = channelId;
		e.dataTransfer!.effectAllowed = "move";
		e.dataTransfer!.setData("text/x-reorder", channelId);
	}

	let dropPosition = $state<"above" | "below" | "into" | null>(null);

	function handleDragOver(e: DragEvent, idx: number) {
		if (!draggedChannelId) return;
		e.preventDefault();
		e.dataTransfer!.dropEffect = "move";

		const target = e.currentTarget as HTMLElement;
		const rect = target.getBoundingClientRect();
		const y = e.clientY - rect.top;
		const item = sidebarItems[idx];

		if (item?.kind === "category") {
			// Categories: top third = above, middle = into, bottom third = below
			if (y < rect.height / 3) dropPosition = "above";
			else if (y > (rect.height * 2) / 3) dropPosition = "below";
			else dropPosition = "into";
		} else {
			// Channels: top half = above, bottom half = below
			dropPosition = y < rect.height / 2 ? "above" : "below";
		}

		dropTargetIdx = idx;

		// Over its own header or rooms a dragged category does nothing, so no line. Over a room inside another category
		// it lands right after that category (handleDrop), so the line goes under that category's last room.
		if (channels.find((c) => c.id === draggedChannelId)?.type === "category") {
			const categoryId = item?.channel.categoryId;
			if (item?.channel.id === draggedChannelId || categoryId === draggedChannelId) {
				dropTargetIdx = null;
				dropPosition = null;
			} else if (categoryId) {
				dropTargetIdx = sidebarItems.findLastIndex((it) => it.channel.categoryId === categoryId);
				dropPosition = "below";
			}
		}
	}

	function handleDragOverEnd(e: DragEvent) {
		if (!draggedChannelId) return;
		e.preventDefault();
		e.dataTransfer!.dropEffect = "move";
		dropTargetIdx = sidebarItems.length;
		dropPosition = "below";
	}

	function handleDragEnd() {
		draggedChannelId = null;
		dropTargetIdx = null;
		dropPosition = null;
	}

	async function handleDrop(e: DragEvent, targetIdx: number) {
		e.preventDefault();
		const srcId = draggedChannelId;
		const pos = dropPosition;
		draggedChannelId = null;
		dropTargetIdx = null;
		dropPosition = null;

		if (!srcId || !space) return;

		const srcItem = sidebarItems.find((it) => it.channel.id === srcId);
		if (!srcItem) return;

		let newParentId: string | null;
		let newPosition: number;

		const isDraggingCategory = srcItem.channel.type === "category";

		if (targetIdx >= sidebarItems.length) {
			// Dropped at the very end — put at root, after its last room or category
			newParentId = null;
			newPosition = topLevelEnd(channels, srcId);
		} else {
			const targetItem = sidebarItems[targetIdx];
			if (!targetItem || srcId === targetItem.channel.id) return;

			if (targetItem.kind === "category" && pos === "into" && !isDraggingCategory) {
				// Drop into category → first position inside (categories can't nest)
				newParentId = targetItem.channel.id;
				newPosition = 0;
			} else {
				const targetPos = targetItem.channel.position ?? 0;
				newParentId = targetItem.channel.categoryId ?? null;

				if (targetItem.kind === "category") {
					// Above/below a category → root level
					newParentId = null;
					newPosition = pos === "above" ? targetPos : targetPos + 1;
				} else if (isDraggingCategory) {
					// A category can't go inside another, so a room inside one stands for it (its own place is within
					// that category, not at the root). On a room of its own category it has nowhere to go.
					if (srcId === newParentId) return;
					newPosition = categoryDropPosition(channels, targetItem.channel, pos === "above" ? "above" : "below");
				} else {
					newPosition = pos === "above" ? targetPos : targetPos + 1;
				}
			}
		}

		// Categories always stay at root
		if (isDraggingCategory) newParentId = null;

		// Don't move to same spot
		const srcParent = srcItem.channel.categoryId ?? null;
		if (srcParent === newParentId && srcItem.channel.position === newPosition) return;

		try {
			const payload: { position: number; parent_id?: string | null } = { position: newPosition };
			if (!isDraggingCategory) payload.parent_id = newParentId;
			await updateRoom(guild.id, srcId, payload);
		} catch (err) {
			toast(getApiError(err, t("shell_room_move_failed")), "error");
		}
	}

	function dropIndicatorClass(idx: number): string {
		if (dropTargetIdx !== idx || !draggedChannelId) return "";
		if (dropPosition === "above") return "border-t-2 border-duvet-accent";
		if (dropPosition === "below") return "border-b-2 border-duvet-accent";
		// Into: a border outside its box, pulled back by as much (-m-px), its corners 1 px rounder, so nothing moves.
		if (dropPosition === "into") return "-m-px rounded-[7px]! border border-duvet-accent";
		return "";
	}

	// A room's line is drawn on its wrapper, which holds its voice users under the button, so it sits under them too.
	// It's a shadow-duvet-raised in the gap between rooms: a border would add its width to the wrapper's height and shift the rows.
	function roomDropIndicatorClass(idx: number): string {
		if (dropTargetIdx !== idx || !draggedChannelId) return "";
		if (dropPosition === "above") return "rounded-lg shadow-[0_-2px_0_0_var(--duvet-accent)]";
		if (dropPosition === "below") return "rounded-lg shadow-[0_2px_0_0_var(--duvet-accent)]";
		return "";
	}

	function selectChannel(channel: Channel, how: OpenHow = "here") {
		if (channel.type !== "category") {
			onSelect(channel.id, how);
		}
	}

	function joinVoiceChannel(channel: Channel) {
		if (channel.type === "voice") {
			$activeVoiceRoomId = channel.id;
		}
	}
</script>

{#snippet channelRow(channel: Channel, itemIdx: number)}
	{@const channelRow = `channel:${channel.id}`}
	{@const room = space?.rooms.find((r) => r.id === channel.id)}
	{@const canManage = space && room ? hasPermission(space, room, Permission.ManageChannels) : false}
	{@const canJoin = channel.type !== "voice" || (space && room && hasPermission(space, room, Permission.JoinVoice))}
	{@const isUnread =
		channel.type === "text" && ($shownUnreadRooms.has(channel.id) || !!$shownMentionCounts[channel.id])}
	{@const voiceCount = channel.voiceUsers?.length ?? 0}
	{@const typers = channel.type === "text" ? $typingNow[channel.id] : undefined}
	{@const typing = typingSentence(typers)}
	{@const isActive = channel.id === activeChannelId}
	<!-- The voice room the user is in reads as live. -->
	{@const connected = channel.type === "voice" && $activeVoiceRoomId === channel.id}
	<div role="none" class="group/channel {roomDropIndicatorClass(itemIdx)}">
		<!-- The row and, for who may manage the room, its settings' button, which shows under the pointer in place of
		     the row's marks. The keyboard has the row's menu, which holds the same. -->
		<div role="none" class="group/row relative">
			<ContextMenu>
				{#snippet target(props)}
					<button
						{...props}
						class="focus-visible:outline-duvet-accent rounded-tile flex h-9 w-full items-center gap-[7px] pr-2 pl-3 text-left text-[13.5px] transition-colors duration-[120ms] focus-visible:outline-2 focus-visible:-outline-offset-2 motion-reduce:transition-none
						{canManage ? 'group-hover/row:pr-8' : ''}
						{isActive ? 'bg-duvet-accent-tint text-duvet-ink' : 'hover:bg-duvet-sb-hover'}
						{connected
							? 'text-duvet-alive-text font-semibold'
							: isUnread
								? 'text-duvet-ink font-semibold'
								: isActive
									? 'font-medium'
									: 'text-duvet-ink2 hover:text-duvet-ink font-medium'}
						{!canJoin ? 'cursor-not-allowed opacity-50' : ''}"
						role="treeitem"
						aria-level={3}
						aria-selected={isActive ? "true" : undefined}
						tabindex={treeFocus.id === channelRow ? 0 : -1}
						onfocus={() => (treeFocus.id = channelRow)}
						data-tree-id={channelRow}
						data-tree-channel={channel.id}
						title={typing ? `${channel.name} · ${typing}` : channel.name}
						draggable="true"
						ondragstart={(e) => {
							// Anyone drags a room into a pane; it's reordered here only with ManageChannels in it,
							// which the API checks.
							if (canManage) handleDragStartReorder(e, channel.id);
							// A move within the tree (its reorder), and a copy or a move wherever else it lands: the tab
							// strip and a pane each take what they ask for.
							e.dataTransfer!.effectAllowed = "copyMove";
							e.dataTransfer!.setData(
								"text/plain",
								JSON.stringify({
									type: "channel",
									channelId: channel.id,
									channelName: channel.name,
									channelType: channel.type,
									spaceId: guild.id,
								}),
							);
						}}
						ondragover={(e) => handleDragOver(e, itemIdx)}
						ondrop={(e) => handleDrop(e, itemIdx)}
						ondragend={handleDragEnd}
						data-jump
						onclick={(e) => canJoin && selectChannel(channel, openHow(e, mac))}
						onauxclick={(e) => e.button === 1 && canJoin && selectChannel(channel, "tab")}
						ondblclick={() => canJoin && channel.type === "voice" && joinVoiceChannel(channel)}
					>
						<span
							class="relative shrink-0 {channel.type === 'voice' && voiceCount > 0
								? 'text-duvet-alive-text'
								: isUnread || isActive || connected
									? ''
									: 'opacity-75'}"
						>
							{#if typers}
								<TypingMark users={typers} />
							{:else if channel.type === "text"}
								<HashIcon class="size-[15px]" />
							{:else if channel.type === "voice"}
								<!-- The lock's place, with a gap round it, is cut out of the speaker, as the row behind both changes (#843) -->
								<SpeakerSimpleHighIcon
									class="size-[15px] {canJoin
										? ''
										: '[mask:radial-gradient(circle_7px_at_16px_12px,transparent_6.5px,#000_7px)]'}"
								/>
								{#if !canJoin}
									<LockSimpleIcon class="text-duvet-danger absolute -right-2 -bottom-1 size-3.5" />
								{/if}
							{/if}
						</span>
						<span class="min-w-0 flex-1 truncate">{channel.name}</span>
						{#if typing}<span class="sr-only">{typing}</span>{/if}
						{#if channel.type === "text" && $shownMentionCounts[channel.id]}
							<span
								class="{countBadgeClass()} ml-1 {canManage ? 'group-hover/row:hidden' : ''}"
								role="img"
								aria-label={mentionsLabel($shownMentionCounts[channel.id] ?? 0)}
								>{chipCount($shownMentionCounts[channel.id] ?? 0)}</span
							>
						{:else if isUnread && !isActive && channel.type === "text"}
							<span
								class="bg-duvet-ink ml-1 size-[6px] shrink-0 rounded-full {canManage ? 'group-hover/row:hidden' : ''}"
								role="img"
								aria-label={t("shell_unread")}
							></span>
						{:else if voiceCount > 0}
							<span
								class="text-duvet-ink2 ml-1 shrink-0 text-[11.5px] font-normal {canManage
									? 'group-hover/row:hidden'
									: ''}">{t("shell_in_voice", { count: voiceCount })}</span
							>
						{/if}
					</button>
				{/snippet}
				<MenuItem
					icon={AppWindowIcon}
					keys={keysFor(mac, SHELL_KEYS.openInTab)}
					disabled={!canJoin}
					onSelect={() => selectChannel(channel, "tab")}>{t("shell_open_in_new_tab")}</MenuItem
				>
				<MenuItem
					icon={ColumnsIcon}
					keys={keysFor(mac, SHELL_KEYS.openBeside)}
					disabled={!canJoin}
					onSelect={() => selectChannel(channel, "beside")}>{t("shell_open_beside")}</MenuItem
				>
				<MenuSeparator />
				<MenuItem icon={CopySimpleIcon} onSelect={() => navigator.clipboard.writeText(channel.id)}>
					{t("shell_room_copy_id")}
				</MenuItem>
				<!-- The API creates an invite for CreateInvites in the room, overwrites included -->
				{#if channel.type !== "category" && space && room && hasPermission(space, room, Permission.CreateInvites)}
					<MenuItem icon={LinkSimpleIcon} onSelect={() => openInviteModal(channel)}>{t("shell_invite_people")}</MenuItem
					>
				{/if}
				<!-- Only text rooms hold messages to notify of; their default is their space's level. -->
				{#if channel.type === "text"}
					<NotificationSubmenu
						targetId={channel.id}
						target={1}
						inherited={spaceLevel($notificationLevels, guild.id, space?.default_notifications)}
						itemClass={menuItemClass()}
						contentClass={MENU_PANEL}
					/>
				{/if}
				{#if canManage}
					<MenuSeparator />
					<MenuItem icon={GearSixIcon} onSelect={() => openChannelSettings(channel)}
						>{t("shell_room_settings")}</MenuItem
					>
					<MenuItem icon={TrashSimpleIcon} danger onSelect={() => (confirmDeleteChannel = channel)}>
						{t("shell_room_delete")}
					</MenuItem>
				{/if}
			</ContextMenu>
			{#if canManage}
				<!-- The pointer's alone: it takes no press while it isn't shown (a drag over the row's end, a touch), no
				     focus (which stays in the tree, where the keys work), and isn't read out, as the row's menu has it. -->
				<span
					class="pointer-events-none absolute inset-y-0 right-1 flex items-center opacity-0 group-hover/row:pointer-events-auto group-hover/row:opacity-100"
				>
					<button
						type="button"
						class={iconButtonClass("sm")}
						tabindex={-1}
						aria-hidden="true"
						title={t("shell_room_settings")}
						onmousedown={(e) => e.preventDefault()}
						onclick={() => openChannelSettings(channel)}
					>
						<GearSixIcon size={14} />
					</button>
				</span>
			{/if}
		</div>
		<!-- Who's in the voice room, under its row, each with their member menu on a right-click -->
		{#if channel.type === "voice" && channel.voiceUsers && channel.voiceUsers.length > 0}
			{@const people = channel.voiceUsers}
			<ContextMenu label={t("shell_member_menu")}>
				{#snippet target(props)}
					<div
						{...withoutLongPress(props)}
						class="flex flex-col pb-0.5 pl-[30px]"
						oncontextmenu={(e) => {
							if (pickVoiceUser(e, people)) (props.oncontextmenu as ((e: MouseEvent) => void) | undefined)?.(e);
						}}
					>
						{@render voicePeople(people)}
					</div>
				{/snippet}
				{#if voiceMenuFor}
					{@const { user, row } = voiceMenuFor}
					{@const member = space ? spaceMember(space, user.id) : null}
					<MemberMenu
						person={voicePerson(user)}
						space={space ?? null}
						onProfile={member ? () => (voiceProfile = { member, anchor: row }) : undefined}
					/>
				{/if}
			</ContextMenu>
		{/if}
	</div>
{/snippet}

<!-- The rooms hang from the Space's row on a guide line, and the sidebar scrolls them. -->
<div class="border-duvet-sb-edge text-duvet-ink mb-1 ml-[9px] flex flex-col border-l pb-1 pl-[3px]" role="none">
	{#if sidebarItems.length === 0}
		<p class="text-duvet-ink2 px-3 py-1.5 text-[13px]">{t("shell_rooms_empty")}</p>
	{/if}
	{#each rendered as row (row.kind === "category" ? `category:${row.channel.id}` : `channel:${row.channel.id}`)}
		{#if row.kind === "category"}
			{@const categoryId = row.channel.id}
			{@const categoryRow = `category:${categoryId}`}
			{@const categoryOpen = isCategoryOpen(spaceTree, categoryId) || forceExpand}
			{@const news = newsByCategory.get(categoryId) ?? noNews}
			{@const categoryRoom = space?.rooms.find((r) => r.id === categoryId)}
			{@const canManageCategory =
				space && categoryRoom ? hasPermission(space, categoryRoom, Permission.ManageChannels) : false}
			<ContextMenu>
				{#snippet target(props)}
					<div {...props} class="rounded-md {dropIndicatorClass(row.idx)}">
						<Disclosure
							id={`category-${categoryId}`}
							level={2}
							rowId={categoryRow}
							open={categoryOpen}
							forceOpen={forceExpand}
							onOpenChange={(open) => expandCategory(categoryId, open)}
							chevron="start"
							actionsClass="pointer-events-none group-hover/head:pointer-events-auto"
							tabindex={treeFocus.id === categoryRow ? 0 : -1}
							onfocus={() => (treeFocus.id = categoryRow)}
							class="{OVERLINE} hover:text-duvet-ink focus-visible:outline-duvet-accent flex h-9 w-full shrink-0 items-center gap-1 rounded-md border-0 bg-transparent pr-2 pl-3 text-left leading-[18px] focus-visible:outline-2 focus-visible:-outline-offset-2 {canManageCategory
								? 'group-hover/head:pr-16'
								: ''}"
							draggable={canManageCategory}
							ondragstart={(e) => handleDragStartReorder(e, categoryId)}
							ondragover={(e) => handleDragOver(e, row.idx)}
							ondrop={(e) => handleDrop(e, row.idx)}
							ondragend={handleDragEnd}
						>
							{#snippet header()}
								<span class="min-w-0 flex-1 truncate">{row.channel.name}</span>
								{#if news.mentions && !categoryOpen}
									<span
										class="{countBadgeClass()} ml-1 {canManageCategory ? 'group-hover/head:hidden' : ''}"
										role="img"
										aria-label={mentionsLabel(news.mentions)}>{chipCount(news.mentions)}</span
									>
								{:else if news.unread && !categoryOpen}
									<span
										class="bg-duvet-ink ml-1 size-[6px] shrink-0 rounded-full {canManageCategory
											? 'group-hover/head:hidden'
											: ''}"
										role="img"
										aria-label={t("shell_unread")}
									></span>
								{/if}
							{/snippet}
							<!-- For who may manage the category, under the pointer: its edit, as a room's settings, and a new
							     room in it, the create room dialog with the category already picked. -->
							{#snippet actions()}
								{#if canManageCategory}
									<span class="mr-1 flex items-center gap-px opacity-0 group-hover/head:opacity-100">
										<button
											type="button"
											class={iconButtonClass("sm")}
											tabindex={-1}
											aria-hidden="true"
											title={t("shell_category_edit")}
											onmousedown={(e) => e.preventDefault()}
											onclick={() => openChannelSettings(row.channel)}
										>
											<PencilIcon size={13} />
										</button>
										<button
											type="button"
											class={iconButtonClass("sm")}
											tabindex={-1}
											aria-hidden="true"
											title={t("shell_room_create")}
											onmousedown={(e) => e.preventDefault()}
											onclick={() => openCreateChannel(categoryId)}
										>
											<PlusIcon size={14} />
										</button>
									</span>
								{/if}
							{/snippet}
							{#snippet children()}
								{#each row.rooms as room (room.channel.id)}
									{@render channelRow(room.channel, room.idx)}
								{/each}
							{/snippet}
						</Disclosure>
					</div>
				{/snippet}
				<MenuItem icon={CopySimpleIcon} onSelect={() => navigator.clipboard.writeText(row.channel.id)}>
					{t("shell_room_copy_id")}
				</MenuItem>
				{#if canManageCategory}
					<MenuItem icon={PencilIcon} onSelect={() => openChannelSettings(row.channel)}
						>{t("shell_category_edit")}</MenuItem
					>
					<MenuSeparator />
					<MenuItem icon={TrashSimpleIcon} danger onSelect={() => (confirmDeleteChannel = row.channel)}>
						{t("shell_category_delete")}
					</MenuItem>
				{/if}
			</ContextMenu>
		{:else}
			{@render channelRow(row.channel, row.idx)}
		{/if}
	{/each}
	<!-- Drop zone at the end -->
	{#if draggedChannelId}
		<!-- Only a target for mouse drags, which have no keyboard equivalent yet. -->
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="h-6 rounded {dropTargetIdx === sidebarItems.length ? 'bg-duvet-accent-tint' : ''}"
			ondragover={handleDragOverEnd}
			ondrop={(e) => handleDrop(e, sidebarItems.length)}
		></div>
	{/if}
</div>

<!-- A voice room's people, each a row the member menu reads (data-member-id) -->
{#snippet voicePeople(people: VoiceUser[])}
	{#each people as user (user.id)}
		{@const isSharing = user.screen_sharing ?? false}
		{@const isSpeaking = $speakingUsers.has(user.id) && !user.muted}
		<div
			data-member-id={user.id}
			class="flex h-[26px] items-center gap-[7px] rounded-lg px-1.5 text-[12.5px] font-medium {isSpeaking
				? 'text-duvet-ink'
				: 'text-duvet-ink2'}"
		>
			<UserAvatar
				src={user.avatar_url}
				name={user.username}
				size={20}
				class="box-border shrink-0 rounded-full transition-shadow duration-200 motion-reduce:transition-none {isSpeaking
					? 'ring-duvet-alive ring-2'
					: ''}"
			/>
			<span class="min-w-0 flex-1 truncate">{user.username}</span>
			<div class="flex shrink-0 items-center gap-1">
				{#if isSharing}
					<span
						class="bg-duvet-call-red text-duvet-on-call-red rounded-[5px] px-[5px] py-[3px] text-[9px] leading-none font-bold tracking-wide uppercase"
						role="img"
						aria-label={t("shell_voice_sharing_screen")}>{t("shell_voice_live")}</span
					>
				{/if}
				{#if user.camera}
					<VideoIcon class="size-3" role="img" aria-label={t("shell_voice_camera_on")} />
				{/if}
				<!-- A moderator's mute or deafen has a mark of its own (ServerVoiceMark). -->
				{#if user.server_muted}
					<ServerVoiceMark kind="muted" size={9} />
				{:else if user.muted}
					<MicrophoneSlashIcon class="text-duvet-danger size-3" role="img" aria-label={t("shell_voice_muted")} />
				{/if}
				{#if user.server_deafened}
					<ServerVoiceMark kind="deafened" size={9} />
				{:else if user.deafened}
					<HeadphonesIcon class="text-duvet-danger size-3" role="img" aria-label={t("shell_voice_deafened")} />
				{/if}
			</div>
		</div>
	{/each}
{/snippet}

<!-- A voice room person's card, from their menu's Profile, beside their row -->
{#if voiceProfile && space}
	<MemberProfilePopover
		member={voiceProfile.member}
		spaceId={space.id}
		{space}
		side="right"
		open
		anchor={voiceProfile.anchor}
		onOpenChange={(isOpen) => {
			if (!isOpen) voiceProfile = null;
		}}
	/>
{/if}

<ServerSettings bind:open={showServerSettings} space={space ?? null} spaceId={guild.id} />

<!-- Create room: its kind, its category (a category has none) and its name. Enter in the name creates it. -->
<Sheet
	bind:open={showCreateModal}
	title={t("shell_room_create")}
	class="max-w-[400px]"
	onOpenAutoFocus={(e) => {
		e.preventDefault();
		roomNameField?.focus();
	}}
>
	<div class="flex flex-col gap-1.5">
		<label for="channelType" class={FIELD_LABEL}>{t("shell_room_type")}</label>
		<select id="channelType" bind:value={newChannelType} class="{SELECT} h-[38px]! w-full max-w-none!">
			<option value={1}>{t("shell_room_type_text")}</option>
			<option value={2}>{t("shell_room_type_voice")}</option>
			<option value={3}>{t("shell_room_type_category")}</option>
		</select>
	</div>

	{#if newChannelType !== 3}
		<div class="flex flex-col gap-1.5">
			<label for="channelCategory" class={FIELD_LABEL}>{t("shell_room_category")}</label>
			<select id="channelCategory" bind:value={newChannelCategory} class="{SELECT} h-[38px]! w-full max-w-none!">
				<option value={null}>{t("shell_room_category_none")}</option>
				{#each categories as category}
					<option value={category.id}>{category.name}</option>
				{/each}
			</select>
		</div>
	{/if}

	<div class="flex flex-col gap-1.5">
		<label for="channelName" class={FIELD_LABEL}>{t("shell_room_name")}</label>
		<div class="relative">
			<span
				class="text-duvet-ink2 pointer-events-none absolute top-1/2 left-3 grid -translate-y-1/2"
				aria-hidden="true"
			>
				{#if newChannelType === 1}
					<HashIcon size={15} />
				{:else}
					<SpeakerSimpleHighIcon size={15} />
				{/if}
			</span>
			<input
				id="channelName"
				type="text"
				bind:this={roomNameField}
				bind:value={newChannelName}
				class="{fieldClass()} pl-9"
				placeholder={t("shell_room_name_placeholder")}
				maxlength={64}
				onkeydown={(e) => e.key === "Enter" && handleCreateChannel()}
			/>
		</div>
	</div>

	{#snippet foot()}
		<span></span>
		<Button variant="quiet" onclick={() => (showCreateModal = false)}>{t("shell_cancel")}</Button>
		<Button onclick={handleCreateChannel} disabled={!newChannelName.trim() || isCreating}
			>{t("shell_room_create")}</Button
		>
	{/snippet}
</Sheet>

<!-- The room's name in the question, after its #. -->
{#snippet roomName(text: string)}<span class="text-duvet-ink font-semibold">{text}</span>{/snippet}

<!-- Delete room: asked first. While it's being deleted the question stays, and can't be dismissed. -->
<Dialog
	bind:open={
		() => !!confirmDeleteChannel,
		(v) => {
			if (!v && !isDeletingChannel) confirmDeleteChannel = null;
		}
	}
	title={t("shell_room_delete")}
	escapeKeydownBehavior={isDeletingChannel ? "ignore" : "close"}
>
	<Rich key="shell_room_delete_question" values={{ name: confirmDeleteChannel?.name ?? "" }} tags={{ b: roomName }} />
	{#snippet actions()}
		<Button variant="quiet" disabled={isDeletingChannel} onclick={() => (confirmDeleteChannel = null)}
			>{t("shell_cancel")}</Button
		>
		<Button variant="danger" disabled={isDeletingChannel} onclick={handleDeleteChannel}>{t("shell_delete")}</Button>
	{/snippet}
</Dialog>

<InviteModal bind:open={showInviteModal} channel={inviteModalChannel} spaceId={guild.id} />

{#if channelSettingsTarget && space}
	{@const settingsRoom = space.rooms.find((r) => r.id === channelSettingsTarget?.id)}
	{#if settingsRoom}
		<ChannelSettings
			bind:open={showChannelSettings}
			{space}
			room={settingsRoom}
			onDelete={() => {
				confirmDeleteChannel = channelSettingsTarget;
				showChannelSettings = false;
			}}
		/>
	{/if}
{/if}
