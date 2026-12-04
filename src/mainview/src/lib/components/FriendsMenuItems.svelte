<script lang="ts">
	import { SquarePen as SquarePenIcon, UserPlus as UserPlusIcon, Users as UsersIcon } from "@lucide/svelte";
	import { t } from "$lib/i18n";
	import MenuItem from "$lib/components/ui/MenuItem.svelte";

	// Friends' menu, on its row in the spaces column and its button on the folded edge (#753): Open, as their click does,
	// the Friends page's own Add friend, and New chat, the new group dialog, which the sidebar's Create chooser opens as
	// its Group (#771).
	let {
		onOpen,
		onAddFriend = undefined,
		onNewChat = undefined,
	}: { onOpen: () => void; onAddFriend?: () => void; onNewChat?: () => void } = $props();
</script>

<MenuItem icon={UsersIcon} onSelect={onOpen}>{t("shell_menu_open")}</MenuItem>
{#if onAddFriend}
	<MenuItem icon={UserPlusIcon} onSelect={onAddFriend}>{t("people_friends_add")}</MenuItem>
{/if}
{#if onNewChat}
	<MenuItem icon={SquarePenIcon} onSelect={onNewChat}>{t("shell_new_chat")}</MenuItem>
{/if}
