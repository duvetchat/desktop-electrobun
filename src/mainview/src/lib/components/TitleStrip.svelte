<script lang="ts">
	import type { ComponentProps } from "svelte";
	import { Plus as PlusIcon } from "@lucide/svelte";
	import { t } from "$lib/i18n";
	import DragRegion from "$lib/components/DragRegion.svelte";
	import TabBar from "$lib/components/TabBar.svelte";
	import TitleCorner from "$lib/components/TitleCorner.svelte";
	import IconButton from "$lib/components/ui/IconButton.svelte";
	import Tooltip from "$lib/components/ui/Tooltip.svelte";

	// The main column's half of the window's title line (#357, S-01, S-02): the tabs, the New tab button, then empty
	// room that drags the window, and at the end Windows' or Linux's own controls. The sidebar's header is the other
	// half. While the sidebar isn't docked the strip starts at the window's edge instead: it then leads with the corner
	// macOS's traffic lights keep, and the button that shows the sidebar again (TitleCorner.svelte). While the tabs are
	// hidden (#777), there's no strip (#834): the chat's own bar takes the line's place, with its corners.
	let {
		lead = false,
		onShowSidebar = null,
		sidebarKeys = undefined,
		tabBar = null,
		onNewTab,
		newTabKeys = undefined,
		class: className = "",
	}: {
		/** The sidebar isn't docked: the strip is the whole window's title line. */
		lead?: boolean;
		/** Docks the sidebar again; null where the user chose a sidebar that hides by itself. */
		onShowSidebar?: (() => void) | null;
		sidebarKeys?: string;
		/** The focused pane's tabs; null when the open chats are listed in the sidebar instead. */
		tabBar?: ComponentProps<typeof TabBar> | null;
		onNewTab: () => void;
		newTabKeys?: string;
		class?: string;
	} = $props();
</script>

<div
	class="bg-duvet-bg text-duvet-ink relative z-[6] flex h-[52px] min-w-0 items-center gap-1.5 {lead
		? ''
		: 'pl-2.5'} {className}"
	data-title-line
>
	{#if lead}
		<TitleCorner side="start" lead {onShowSidebar} {sidebarKeys} />
	{/if}
	{#if tabBar}
		<TabBar {...tabBar} />
	{/if}
	<Tooltip text={t("shell_new_tab")} keys={newTabKeys}>
		{#snippet trigger(props)}
			<IconButton {...props} label={t("shell_new_tab")} class="titlebar-actions" onclick={onNewTab}>
				<PlusIcon size={15} />
			</IconButton>
		{/snippet}
	</Tooltip>
	<DragRegion class="h-full flex-1" />
	<TitleCorner side="end" />
</div>
