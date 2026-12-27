<script lang="ts">
	import { resolveDefaultSticker, stickerFile, stickerPicture } from "$lib/default-stickers";
	import { favouriteKey } from "$lib/favourites";
	import { t } from "$lib/i18n";
	import { reducedMotion, systemReducesMotion } from "$lib/motion";
	import type { DefaultSticker } from "$lib/types";

	// A default sticker's picture: its SVG, which plays its own animation (and keeps still for the system's reduced
	// motion, by its own media query); with motion reduced in Appearance, its still picture, and its animated WebP while
	// the pointer is on it (stickerFile). Both themes' pictures are fetched once and kept (lib/default-stickers.ts), and
	// the page's class picks which shows, as the mascot's do, so a change of theme redraws it at once. A sticker the packs
	// don't have (newer than the list kept) is drawn from its files by name; one the API doesn't have either shows its
	// fallback. A failed fetch is tried again, 2, 5 and 15 seconds later, so a moment offline doesn't leave it blank.
	let {
		id,
		sticker: given = null,
		class: className = "size-[136px]",
	}: { id: string; sticker?: DefaultSticker | null; class?: string } = $props();

	const RETRY_MS = [2000, 5000, 15000];

	let found = $state<DefaultSticker | null>(null);
	let light = $state<string | null>(null);
	let dark = $state<string | null>(null);
	let failed = $state(false);
	let pointed = $state(false);
	const file = $derived(stickerFile(reducedMotion(), systemReducesMotion(), pointed));
	// The sticker whose pictures show: another file of it keeps them until its own come, so a pointer that comes and
	// goes never sees a blank.
	let shown: string | null = null;

	$effect(() => {
		const wanted = id;
		const drawn = file;
		let live = true;
		let timer: ReturnType<typeof setTimeout> | undefined;
		if (shown !== wanted) {
			shown = wanted;
			failed = false;
			found = null;
			light = dark = null;
		}
		const attempt = async (tries: number) => {
			try {
				const sticker = given?.id === wanted ? given : (await resolveDefaultSticker(wanted)).sticker;
				if (!live) return;
				found = sticker;
				const [l, d] = await Promise.all([
					stickerPicture(sticker, "light", fetch, drawn),
					stickerPicture(sticker, "dark", fetch, drawn),
				]);
				if (live) [light, dark] = [l, d];
			} catch {
				if (!live) return;
				const wait = RETRY_MS[tries];
				// Only a sticker with nothing to show shows its fallback.
				if (wait === undefined) failed = !light;
				else timer = setTimeout(() => void attempt(tries + 1), wait);
			}
		};
		void attempt(0);
		return () => {
			live = false;
			clearTimeout(timer);
		};
	});

	const name = $derived(found?.name || t("chat_sticker_alt"));
</script>

{#if failed}
	<div
		class="border-duvet-line rounded-card text-duvet-ink2 flex flex-col items-center justify-center gap-1 border border-dashed text-xs {className}"
		role="img"
		aria-label={name}
	>
		{t("chat_sticker_alt")}
	</div>
{:else if light && dark}
	<!-- Its name is what its right-click menu copies (#445, the default menu's), which also adds it to the favourites or
	     removes it from them (#749). It keeps still by its own files, not as the other pictures do (lib/still-images.ts). -->
	<img
		src={light}
		alt={name}
		title={name}
		data-menu-sticker={found?.name || undefined}
		data-menu-favourite={favouriteKey({ kind: 3, target: id })}
		data-own-motion
		class="hidden object-contain in-[.duvet-light]:block {className}"
		draggable="false"
		onpointerenter={() => (pointed = true)}
		onpointerleave={() => (pointed = false)}
	/>
	<img
		src={dark}
		alt={name}
		title={name}
		data-menu-sticker={found?.name || undefined}
		data-menu-favourite={favouriteKey({ kind: 3, target: id })}
		data-own-motion
		class="object-contain in-[.duvet-light]:hidden {className}"
		draggable="false"
		onpointerenter={() => (pointed = true)}
		onpointerleave={() => (pointed = false)}
	/>
{:else}
	<div class={className} role="img" aria-label={name} aria-busy="true"></div>
{/if}
