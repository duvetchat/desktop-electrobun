<script lang="ts">
	import { Columns2 as ColumnsIcon } from "@lucide/svelte";
	import { openChatMenu } from "$lib/context-menus";
	import { t } from "$lib/i18n";
	import type { OpenChats } from "$lib/nav";
	import { tabTitle } from "$lib/pane";
	import { conversations, currentUser } from "$lib/stores.svelte";
	import type { Tab } from "$lib/types";
	import MenuItem from "$lib/components/ui/MenuItem.svelte";
	import MenuSeparator from "$lib/components/ui/MenuSeparator.svelte";
	import MenuSub from "$lib/components/ui/MenuSub.svelte";

	// An open chat's menu, in the spaces column's list of the open chats and on the folded edge (#753): its tab's, as the
	// title bar's strip has it (TabBar.svelte), but what would do nothing (lib/context-menus.ts: openChatMenu).
	let { tab, chats }: { tab: Tab; chats: OpenChats } = $props();

	const menu = $derived(openChatMenu(chats.tabs, tab.channelId, chats.onSeparate !== null));
</script>

{#if menu.separate}
	<MenuItem onSelect={() => chats.onSeparate?.()}>{t("shell_separate_split")}</MenuItem>
{:else if menu.splitWith.length > 0}
	<MenuSub label={t("shell_split_with")} icon={ColumnsIcon}>
		{#each menu.splitWith as other (other.channelId)}
			<MenuItem onSelect={() => chats.onSplitWith(tab.channelId, other.channelId)}>
				{tabTitle(other, $conversations, $currentUser?.id)}
			</MenuItem>
		{/each}
	</MenuSub>
{/if}
<MenuItem
	onSelect={() => {
		chats.onActivate(tab.channelId);
		chats.onSplitWithChat();
	}}>{t("shell_split_with_chat")}</MenuItem
>
<MenuSeparator />
<MenuItem onSelect={() => chats.onClose([tab.channelId])}>{t("shell_close_tab")}</MenuItem>
{#if menu.others.length > 0}
	<MenuItem onSelect={() => chats.onClose(menu.others)}>{t("shell_close_other_tabs")}</MenuItem>
{/if}
{#if menu.left.length > 0}
	<MenuItem onSelect={() => chats.onClose(menu.left)}>{t("shell_close_tabs_left")}</MenuItem>
{/if}
{#if menu.right.length > 0}
	<MenuItem onSelect={() => chats.onClose(menu.right)}>{t("shell_close_tabs_right")}</MenuItem>
{/if}
<MenuSeparator />
<MenuItem onSelect={() => chats.onClose(chats.tabs.map((open) => open.channelId))}>{t("shell_close_all_tabs")}</MenuItem
>
