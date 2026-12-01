<script lang="ts">
	import { getHostURL } from "$lib/common/common";
	import { statusEmojiOf } from "$lib/custom-status";
	import { renderEmoji, toTwemojiUrl } from "$lib/emoji";
	import { CUSTOM_EMOJI_CLASS } from "$lib/emoji-retry";
	import { t } from "$lib/i18n";
	import { emojiImageUrl } from "$lib/markdown";
	import { everyEmoji } from "$lib/stores.svelte";

	// A user's custom status beside their name (lib/custom-status.ts): its emoji, then its text, inline, so the caller's
	// class cuts it to one line (truncate) or lets it wrap. A Unicode emoji draws as its Twemoji, as in messages, and so
	// do the text's; a custom one the user's Spaces have as its image; any other from the API's /emojis/{id}. Once that's
	// gone (emoji-retry.ts), it goes beside a text (data-emoji-hide), and a status that is the emoji alone reads :emoji:,
	// as a message does, rather than an empty line. Nothing draws without a status.
	// A row of people (the members' list, the chats, the user's own row) draws the two apart (`part`): the emoji at the
	// right of the person's name, a step from it, and the text on the line under. The emoji alone has no text to stand
	// in for, so once it's gone it goes.
	let {
		text: wholeText = null,
		emoji: wholeEmoji = null,
		part = "all",
		class: className = "",
	}: {
		text?: string | null;
		emoji?: string | null;
		/** What of the status to draw: all of it, or its emoji or its text alone. */
		part?: "all" | "emoji" | "text";
		class?: string;
	} = $props();

	const host = getHostURL();
	const text = $derived(part === "emoji" ? null : wholeText);
	const emoji = $derived(part === "text" ? null : wholeEmoji);
	const shown = $derived(statusEmojiOf(emoji, $everyEmoji));
	// The text's own emojis, escaped as any text drawn so.
	const html = $derived(text ? renderEmoji(text) : "");
	// The room between the emoji and the text after it: none when the emoji stands alone beside a name.
	const gap = $derived(part === "emoji" ? "" : " mr-1");
</script>

{#if shown || text}
	<span class={className}>
		{#if shown?.kind === "unicode"}
			<img src={toTwemojiUrl(shown.emoji)} alt={shown.emoji} class="emoji-img{gap}" draggable="false" />
		{:else if shown?.kind === "known"}
			<!-- Retried as a message's is (emoji-retry.ts), and named once it gives up. -->
			<img
				src="{host}/attachments/{shown.attachmentId}"
				alt=":{shown.name}:"
				title=":{shown.name}:"
				data-emoji-hide={part === "emoji" ? "" : undefined}
				class="emoji-img{gap} object-contain {CUSTOM_EMOJI_CLASS}"
				draggable="false"
			/>
		{:else if shown?.kind === "elsewhere"}
			<!-- Its own element for each emoji: one that's gone is taken out of the page, and the next is a new one. -->
			{#key shown.id}
				<img
					src={emojiImageUrl(shown.id)}
					alt=":{t('chat_emoji_unknown')}:"
					title=":{t('chat_emoji_unknown')}:"
					data-emoji-hide={text || part === "emoji" ? "" : undefined}
					data-emoji-unnamed={text || part === "emoji" ? undefined : ""}
					class="emoji-img{gap} object-contain {CUSTOM_EMOJI_CLASS}"
					draggable="false"
				/>
			{/key}
		{/if}{@html html}
	</span>
{/if}
