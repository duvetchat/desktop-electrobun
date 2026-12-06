<script lang="ts">
	import StatusEmoji from "$lib/components/StatusEmoji.svelte";
	import { renderEmoji } from "$lib/emoji";

	// A user's custom status (lib/custom-status.ts): its emoji (StatusEmoji), then its text, inline, so the caller's class
	// cuts it to one line (truncate) or lets it wrap. The text's emojis draw as Twemoji, as in messages. A custom emoji
	// with no name to show that's gone (emoji-retry.ts) goes beside a text, and a status that is that emoji alone reads
	// :emoji:, as a message does, rather than an empty line. Nothing draws without a status.
	let {
		text = null,
		emoji = null,
		class: className = "",
	}: { text?: string | null; emoji?: string | null; class?: string } = $props();

	// The text's own emojis, escaped as any text drawn so.
	const html = $derived(text ? renderEmoji(text) : "");
</script>

{#if emoji || text}
	<span class={className}>
		<StatusEmoji status={{ status_text: text, status_emoji: emoji }} class="mr-1" />{@html html}
	</span>
{/if}
