<script lang="ts">
	import { PanelLeft as PanelLeftIcon, PanelTop as PanelTopIcon } from "@lucide/svelte";
	import { t } from "$lib/i18n";
	import { currentShell } from "$lib/platform";
	import UpdateOffer from "$lib/components/UpdateOffer.svelte";
	import WindowControls from "$lib/components/WindowControls.svelte";
	import IconButton from "$lib/components/ui/IconButton.svelte";
	import Tooltip from "$lib/components/ui/Tooltip.svelte";

	// A corner of the window's title line (#357, #834). Its start: while the sidebar isn't docked, the corner macOS's
	// traffic lights keep and the button that shows the sidebar again; then, while the tabs are hidden, the one that
	// shows them. Its end: Restart to update, then Windows' or Linux's own buttons. The title line holds them
	// (TitleStrip.svelte), or, while the tabs are hidden, the bars that take its place at the window's top: a pane's, the
	// Friends view's. Each corner keeps its own room from the window's edge, so the bar that holds one drops its own.
	let {
		side,
		lead = false,
		onShowSidebar = null,
		sidebarKeys = undefined,
		onShowTabs = null,
		tabsKeys = undefined,
	}: {
		side: "start" | "end";
		/** The sidebar isn't docked: the corner is the window's. */
		lead?: boolean;
		/** Docks the sidebar again; null where the user chose a sidebar that hides by itself. */
		onShowSidebar?: (() => void) | null;
		sidebarKeys?: string;
		/** Shows the tabs again; null unless they're hidden. */
		onShowTabs?: (() => void) | null;
		tabsKeys?: string;
	} = $props();

	const shell = currentShell();
</script>

{#if side === "start"}
	<div class="flex h-full shrink-0 items-center gap-1.5 {lead ? '' : 'pl-2.5'}">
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
		{/if}
	</div>
{:else}
	<!-- Windows' buttons touch the window's edge. -->
	<div class="flex h-full shrink-0 items-center gap-1.5 {shell.chrome === 'windows' ? '' : 'pr-2.5'}">
		<UpdateOffer />
		<WindowControls side="end" />
	</div>
{/if}
