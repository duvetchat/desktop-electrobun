<script lang="ts">
	import { resolveDefaultSticker, stickerPicture } from "$lib/default-stickers";
	import { t } from "$lib/i18n";
	import type { DefaultSticker } from "$lib/types";

	// A default sticker's picture, its SVG, which plays its own animation (and keeps still with reduced motion, by its own
	// media query). Both themes' pictures are fetched once and kept (lib/default-stickers.ts), and the page's class picks
	// which shows, as the mascot's do, so a change of theme redraws it at once. A sticker the packs don't have (newer than
	// the list kept) is drawn from its files by name; one the API doesn't have either shows its fallback. A failed fetch
	// is tried again, 2, 5 and 15 seconds later, so a moment offline doesn't leave it blank.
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

	$effect(() => {
		const wanted = id;
		let live = true;
		let timer: ReturnType<typeof setTimeout> | undefined;
		failed = false;
		found = null;
		light = dark = null;
		const attempt = async (tries: number) => {
			try {
				const sticker = given?.id === wanted ? given : (await resolveDefaultSticker(wanted)).sticker;
				if (!live) return;
				found = sticker;
				const [l, d] = await Promise.all([stickerPicture(sticker, "light"), stickerPicture(sticker, "dark")]);
				if (live) [light, dark] = [l, d];
			} catch {
				if (!live) return;
				const wait = RETRY_MS[tries];
				if (wait === undefined) failed = true;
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
	<!-- Its name is what its right-click menu copies (#445, the default menu's). -->
	<img
		src={light}
		alt={name}
		title={name}
		data-menu-sticker={found?.name || undefined}
		class="hidden object-contain in-[.duvet-light]:block {className}"
		draggable="false"
	/>
	<img
		src={dark}
		alt={name}
		title={name}
		data-menu-sticker={found?.name || undefined}
		class="object-contain in-[.duvet-light]:hidden {className}"
		draggable="false"
	/>
{:else}
	<div class={className} role="img" aria-label={name} aria-busy="true"></div>
{/if}
