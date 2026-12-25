<script lang="ts">
	import {
		AppWindow as AppWindowIcon,
		ArrowUpRight as SpaceIcon,
		Columns2 as ColumnsIcon,
		Copy as CopyIcon,
		ExternalLink as OpenIcon,
		Hash as HashIcon,
		Link as LinkIcon,
	} from "@lucide/svelte";
	import FavouriteItem from "$lib/components/FavouriteItem.svelte";
	import MemberMenu from "$lib/components/MemberMenu.svelte";
	import type MentionProfile from "$lib/components/MentionProfile.svelte";
	import NotificationSubmenu from "$lib/components/NotificationSubmenu.svelte";
	import MenuItem from "$lib/components/ui/MenuItem.svelte";
	import MenuSeparator from "$lib/components/ui/MenuSeparator.svelte";
	import { MENU_PANEL, menuItemClass } from "$lib/components/ui/recipes";
	import { emojiOf, viewableRoom, type MessagePart, type PartElement } from "$lib/context-menus";
	import { t } from "$lib/i18n";
	import { personOf, type MenuPerson } from "$lib/member-menu";
	import { notificationLevels, spaceLevel } from "$lib/notification-levels";
	import type { OpenHow } from "$lib/shell-layout";
	import { gatewaySpaces, openDuvetLink, openPlaceRequest, spaceEmojis } from "$lib/stores.svelte";
	import type { GatewaySpace, MemberOnSidebar } from "$lib/types";
	import { duvetLinkUrl } from "$lib/urls";

	// The menu of a part of a message's text (#445), which what shows the messages picks under the right-click
	// (lib/context-menus.ts: menuPart) and draws inside its own menu: a member's mention, their member menu; a room's, the
	// room's menu as the spaces column has it; one of Duvet's own links, Open and Copy link; a custom emoji, Copy, Add
	// to favourites or Remove from favourites (#749) and its Space; a code block, Copy code.
	let {
		part,
		members,
		space = null,
		conversationId = null,
		profiles = undefined,
		onMention = undefined,
	}: {
		part: MessagePart;
		/** The members of the room's Space or of the conversation, as the messages around the part know them. */
		members: MemberOnSidebar[];
		space?: GatewaySpace | null;
		conversationId?: string | null;
		/** What shows a mention's profile beside its chip, for a member it knows: the list's, once it's mounted. */
		profiles?: () => MentionProfile | undefined;
		/** Mentions a member in the chat's message box. */
		onMention?: (userId: string) => void;
	} = $props();

	const copy = (text: string) => void navigator.clipboard.writeText(text).catch(console.error);
	const open = (spaceId: string, how: OpenHow, roomId?: string) =>
		openPlaceRequest.set({ id: crypto.randomUUID(), spaceId, roomId, how });

	// A mention's member: as the list has them, or (someone it doesn't) by the name the chip shows.
	function personAt(userId: string, chip: PartElement): MenuPerson {
		const member = members.find((m) => m.id === userId);
		if (member) return personOf(member, space);
		const shown = chip instanceof HTMLElement ? (chip.textContent ?? "") : "";
		return { id: userId, memberId: "", name: shown.replace(/^@/, ""), isBot: false, flags: null };
	}
</script>

{#if part.kind === "member"}
	{@const { userId, chip } = part}
	<MemberMenu
		person={personAt(userId, chip)}
		{space}
		{conversationId}
		{onMention}
		onProfile={profiles?.()?.knows(userId) && chip instanceof HTMLElement
			? () => profiles?.()?.show(chip, userId)
			: undefined}
	/>
{:else if part.kind === "room"}
	{@const found = viewableRoom($gatewaySpaces, part.roomId)}
	{#if found}
		{@const { space: roomSpace, room } = found}
		<MenuItem icon={HashIcon} onSelect={() => open(roomSpace.id, "here", room.id)}>{t("shell_open_room")}</MenuItem>
		<MenuItem icon={AppWindowIcon} onSelect={() => open(roomSpace.id, "tab", room.id)}
			>{t("shell_open_in_new_tab")}</MenuItem
		>
		<MenuItem icon={ColumnsIcon} onSelect={() => open(roomSpace.id, "beside", room.id)}
			>{t("shell_open_beside")}</MenuItem
		>
		<MenuSeparator />
		<MenuItem icon={CopyIcon} onSelect={() => copy(room.id)}>{t("shell_room_copy_id")}</MenuItem>
		<!-- Only text rooms hold messages to notify of; their default is their Space's level. -->
		{#if room.type === 1}
			<NotificationSubmenu
				targetId={room.id}
				target={1}
				inherited={spaceLevel($notificationLevels, roomSpace.id, roomSpace.default_notifications)}
				itemClass={menuItemClass()}
				contentClass={MENU_PANEL}
			/>
		{/if}
	{/if}
{:else if part.kind === "link"}
	{@const link = part.link}
	<MenuItem icon={OpenIcon} onSelect={() => openDuvetLink(link)}>{t("shell_menu_open")}</MenuItem>
	<MenuItem icon={LinkIcon} onSelect={() => copy(duvetLinkUrl(link))}>{t("shell_menu_copy_link")}</MenuItem>
{:else if part.kind === "emoji"}
	{@const emoji = emojiOf(part, $spaceEmojis)}
	{@const from = emoji.spaceId ? $gatewaySpaces.find((s) => s.id === emoji.spaceId) : undefined}
	<MenuItem icon={CopyIcon} onSelect={() => copy(emoji.text)}>{t("shell_menu_copy")}</MenuItem>
	{#if emoji.id}
		<FavouriteItem favourite={{ kind: 1, target: emoji.id }} usable={emoji.spaceId !== null} />
	{/if}
	{#if from}
		<MenuItem icon={SpaceIcon} onSelect={() => open(from.id, "here")}>
			{t("shell_menu_open_space", { name: from.name })}
		</MenuItem>
	{/if}
{:else}
	{@const code = part.code}
	<MenuItem icon={CopyIcon} onSelect={() => copy(code)}>{t("chat_code_copy")}</MenuItem>
{/if}
