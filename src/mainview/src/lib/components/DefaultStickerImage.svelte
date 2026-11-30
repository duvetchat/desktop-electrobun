<script lang="ts">
	import { defaultSticker, loadDefaultStickers, stickerPicture } from "$lib/default-stickers";
	import { t } from "$lib/i18n";
	import type { DefaultSticker } from "$lib/types";

	// A default sticker's picture, its SVG, which plays its own animation (and keeps still with reduced motion, by its own
	// media query). Both themes' pictures are fetched once and kept (lib/default-stickers.ts), and the page's class picks
	// which shows, as the mascot's do, so a change of theme redraws it at once. A sticker the packs don't have (a newer
	// one than this app's list, or one taken out) shows its fallback.
	let {
		id,
		sticker: given = null,
		class: className = "size-[136px]",
	}: { id: string; sticker?: DefaultSticker | null; class?: string } = $props();

	let found = $state<DefaultSticker | null | undefined>(undefined);
	let light = $state<string | null>(null);
	let dark = $state<string | null>(null);
	let failed = $state(false);

	$effect(() => {
		const wanted = id;
		let live = true;
		failed = false;
		light = dark = null;
		const known =
			given?.id === wanted
				? Promise.resolve(given)
				: loadDefaultStickers().then((m) => defaultSticker(m, wanted) ?? null);
		known
			.then(async (sticker) => {
				if (!live) return;
				found = sticker;
				if (!sticker) return;
				const [l, d] = await Promise.all([stickerPicture(sticker, "light"), stickerPicture(sticker, "dark")]);
				if (live) [light, dark] = [l, d];
			})
			.catch(() => {
				if (live) failed = true;
			});
		return () => {
			live = false;
		};
	});

	const name = $derived(found?.name ?? t("chat_sticker_alt"));
</script>

{#if found === null || failed}
	<div
		class="border-duvet-line rounded-card text-duvet-ink2 flex flex-col items-center justify-center gap-1 border border-dashed text-xs {className}"
		role="img"
		aria-label={name}
	>
		{t("chat_sticker_alt")}
	</div>
{:else if light && dark}
	<img
		src={light}
		alt={name}
		title={name}
		class="hidden object-contain in-[.duvet-light]:block {className}"
		draggable="false"
	/>
	<img
		src={dark}
		alt={name}
		title={name}
		class="object-contain in-[.duvet-light]:hidden {className}"
		draggable="false"
	/>
{:else}
	<div class={className} role="img" aria-label={name} aria-busy="true"></div>
{/if}
