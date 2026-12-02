<script lang="ts">
	import {
		AppWindow as AppWindowIcon,
		Columns2 as ColumnsIcon,
		Pin as PinIcon,
		PinOff as PinOffIcon,
	} from "@lucide/svelte";
	import { t } from "$lib/i18n";
	import { navPrefs, togglePinnedChat } from "$lib/nav-prefs.svelte";
	import { keysFor, SHELL_KEYS, type OpenHow } from "$lib/shell-layout";
	import NotificationSubmenu from "$lib/components/NotificationSubmenu.svelte";
	import MenuItem from "$lib/components/ui/MenuItem.svelte";
	import MenuSeparator from "$lib/components/ui/MenuSeparator.svelte";
	import { MENU_PANEL, menuItemClass } from "$lib/components/ui/recipes";

	// A direct message's or a group's menu, on its row in the sidebar's chats and on a recent chat of an empty pane (#753):
	// it opens it in a new tab or beside, pins it to the top or takes the pin off (#416), and chooses its notifications.
	let {
		conversationId,
		onOpen,
		mac = undefined,
	}: {
		conversationId: string;
		onOpen: (how: OpenHow) => void;
		/** Whose keys the items' hints name, where a ⌘- or Ctrl-click and an ⌥-click open it so: none without. */
		mac?: boolean;
	} = $props();

	const pinned = $derived(navPrefs.pinnedChats.includes(conversationId));
</script>

<MenuItem
	icon={AppWindowIcon}
	keys={mac === undefined ? undefined : keysFor(mac, SHELL_KEYS.openInTab)}
	onSelect={() => onOpen("tab")}>{t("shell_open_in_new_tab")}</MenuItem
>
<MenuItem
	icon={ColumnsIcon}
	keys={mac === undefined ? undefined : keysFor(mac, SHELL_KEYS.openBeside)}
	onSelect={() => onOpen("beside")}>{t("shell_open_beside")}</MenuItem
>
<MenuSeparator />
<MenuItem icon={pinned ? PinOffIcon : PinIcon} onSelect={() => togglePinnedChat(conversationId)}
	>{pinned ? t("shell_unpin") : t("shell_pin_to_top")}</MenuItem
>
<NotificationSubmenu targetId={conversationId} target={2} itemClass={menuItemClass()} contentClass={MENU_PANEL} />
