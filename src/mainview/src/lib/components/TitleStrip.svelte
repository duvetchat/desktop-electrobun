<script lang="ts">
	import { onMount, type ComponentProps } from "svelte";
	import {
		Download as DownloadIcon,
		PanelLeft as PanelLeftIcon,
		PanelTop as PanelTopIcon,
		Plus as PlusIcon,
		RotateCw as RotateCwIcon,
	} from "@lucide/svelte";
	import { restarting, takeUpdate, updateOffer, watchUpdates } from "$lib/app-update";
	import { t } from "$lib/i18n";
	import { currentShell } from "$lib/platform";
	import DragRegion from "$lib/components/DragRegion.svelte";
	import TabBar from "$lib/components/TabBar.svelte";
	import WindowControls from "$lib/components/WindowControls.svelte";
	import IconButton from "$lib/components/ui/IconButton.svelte";
	import Tooltip from "$lib/components/ui/Tooltip.svelte";

	// The main column's half of the window's title line (#357, S-01, S-02): the tabs, the New tab button, then empty
	// room that drags the window, and at the end Windows' or Linux's own controls. The sidebar's header is the other
	// half. While the sidebar isn't docked the strip starts at the window's edge instead: it then leads with the corner
	// macOS's traffic lights keep, and the button that shows the sidebar again. While the tabs are hidden (#777), the
	// strip has neither them nor New tab, but the button that shows them again.
	let {
		lead = false,
		onShowSidebar = null,
		sidebarKeys = undefined,
		tabBar = null,
		onShowTabs = null,
		tabsKeys = undefined,
		onNewTab,
		newTabKeys = undefined,
		class: className = "",
	}: {
		/** The sidebar isn't docked: the strip is the whole window's title line. */
		lead?: boolean;
		/** Docks the sidebar again; null where the user chose a sidebar that hides by itself. */
		onShowSidebar?: (() => void) | null;
		sidebarKeys?: string;
		/** The focused pane's tabs; null when the open chats are listed in the sidebar instead, or hidden. */
		tabBar?: ComponentProps<typeof TabBar> | null;
		/** Shows the tabs again; null unless they're hidden. */
		onShowTabs?: (() => void) | null;
		tabsKeys?: string;
		onNewTab: () => void;
		newTabKeys?: string;
		class?: string;
	} = $props();

	const shell = currentShell();
	// Windows' buttons touch the window's edge.
	const flushEnd = shell.chrome === "windows";

	// A newer version Bun downloaded and verified (#456, lib/app-update.ts): the strip offers to restart into it, or to
	// download it where Bun can't apply it.
	onMount(() => void watchUpdates());
</script>

<div
	class="bg-duvet-bg text-duvet-ink relative z-[6] flex h-[52px] min-w-0 items-center gap-1.5 {lead
		? ''
		: 'pl-2.5'} {flushEnd ? '' : 'pr-2.5'} {className}"
	data-title-line
>
	{#if lead}
		<WindowControls side="start" />
		{#if shell.chrome !== "mac"}<span class="w-1 shrink-0"></span>{/if}
		{#if onShowSidebar}
			<Tooltip text={t("shell_show_sidebar")} keys={sidebarKeys}>
				{#snippet trigger(props)}
					<IconButton {...props} label={t("shell_show_sidebar")} class="titlebar-actions" onclick={onShowSidebar}>
						<PanelLeftIcon size={16} />
					</IconButton>
				{/snippet}
			</Tooltip>
		{/if}
	{/if}
	{#if onShowTabs}
		<Tooltip text={t("shell_show_tabs")} keys={tabsKeys}>
			{#snippet trigger(props)}
				<IconButton {...props} label={t("shell_show_tabs")} class="titlebar-actions" onclick={onShowTabs}>
					<PanelTopIcon size={16} />
				</IconButton>
			{/snippet}
		</Tooltip>
	{:else}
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
	{/if}
	<DragRegion class="h-full flex-1" />
	{#if $updateOffer}
		<button
			type="button"
			class="titlebar-actions bg-duvet-accent text-duvet-on-accent shadow-duvet-raised flex h-7 shrink-0 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium disabled:opacity-60"
			title={$updateOffer.how === "download"
				? t("shell_update_download_title", { version: String($updateOffer.version) })
				: t("shell_update_ready_title", { version: String($updateOffer.version) })}
			disabled={$restarting}
			onclick={() => void takeUpdate()}
		>
			{#if $updateOffer.how === "download"}
				<DownloadIcon size={13} aria-hidden="true" />
				{t("shell_update_download")}
			{:else}
				<RotateCwIcon size={13} aria-hidden="true" />
				{$restarting ? t("shell_update_restarting") : t("shell_update_restart")}
			{/if}
		</button>
	{/if}
	<WindowControls side="end" />
</div>
