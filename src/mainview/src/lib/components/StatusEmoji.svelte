<script lang="ts">
	import { getHostURL } from "$lib/common/common";
	import { customStatusLabel, statusEmojiOf, type CustomStatus } from "$lib/custom-status";
	import { toTwemojiUrl } from "$lib/emoji";
	import { CUSTOM_EMOJI_CLASS } from "$lib/emoji-retry";
	import { t } from "$lib/i18n";
	import { emojiImageUrl } from "$lib/markdown";
	import { everyEmoji } from "$lib/stores.svelte";

	// A custom status's emoji (lib/custom-status.ts), as an image: a Unicode one as its Twemoji, as in messages; a custom
	// one the user's Spaces have from its image; any other from the API's /emojis/{id}. A custom one is retried as a
	// message's is (emoji-retry.ts), and once it gives up it shows its name, or :emoji: with none to show. It's drawn
	// beside its status's text (CustomStatus), where one with no name to show goes instead (data-emoji-hide), and after a
	// person's name (`afterName`, #845), where it stands for the whole status, which its tooltip says: there any custom one
	// goes once it's gone, as its title is no name. Nothing draws without an emoji.
	let {
		status,
		afterName = false,
		class: className = "",
	}: {
		status: CustomStatus | null | undefined;
		/** After a person's name and their tags: at the name's text size, kept while the name is cut, and the whole status
		 * in its tooltip, for which it takes the pointer that emoji images let through (app.css). */
		afterName?: boolean;
		class?: string;
	} = $props();

	const host = getHostURL();
	const shown = $derived(statusEmojiOf(status?.status_emoji, $everyEmoji));
	// The whole status after a name; an emoji of a Space the user isn't in has no name in it, so alone it says :emoji:.
	const label = $derived(afterName && status ? customStatusLabel(status, $everyEmoji) : "");
	const placed = $derived(afterName ? `size-[1em] shrink-0 pointer-events-auto ${className}`.trim() : className);
	// Whether a custom emoji goes once it's gone, rather than show its name: after a name, or, with no name to show, beside
	// its status's text.
	const goes = $derived(afterName || (shown?.kind === "elsewhere" && !!status?.status_text));
</script>

{#if shown?.kind === "unicode"}
	<img
		src={toTwemojiUrl(shown.emoji)}
		alt={shown.emoji}
		title={label || undefined}
		class="emoji-img {placed}"
		draggable="false"
	/>
{:else if shown?.kind === "known"}
	<img
		src="{host}/attachments/{shown.attachmentId}"
		alt=":{shown.name}:"
		title={label || `:${shown.name}:`}
		data-emoji-hide={goes ? "" : undefined}
		class="emoji-img {placed} object-contain {CUSTOM_EMOJI_CLASS}"
		draggable="false"
	/>
{:else if shown?.kind === "elsewhere"}
	<!-- Its own element for each emoji: one that's gone is taken out of the page, and the next is a new one. -->
	{#key shown.id}
		<img
			src={emojiImageUrl(shown.id)}
			alt=":{t('chat_emoji_unknown')}:"
			title={label || `:${t("chat_emoji_unknown")}:`}
			data-emoji-hide={goes ? "" : undefined}
			data-emoji-unnamed={goes ? undefined : ""}
			class="emoji-img {placed} object-contain {CUSTOM_EMOJI_CLASS}"
			draggable="false"
		/>
	{/key}
{/if}
