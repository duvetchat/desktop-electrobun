<script lang="ts">
	import { seekTo } from "$lib/seek-keys";
	import { MessageSquareShare, Play, Pause, Square, X } from "@lucide/svelte";
	import ContextMenu from "$lib/components/ui/ContextMenu.svelte";
	import MenuItem from "$lib/components/ui/MenuItem.svelte";
	import MenuSeparator from "$lib/components/ui/MenuSeparator.svelte";
	import { jumpToMessageRequest } from "$lib/stores.svelte";
	import { fly } from "svelte/transition";
	import { motionMs } from "$lib/motion";
	import {
		voiceNote,
		toggleVoiceNote,
		seekVoiceNote,
		stopVoiceNote,
		getAttachmentRate,
		cyclePlaybackRate,
	} from "$lib/stores/voiceNotePlayer.svelte";
	import { formatDuration } from "$lib/utils/time";
	import { t } from "$lib/i18n";
	import { formatNumber } from "$lib/i18n/format";
	import { authorLabel } from "$lib/types";
	import VolumeControl from "$lib/components/VolumeControl.svelte";

	let rate = $state(1);

	// Sync rate when active attachment changes
	$effect(() => {
		if ($voiceNote) rate = getAttachmentRate($voiceNote.attachmentId);
	});

	function handleCycleRate() {
		if (!$voiceNote) return;
		cyclePlaybackRate($voiceNote.attachmentId);
		rate = getAttachmentRate($voiceNote.attachmentId);
	}

	function handleSeekKey(e: KeyboardEvent) {
		const note = $voiceNote;
		const to = note ? seekTo(e.key, note.currentTime, note.duration) : null;
		if (to === null) return;
		e.preventDefault();
		seekVoiceNote(to);
	}

	function handleSeek(e: MouseEvent) {
		const note = $voiceNote;
		if (!note || !note.duration) return;
		const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
		const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
		seekVoiceNote(ratio * note.duration);
	}

	// A note that ends takes its bar away, and the bar's menu with it.
	let menuOpen = $state(false);
	$effect(() => {
		if (!$voiceNote) menuOpen = false;
	});

	const progress = $derived($voiceNote && $voiceNote.duration > 0 ? $voiceNote.currentTime / $voiceNote.duration : 0);
	// The store keeps the names as the app has them; the words for an author or a room the app doesn't know are put in
	// here, in the language of the moment.
	const place = $derived($voiceNote ? ($voiceNote.channelName ?? t("chat_search_room_unknown")) : "");
</script>

<!-- Mobile's playback bar (widgets/playback_bar.dart): a line of progress on top, what plays and how far, play or pause,
     and Stop; with the app's speed and volume. A press on the line seeks. A right-click offers its play button, its Stop,
     and the message the note is in (#445). The menu holds the bar, which comes and goes inside it: its fly plays as the
     note starts and stops. -->
<ContextMenu bind:open={menuOpen}>
	{#snippet target(props)}
		{#if $voiceNote}
			<section
				{...props}
				aria-label={t("media_now_playing")}
				class="bg-duvet-sb-card shadow-duvet-raised mx-2.5 mb-2 shrink-0 rounded-[14px] select-none"
				in:fly={{ y: 20, duration: motionMs(200), opacity: 1 }}
				out:fly={{ y: 20, duration: motionMs(200), opacity: 1 }}
			>
				<!-- The line seeks: by a press on it, and from the keyboard by the arrows, Home and End (lib/seek-keys.ts). -->
				<div
					class="group relative h-2 cursor-pointer overflow-hidden rounded-t-[14px] -outline-offset-2"
					role="slider"
					tabindex="0"
					aria-label={t("media_seek")}
					aria-valuemin={0}
					aria-valuemax={Math.round($voiceNote.duration)}
					aria-valuenow={Math.round($voiceNote.currentTime)}
					onclick={handleSeek}
					onkeydown={handleSeekKey}
				>
					<div class="bg-duvet-hover-strong absolute inset-x-0 top-0 h-0.5 group-hover:h-1"></div>
					<div
						class="bg-duvet-accent absolute top-0 left-0 h-0.5 group-hover:h-1"
						style="width: {progress * 100}%;"
					></div>
				</div>
				<div class="flex items-center gap-1.5 pr-1.5 pb-2 pl-2">
					<button
						type="button"
						aria-label={$voiceNote.playing ? t("media_pause") : t("media_play")}
						class="bg-duvet-accent text-duvet-on-accent shadow-duvet-control grid size-[30px] shrink-0 cursor-pointer place-items-center rounded-[10px] transition-[filter] hover:brightness-[1.06] motion-reduce:transition-none"
						onclick={toggleVoiceNote}
					>
						{#if $voiceNote.playing}
							<Pause size={14} fill="currentColor" stroke="none" />
						{:else}
							<Play size={14} fill="currentColor" stroke="none" />
						{/if}
					</button>

					<div class="flex min-w-0 flex-1 flex-col gap-px">
						<span class="text-duvet-ink truncate text-[13px] leading-[1.25] font-semibold"
							>{$voiceNote.filename ?? authorLabel({ author_name: $voiceNote.authorName })}</span
						>
						<span class="text-duvet-ink2 truncate text-[11.5px] leading-[1.25] tabular-nums">
							{#if place}{place} ·
							{/if}{formatDuration(
								$voiceNote.playing || $voiceNote.currentTime > 0 ? $voiceNote.currentTime : $voiceNote.duration,
							)} / {formatDuration($voiceNote.duration)}
						</span>
					</div>

					<button
						type="button"
						aria-label={t("media_playback_speed", { rate: formatNumber(rate) })}
						class="text-duvet-ink2 hover:bg-duvet-hover hover:text-duvet-ink rounded-chip h-[22px] shrink-0 cursor-pointer px-1.5 text-[11px] font-semibold tabular-nums transition-colors motion-reduce:transition-none"
						onclick={handleCycleRate}>{t("media_playback_rate", { rate: formatNumber(rate) })}</button
					>
					<VolumeControl height="h-20" />

					<button
						type="button"
						class="text-duvet-ink2 hover:bg-duvet-hover hover:text-duvet-ink grid size-[26px] shrink-0 cursor-pointer place-items-center rounded-lg transition-colors motion-reduce:transition-none"
						aria-label={t("media_stop")}
						onclick={stopVoiceNote}
					>
						<X size={14} />
					</button>
				</div>
			</section>
		{/if}
	{/snippet}
	{#if $voiceNote}
		{@const link = $voiceNote.link}
		<MenuItem icon={$voiceNote.playing ? Pause : Play} onSelect={toggleVoiceNote}>
			{$voiceNote.playing ? t("media_pause") : t("media_play")}
		</MenuItem>
		<MenuItem icon={Square} onSelect={stopVoiceNote}>{t("media_stop")}</MenuItem>
		{#if link}
			<MenuSeparator />
			<MenuItem
				icon={MessageSquareShare}
				onSelect={() => jumpToMessageRequest.set({ id: crypto.randomUUID(), ...link })}
			>
				{t("chat_jump_to_message")}
			</MenuItem>
		{/if}
	{/if}
</ContextMenu>
