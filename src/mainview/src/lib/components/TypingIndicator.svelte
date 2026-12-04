<script lang="ts">
	import { Mic as MicIcon } from "@lucide/svelte";
	import { typingUsers, currentUser } from "$lib/stores.svelte";
	import GhostMark from "$lib/components/GhostMark.svelte";
	import { recordingPhrase, TYPING_TIMEOUT, typingPhrase, typingSentence } from "$lib/typing";

	let { channelId }: { channelId: string } = $props();

	let now = $state(Date.now());

	$effect(() => {
		const timer = setInterval(() => {
			now = Date.now();
		}, 1000);
		return () => clearInterval(timer);
	});

	const active = $derived(
		($typingUsers[channelId] ?? [])
			.filter((u) => now - u.timestamp < TYPING_TIMEOUT)
			.filter((u) => u.user_id !== $currentUser?.id),
	);
	// Those typing, and those recording a voice message.
	const typers = $derived(active.filter((u) => !u.recording));
	const recorders = $derived(active.filter((u) => u.recording));
</script>

<!-- What a screen reader hears: the sentence, once, in a line that is there before anyone types, so that it is read as
     it changes (mobile's Semantics(liveRegion)). The strip says the same to the eye, and is hidden from it. -->
<span class="sr-only" role="status">{typingSentence(active) ?? ""}</span>
<!-- The strip under the message box (#769), the last thing in Chat's bar and as wide as the box. It has no surface,
     border or fill of its own: it is the bar's ground, with words on it while someone types, and nothing at all while
     nobody does. Its 20 px are kept either way, so neither the box nor the list moves as it fills and empties; they
     are the room under the box's field, as much as the sidebar keeps under the profile row (SpaceNav), so the two
     stay level. As on mobile (bubble.dart's _TypingLine): the Duvet ghost, its violet typing dots, then who's typing;
     nobody's picture. -->
<div class="text-duvet-ink2 flex h-5 shrink-0 items-center gap-1.5 px-1.5 text-xs" data-typing-strip aria-hidden="true">
	{#if active.length > 0}
		<GhostMark size={16} class="shrink-0" />
		{#if typers.length > 0}
			<!-- Mobile's TypingDots: each dot is at its brightest a third of the loop after the one before it. Under
			     reduced motion they stay as they are styled, one bright and two fainter. -->
			<div class="mr-0.5 flex shrink-0 items-center gap-1" data-typing-dots>
				<span class="animate-ghost-dot bg-duvet-chosen-ink block size-1.5 rounded-full"></span>
				<span
					class="animate-ghost-dot bg-duvet-chosen-ink block size-1.5 rounded-full opacity-60 [animation-delay:-0.8s]"
				></span>
				<span
					class="animate-ghost-dot bg-duvet-chosen-ink block size-1.5 rounded-full opacity-35 [animation-delay:-0.4s]"
				></span>
			</div>
			<span class="min-w-0 truncate">{typingPhrase(typers)}</span>
		{/if}
		{#if recorders.length > 0}
			<span class="min-w-0 truncate {typers.length > 0 ? 'ml-1.5' : ''}">{recordingPhrase(recorders)}</span>
			<MicIcon class="text-duvet-call-red animate-rec-pulse size-3 shrink-0" aria-hidden="true" />
		{/if}
	{/if}
</div>
