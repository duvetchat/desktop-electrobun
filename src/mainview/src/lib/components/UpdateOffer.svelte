<script lang="ts">
	import { onMount } from "svelte";
	import { Download as DownloadIcon, RotateCw as RotateCwIcon } from "@lucide/svelte";
	import { restarting, takeUpdate, updateOffer, watchUpdates } from "$lib/app-update";
	import { t } from "$lib/i18n";

	// A newer version Bun downloaded and verified (#456, lib/app-update.ts): the title line's end offers to restart into
	// it, or to download it where Bun can't apply it. Wherever the line's end is (TitleCorner.svelte), it starts the
	// watch, which runs once whatever starts it.
	onMount(() => void watchUpdates());
</script>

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
