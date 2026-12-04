<script lang="ts">
	import { PictureInPicture2 } from "@lucide/svelte";
	import { get } from "svelte/store";
	import MediaPanel from "$lib/components/MediaPanel.svelte";
	import Button from "$lib/components/ui/Button.svelte";
	import IconButton from "$lib/components/ui/IconButton.svelte";
	import Tooltip from "$lib/components/ui/Tooltip.svelte";
	import { t } from "$lib/i18n";
	import { mediaPopOut, popOutMedia, putBackMedia, showMediaWindow } from "$lib/media-popout.svelte";
	import { currentShell } from "$lib/platform";
	import { voiceKeyLabels } from "$lib/voice-keys";
	import { canSpeakInVoice, liveMedia, liveMediaActions } from "$lib/media-source";
	import { isMuted } from "$lib/stores.svelte";
	import { sendVoiceSync } from "$lib/voice";

	// The media controls at the foot of the sidebar, above the profile row (#357, BRIEF.md "Media controls"): out of
	// voice one row (the microphone with its picker, deafen, noise suppression); in a voice room or a call, the call
	// panel (where the user is, the ping on hover, the camera, the screen share and Disconnect). MediaPanel draws them
	// from the stores' state (lib/media-source.ts). It was part of UserStatusBar until the redesign.
	//
	// In the desktop app the block can pop out into a window of its own (lib/media-popout.svelte.ts); while it is out,
	// a slim row stands here in its place. The web has neither: `mediaPopOut.available` is the desktop app's alone.

	const media = $derived($liveMedia);
	const actions = liveMediaActions;
	// The mute and deafen shortcuts show where they work: the desktop app.
	const keys = $derived(mediaPopOut.available ? voiceKeyLabels(currentShell().os === "mac") : {});

	// Losing Speak in the voice room mutes at once. The gateway is told too: when SpeakInVoice comes back it keeps
	// showing this client muted, which it stays until the user unmutes.
	$effect(() => {
		if (!$canSpeakInVoice && !get(isMuted)) {
			isMuted.set(true);
			sendVoiceSync();
		}
	});
</script>

{#if mediaPopOut.available && mediaPopOut.out}
	<!-- The controls are in their own window: a press here brings it forward, and Put back docks them again. -->
	<div class="bg-duvet-sb-card flex min-h-[38px] items-center gap-1 rounded-xl py-1 pr-1 pl-1">
		<button
			type="button"
			class="text-duvet-ink2 hover:text-duvet-ink flex h-full min-w-0 flex-1 items-center gap-2 rounded-lg pl-1.5 text-left text-xs transition-colors motion-reduce:transition-none"
			aria-label={t("call_show_voice_controls")}
			onclick={showMediaWindow}
		>
			<PictureInPicture2 class="shrink-0" size={15} />
			<span class="leading-[1.25]">{t("call_voice_controls_popped_out")}</span>
		</button>
		<Button variant="secondary" size="sm" aria-label={t("call_put_back_label")} onclick={putBackMedia}>
			{t("call_put_back")}
		</Button>
	</div>
{:else}
	<MediaPanel state={media} {actions} {keys} popOut={mediaPopOut.available ? popOut : undefined} />
{/if}

{#snippet popOut()}
	<Tooltip text={t("call_pop_out")} side="top">
		{#snippet trigger(props)}
			<IconButton {...props} label={t("call_pop_out_label")} onclick={popOutMedia}>
				<PictureInPicture2 size={16} />
			</IconButton>
		{/snippet}
	</Tooltip>
{/snippet}
