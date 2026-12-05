<script lang="ts">
	import type { Snippet } from "svelte";

	// A key cap: a shortcut's key or keys, as the app writes them ("⌘K", "Ctrl K"). Its edge is a 1 px bottom border,
	// and 1 px of padding over the text keeps the text centred in the 18 px.
	let { class: className = "", children }: { class?: string; children: Snippet } = $props();
</script>

<kbd
	class="bg-duvet-kbd text-duvet-ink2 border-duvet-line inline-flex h-[18px] items-center rounded-[5px] border-b px-[5px] pt-px text-[10.5px] leading-none font-medium tracking-[0.02em] whitespace-nowrap {className}"
>
	{@render children()}
</kbd>
