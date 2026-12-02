<script lang="ts">
	import {
		CheckCheck as CheckCheckIcon,
		LogOut as LogOutIcon,
		Pin as PinIcon,
		PinOff as PinOffIcon,
		Plus as PlusIcon,
		Settings as GearSixIcon,
	} from "@lucide/svelte";
	import { ackRoom } from "$lib/api/messages";
	import { leaveSpace } from "$lib/api/spaces";
	import { spaceMenu } from "$lib/context-menus";
	import { t } from "$lib/i18n";
	import { newestKnownIn } from "$lib/jumps";
	import { spaceReadAll } from "$lib/nav";
	import { navPrefs, togglePinned } from "$lib/nav-prefs.svelte";
	import { confirmAction } from "$lib/stores/confirm.svelte";
	import {
		currentUser,
		gatewaySpaces,
		lastReadRooms,
		mentionCounts,
		spaceDialogRequest,
		unreadChannels,
	} from "$lib/stores.svelte";
	import type { Guild } from "$lib/types";
	import NotificationSubmenu from "$lib/components/NotificationSubmenu.svelte";
	import MenuItem from "$lib/components/ui/MenuItem.svelte";
	import MenuSeparator from "$lib/components/ui/MenuSeparator.svelte";
	import { MENU_PANEL, menuItemClass } from "$lib/components/ui/recipes";

	// A Space's menu: from its row's … and a right-click on its row in the spaces column, and from its icon on the folded
	// edge (#753). Pin to top or Unpin, its settings, Create room, Mark all as read, its Notifications and Leave Space
	// (lib/context-menus.ts: spaceMenu). Its settings and Create room belong to its tree in the column, which opens for
	// them wherever the Space is (spaceDialogRequest).
	let { guild }: { guild: Guild } = $props();

	const space = $derived($gatewaySpaces.find((s) => s.id === guild.id));
	const menu = $derived(spaceMenu(space, $currentUser?.id));
	const pinned = $derived(navPrefs.pinned.includes(guild.id));

	const ask = (dialog: "settings" | "create-room") =>
		spaceDialogRequest.set({ id: crypto.randomUUID(), spaceId: guild.id, dialog });

	function handleLeave() {
		void confirmAction(
			t("shell_space_leave_question", { name: guild.name }),
			t("shell_space_leave"),
			() => leaveSpace(guild.id),
			t("shell_space_leave_busy"),
		);
	}

	// Every room of the space with news read, up to the newest message known there (spaceReadAll).
	function markAllRead() {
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
</script>

<MenuItem icon={pinned ? PinOffIcon : PinIcon} onSelect={() => togglePinned(guild.id)}>
	{pinned ? t("shell_unpin") : t("shell_pin_to_top")}
</MenuItem>
<MenuItem icon={GearSixIcon} onSelect={() => ask("settings")}>{t("shell_space_settings")}</MenuItem>
{#if menu.createRoom}
	<MenuItem icon={PlusIcon} onSelect={() => ask("create-room")}>{t("shell_room_create")}</MenuItem>
{/if}
<MenuItem icon={CheckCheckIcon} onSelect={markAllRead}>{t("shell_mark_all_read")}</MenuItem>
<!-- What the Space's Default notifies: its owner's choice, only mentions until they make one. -->
<NotificationSubmenu
	targetId={guild.id}
	target={0}
	inherited={space?.default_notifications ?? 1}
	itemClass={menuItemClass()}
	contentClass={MENU_PANEL}
/>
{#if menu.leave}
	<MenuSeparator />
	<MenuItem icon={LogOutIcon} danger onSelect={handleLeave}>{t("shell_space_leave_item")}</MenuItem>
{/if}
