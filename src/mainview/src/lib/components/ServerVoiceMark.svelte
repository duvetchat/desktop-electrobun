<script lang="ts">
	import { HeadphoneOff, MicOff } from "@lucide/svelte";
	import { t } from "$lib/i18n";

	// A moderator's mute or deafen of someone in voice (MuteMembers), wherever their voice shows (the tiles, the sidebar's
	// voice people, VoiceStatus for the user's own): the glyph of a mute or a deafen on a round tint of the destructive
	// colour, so it reads apart from one they chose, with its own name.
	let {
		kind,
		size = 12,
		class: className = "",
	}: { kind: "muted" | "deafened"; size?: number; class?: string } = $props();

	const label = $derived(kind === "muted" ? t("call_server_muted") : t("call_server_deafened"));
</script>

<span
	class="bg-duvet-danger/20 text-duvet-danger inline-grid shrink-0 place-items-center rounded-full p-[3px] {className}"
	role="img"
	aria-label={label}
	title={label}
>
	{#if kind === "muted"}
		<MicOff {size} aria-hidden="true" />
	{:else}
		<HeadphoneOff {size} aria-hidden="true" />
	{/if}
</span>
