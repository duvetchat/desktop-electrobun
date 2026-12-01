<script lang="ts">
	import { seekTo } from "$lib/seek-keys";
	import { onDestroy, onMount } from "svelte";
	import { Download, Link as LinkIcon, Play, Pause, Music } from "@lucide/svelte";
	import ContextMenu from "$lib/components/ui/ContextMenu.svelte";
	import MenuItem from "$lib/components/ui/MenuItem.svelte";
	import {
		voiceNote,
		playVoiceNote,
		toggleVoiceNote,
		seekVoiceNote,
		getAttachmentRate,
		cyclePlaybackRate,
		voiceNotePlayRequests,
	} from "$lib/stores/voiceNotePlayer.svelte";
	import { formatDuration } from "$lib/utils/time";
	import VolumeControl from "$lib/components/VolumeControl.svelte";
	import { saveFile } from "$lib/e2e/decrypted-files.svelte";
	import { formatFileSize, formatNumber } from "$lib/i18n/format";
	import { t } from "$lib/i18n";
	import type { MessageLink } from "$lib/urls";
	import {
		waveformCache,
		analyzeWaveform,
		fallbackBars,
		makeWav,
		holdWav,
		keepWaveform,
		releaseWav,
	} from "$lib/audio/waveform";

	let {
		src,
		blob = null,
		attachmentId = "",
		filename = "",
		sizeBytes = 0,
		authorName = "",
		channelName = "",
		link = null,
	}: {
		src: string;
		/** A conversation's file, decrypted in memory: read as it is, its URL `src` only played. */
		blob?: Blob | null;
		attachmentId?: string;
		filename?: string;
		sizeBytes?: number;
		/** The author's name, "" for an author the app doesn't know: the bar draws it (VoiceNoteBar). */
		authorName?: string;
		/** The room's name, "" where there's none, null for a room the app doesn't know (MessageAttachments). */
		channelName?: string | null;
		/** Its message, as the bar jumps to it while it plays (#445). */
		link?: MessageLink | null;
	} = $props();

	// Its name, a download link, which its menu's Download clicks as a click on it does (the app sends it to the system's
	// browser, #445).
	let nameLink = $state<HTMLAnchorElement | null>(null);
	function download() {
		if (blob) saveFile(blob, filename);
		else nameLink?.click();
	}

	let bars = $state<number[]>([]);
	let localDuration = $state(0);
	// The WAV it plays from, when this browser can't play the file as it is (wav()).
	let wavSrc = $state<string | null>(null);
	let analysis: Promise<void> | undefined;
	let releaseProbe: (() => void) | undefined;
	onDestroy(() => releaseProbe?.());
	let destroyed = false;
	onDestroy(() => {
		destroyed = true;
		// Its WAV goes once nothing else holds it: another player of the file, or the voice note player (#167).
		releaseWav(wavSrc);
	});

	const rate = $derived.by(() => {
		void $voiceNote;
		return getAttachmentRate(attachmentId);
	});

	function handleCycleRate() {
		cyclePlaybackRate(attachmentId);
	}

	const BAR_COUNT = 80;

	const isActive = $derived($voiceNote?.attachmentId === attachmentId && attachmentId !== "");
	const playing = $derived(isActive ? $voiceNote!.playing : false);
	const currentTime = $derived(isActive ? $voiceNote!.currentTime : 0);
	const duration = $derived(isActive && $voiceNote!.duration > 0 ? $voiceNote!.duration : localDuration);
	const progress = $derived(duration > 0 ? currentTime / duration : 0);

	function togglePlay() {
		if (isActive) toggleVoiceNote();
		else void play();
	}

	function handleSeekKey(e: KeyboardEvent) {
		const to = seekTo(e.key, currentTime, duration);
		if (to === null) return;
		e.preventDefault();
		if (isActive) seekVoiceNote(to);
		else void play(to);
	}

	function handleSeek(e: MouseEvent) {
		if (!duration) return;
		const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
		const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
		if (isActive) seekVoiceNote(ratio * duration);
		else void play(ratio * duration);
	}

	// Plays the file, from `at` seconds when it's given: as it is, or from a WAV when this browser can't play it as it is,
	// which the analysis says, the WAV made then (#316); if no other note was asked to play meanwhile, and while this
	// player is still there.
	async function play(at?: number) {
		const requests = voiceNotePlayRequests();
		await analysis;
		const from = (repaired ? await wav() : null) ?? src;
		if (destroyed || voiceNotePlayRequests() !== requests) return;
		playVoiceNote(from, attachmentId, authorName, channelName, filename, link);
		if (at !== undefined) seekVoiceNote(at);
	}

	const streamOf = (url: string) => (url.includes("?") ? `${url}&stream=1` : `${url}?stream=1`);
	// Whether this browser could decode it only once repaired (an Android recording, in Firefox: lib/audio/ogg.ts), and
	// so can't play it as it is either.
	let repaired = false;

	// Its bars, its duration and whether it needed the repair, kept for the next player of it (#316).
	async function loadAndAnalyze(url: string) {
		try {
			const streamUrl = blob ?? streamOf(url);
			const result = await analyzeWaveform(streamUrl, BAR_COUNT);
			if (destroyed) return;
			bars = result.bars;
			localDuration = result.duration;
			repaired = result.repaired;
			keepWaveform(attachmentId, { bars, duration: localDuration, repaired });
		} catch (e) {
			if (import.meta.env.DEV) console.error("[AudioFilePlayer] waveform analysis failed:", e);
		}
	}

	// The WAV it plays from when it needs one, made as it first plays and held while the player's there; one made once
	// the player's gone is let go of at once: nothing else would (#167).
	let wavMaking: Promise<string | null> | null = null;
	function wav(): Promise<string | null> {
		if (wavSrc) return Promise.resolve(wavSrc);
		wavMaking ??= makeWav(blob ?? streamOf(src))
			.then((url) => {
				if (destroyed) {
					releaseWav(url);
					return null;
				}
				wavSrc = url;
				keepWaveform(attachmentId, { bars, duration: localDuration, repaired, wavUrl: url });
				return url;
			})
			.catch((e) => {
				if (import.meta.env.DEV) console.error("[AudioFilePlayer] its WAV failed:", e);
				wavMaking = null;
				return null;
			});
		return wavMaking;
	}

	onMount(() => {
		bars = fallbackBars(src, BAR_COUNT);

		const cached = waveformCache.get(attachmentId);
		if (cached) {
			bars = cached.bars;
			localDuration = cached.duration;
			wavSrc = cached.wavUrl ?? null;
			holdWav(wavSrc);
			repaired = cached.repaired ?? false;
			return;
		}

		analysis = loadAndAnalyze(src);

		// Its duration from the file's metadata, in case the analysis takes a while: the probe lets go of the file once it
		// has it, or as the player goes (#325).
		const probe = new Audio(src);
		probe.preload = "metadata";
		const release = () => {
			probe.removeAttribute("src");
			probe.load();
		};
		probe.addEventListener("loadedmetadata", () => {
			if (isFinite(probe.duration) && localDuration === 0) localDuration = probe.duration;
			release();
		});
		releaseProbe = release;
	});
</script>

<!-- A right-click offers its play button, its link and its download, as its play button and its name do (#445); a
     decrypted file has no link to hand out (Review Focus 6). -->
<ContextMenu>
	{#snippet target(props)}
		<div
			{...props}
			class="bg-duvet-card shadow-duvet-raised flex w-[340px] max-w-full flex-col gap-2 rounded-[18px] p-2.5"
		>
			<div class="flex min-w-0 items-center gap-2.5">
				<span
					class="bg-duvet-secondary-fill text-duvet-accent-text grid size-[34px] shrink-0 place-items-center rounded-[10px]"
				>
					<Music size={16} />
				</span>
				<div class="flex min-w-0 flex-col gap-px">
					{#if blob}
						<!-- A decrypted file: nothing to follow to its blob: URL; its name saves it, as bytes (Review Focus 6) -->
						<button
							type="button"
							class="text-duvet-ink truncate text-left text-[13.5px] leading-[1.25] font-semibold hover:underline"
							onclick={() => blob && saveFile(blob, filename)}>{filename}</button
						>
					{:else}
						<a
							bind:this={nameLink}
							href={src}
							target="_blank"
							rel="noopener noreferrer"
							class="text-duvet-ink truncate text-[13.5px] leading-[1.25] font-semibold hover:underline"
							download={filename}>{filename}</a
						>
					{/if}
					<span class="text-duvet-ink2 text-[11.5px] leading-[1.25]">{formatFileSize(sizeBytes)}</span>
				</div>
			</div>

			<div class="flex items-center gap-2">
				<button
					type="button"
					aria-label={playing ? t("media_pause") : t("media_play")}
					class="bg-duvet-accent text-duvet-on-accent shadow-duvet-control grid size-[30px] shrink-0 cursor-pointer place-items-center rounded-full transition-[filter] hover:brightness-[1.06] motion-reduce:transition-none"
					onclick={togglePlay}
				>
					{#if playing}
						<Pause size={14} fill="currentColor" stroke="none" />
					{:else}
						<Play size={14} fill="currentColor" stroke="none" />
					{/if}
				</button>

				<!-- The line seeks: by a press on it, and from the keyboard by the arrows, Home and End (lib/seek-keys.ts). -->
				<div
					class="text-duvet-accent-text relative flex h-6 min-w-0 flex-1 cursor-pointer items-center gap-px rounded-md"
					role="slider"
					tabindex="0"
					aria-label={t("media_seek")}
					aria-valuemin={0}
					aria-valuemax={Math.round(duration)}
					aria-valuenow={Math.round(currentTime)}
					aria-valuetext={t("media_seek_position", {
						position: formatDuration(currentTime),
						duration: formatDuration(duration),
					})}
					onclick={handleSeek}
					onkeydown={handleSeekKey}
				>
					{#each bars as height, i}
						<div
							class="min-h-0.5 flex-1 rounded-full bg-current transition-opacity duration-100 motion-reduce:transition-none {i /
								bars.length <=
								progress &&
							(playing || currentTime > 0)
								? 'opacity-100'
								: 'opacity-30'}"
							style="height: {height * 100}%;"
						></div>
					{/each}
				</div>

				<span class="text-duvet-ink2 shrink-0 text-[11.5px] font-medium tabular-nums">
					{formatDuration(playing || currentTime > 0 ? currentTime : 0)}/{formatDuration(duration)}
				</span>

				<button
					type="button"
					aria-label={t("media_playback_speed", { rate: formatNumber(rate) })}
					class="text-duvet-ink2 hover:bg-duvet-hover hover:text-duvet-ink rounded-chip h-[22px] shrink-0 cursor-pointer px-1.5 text-[11px] font-semibold tabular-nums transition-colors motion-reduce:transition-none"
					onclick={handleCycleRate}>{t("media_playback_rate", { rate: formatNumber(rate) })}</button
				>

				<VolumeControl height="h-24" />
			</div>
		</div>
	{/snippet}
	<MenuItem icon={playing ? Pause : Play} onSelect={togglePlay}>{playing ? t("media_pause") : t("media_play")}</MenuItem
	>
	{#if !blob}
		<MenuItem icon={LinkIcon} onSelect={() => void navigator.clipboard.writeText(src).catch(console.error)}>
			{t("shell_menu_copy_link")}
		</MenuItem>
	{/if}
	<MenuItem icon={Download} onSelect={download}>{t("shell_menu_download")}</MenuItem>
</ContextMenu>
