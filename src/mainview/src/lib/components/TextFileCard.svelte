<script lang="ts">
	import { FileText as FileIcon, ShieldAlert } from "@lucide/svelte";
	import type { Snippet } from "svelte";
	import { MESSAGE_CARD_ACTION } from "$lib/message-styles";

	// A text file's card in a message: a press on it opens its preview, and the button at its end (`download`) downloads
	// it, as another file's whole card does.
	let {
		name,
		detail,
		label,
		onOpen,
		disabled = false,
		failed = false,
		percent = null,
		download,
	}: {
		name: string;
		/** Under its name: its size and kind, how far it is, or why it isn't shown. */
		detail: string;
		/** What the press does, for a screen reader. */
		label: string;
		onOpen: () => void;
		disabled?: boolean;
		failed?: boolean;
		/** How much of it is down, while it comes. */
		percent?: number | null;
		download?: Snippet;
	} = $props();
</script>

<div class="{MESSAGE_CARD_ACTION} text-duvet-ink relative flex w-[300px] max-w-full items-center">
	<button
		type="button"
		class="rounded-card flex min-w-0 flex-1 items-center gap-2.5 p-2.5 text-left focus-visible:-outline-offset-2"
		aria-label={label}
		onclick={onOpen}
		{disabled}
	>
		<span class="bg-duvet-secondary-fill text-duvet-accent-text rounded-row grid size-10 shrink-0 place-items-center">
			{#if failed}<ShieldAlert size={20} />{:else}<FileIcon size={20} />{/if}
		</span>
		<span class="flex min-w-0 flex-1 flex-col gap-0.5">
			<span class="truncate text-[13.5px] leading-tight font-semibold">{name}</span>
			<span class="text-duvet-ink2 text-[11.5px] leading-tight tabular-nums">{detail}</span>
		</span>
	</button>
	{#if download}<span class="mr-1.5 shrink-0">{@render download()}</span>{/if}
	{#if percent !== null}
		<span class="bg-duvet-ink/10 absolute inset-x-3 bottom-1.5 h-1 overflow-hidden rounded-full" aria-hidden="true">
			<span class="bg-duvet-accent block h-full rounded-full" style="width: {percent}%"></span>
		</span>
	{/if}
</div>
