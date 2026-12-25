<script lang="ts">
	import { SvelteSet } from "svelte/reactivity";
	import { gridKeys } from "$lib/grid-keys";
	import type { DefaultStickerPack, SpaceSticker } from "$lib/types";
	import { ArrowUpRight, SendHorizontal, Star as StarIcon, Sticker as StickerIcon } from "@lucide/svelte";
	import ContextMenu from "$lib/components/ui/ContextMenu.svelte";
	import MenuItem from "$lib/components/ui/MenuItem.svelte";
	import { withoutLongPress } from "$lib/default-menu";
	import { gatewaySpaces, openPlaceRequest } from "$lib/stores.svelte";
	import { getAvatarURL, getHostURL } from "$lib/common/common";
	import { t } from "$lib/i18n";
	import FavouriteItem from "$lib/components/FavouriteItem.svelte";
	import PickerSearch from "$lib/components/PickerSearch.svelte";
	import SpaceIcon from "$lib/components/ui/SpaceIcon.svelte";
	import { FLOATING_CARD, OVERLINE } from "$lib/components/ui/recipes";
	import type { PickerGroup } from "$lib/space-emojis";
	import DefaultStickerImage from "$lib/components/DefaultStickerImage.svelte";
	import { loadDefaultStickers } from "$lib/default-stickers";
	import { favourites, favouriteStickers, type FavouriteRef, type FavouriteSticker } from "$lib/favourites";

	const host = getHostURL();

	// The user's favourites first (lib/favourites.ts), in the order they added them; then the default stickers, which anyone
	// may send anywhere, a section for each pack; then the stickers of every Space the user is in, a section for each Space
	// with stickers, in the order pickerGroups gives. A search looks in the packs and the Spaces, where every favourite
	// that can be sent is, a default sticker's tags too. What's picked is the sticker to send as the app carries one
	// (lib/default-stickers.ts): a default sticker's ID, or a Space's sticker's attachment ID.
	let {
		groups = [],
		defaults: given = null,
		onSelect,
	}: {
		groups?: PickerGroup<SpaceSticker>[];
		/** The default packs; loaded here when not given. */
		defaults?: DefaultStickerPack[] | null;
		onSelect: (sticker: string) => void;
	} = $props();

	let loaded = $state<DefaultStickerPack[]>([]);
	// Whether the default packs are still on their way: the picker says it has no stickers only once they came.
	let loading = $state(true);
	$effect(() => {
		if (given) return;
		let live = true;
		loadDefaultStickers()
			.then((m) => {
				if (live) loaded = m.packs;
			})
			.catch(() => {}) // the Spaces' stickers still show; the next opening asks again
			.finally(() => {
				if (live) loading = false;
			});
		return () => {
			live = false;
		};
	});
	const packs = $derived(given ?? loaded);

	let searchQuery = $state("");

	// Each favourite with its name: a default sticker's, its pack's.
	const mine = $derived(
		favouriteStickers(
			$favourites,
			groups.flatMap((g) => g.items),
		),
	);
	const inPacks = $derived(new Map(packs.flatMap((p) => p.stickers).map((s) => [s.id, s])));
	const shownFavourites = $derived(searchQuery.trim() ? [] : mine);
	// The favourites whose picture didn't load, by target: gone, as a message's sticker is then.
	const failed = new SvelteSet<string>();

	const filtered = $derived.by(() => {
		const q = searchQuery.trim().toLowerCase();
		if (!q) return groups;
		return groups
			.map((g) => ({ ...g, items: g.items.filter((s) => s.name.toLowerCase().includes(q)) }))
			.filter((g) => g.items.length > 0);
	});
	// The sticker a right-click is on, for its menu (#445): Send, as its click, while the user can send it; Add to
	// favourites or Remove from favourites; and the Space a Space's sticker comes from. A cell's favourite is its
	// sticker's: a Space's by its own ID (data-sticker-id), a default one by the ID it's picked by.
	let menuFor = $state.raw<{ sticker: string | null; favourite: FavouriteRef; spaceId: string | null } | null>(null);
	function pickSticker(e: MouseEvent): boolean {
		const button =
			e.target instanceof Element ? e.target.closest<HTMLElement>("[data-sticker-pick], [data-sticker-id]") : null;
		const { stickerPick: sticker, stickerId: id, stickerSpace } = button?.dataset ?? {};
		const target = id ?? sticker;
		if (!target) return false;
		menuFor = {
			sticker: sticker ?? null,
			favourite: { kind: id ? 2 : 3, target },
			spaceId: stickerSpace ?? null,
		};
		return true;
	}

	const filteredPacks = $derived.by(() => {
		const q = searchQuery.trim().toLowerCase();
		const matches = (s: { name: string; tags: string[] }) =>
			!q || s.name.toLowerCase().includes(q) || s.tags.some((tag) => tag.toLowerCase().includes(q));
		return packs.map((p) => ({ ...p, stickers: p.stickers.filter(matches) })).filter((p) => p.stickers.length > 0);
	});
</script>

<!-- A favourite: a sticker as in its own section, or one the user can't send any more, as a message shows such a sticker
     (its picture, or that it was deleted), which takes no pick and whose menu removes it. -->
{#snippet favouriteCell({ ref, send, image, name: named, spaceId }: FavouriteSticker)}
	{@const name = (ref.kind === 3 ? inPacks.get(ref.target)?.name : named) || t("chat_sticker_alt")}
	{@const gone = send === null && (!image || failed.has(ref.target))}
	{@const label = send !== null ? name : gone ? t("chat_sticker_deleted") : t("media_favourite_unusable", { name })}
	<button
		class={send !== null
			? "hover:bg-duvet-hover focus-visible:bg-duvet-hover flex aspect-square cursor-pointer items-center justify-center rounded-xl p-1.5 transition-[background-color,transform] duration-100 hover:scale-105 active:scale-100 motion-reduce:transition-none motion-reduce:hover:scale-100"
			: "focus-visible:bg-duvet-hover flex aspect-square cursor-default items-center justify-center rounded-xl p-1.5"}
		data-sticker-pick={send ?? undefined}
		data-sticker-id={ref.kind === 2 ? ref.target : undefined}
		data-sticker-space={spaceId ?? undefined}
		aria-disabled={send === null ? "true" : undefined}
		onclick={() => send !== null && onSelect(send)}
		title={label}
		aria-label={label}
	>
		{#if ref.kind === 3}
			<span class="pointer-events-none contents select-none" aria-hidden="true">
				<DefaultStickerImage id={ref.target} sticker={inPacks.get(ref.target)} class="size-full" />
			</span>
		{:else if gone}
			<span
				class="border-duvet-line text-duvet-ink2 pointer-events-none grid size-full place-items-center rounded-xl border border-dashed p-1 text-center text-[11px]"
				aria-hidden="true">{t("chat_sticker_deleted")}</span
			>
		{:else}
			<img
				src="{host}/attachments/{image}"
				alt={name}
				class="pointer-events-none size-full object-contain select-none {send === null ? 'opacity-50 grayscale' : ''}"
				loading="lazy"
				onerror={() => failed.add(ref.target)}
			/>
		{/if}
	</button>
{/snippet}

<!-- A named group: the popover that holds it is the dialog (the message box's, or a message's Add reaction). -->
<div
	class="{FLOATING_CARD} text-duvet-ink flex h-[440px] max-h-[calc(100vh-20px)] w-[372px] max-w-[calc(100vw-20px)] flex-col overflow-hidden rounded-[20px]"
	role="group"
	aria-label={t("media_sticker_picker")}
>
	<PickerSearch bind:value={searchQuery} placeholder={t("media_sticker_search")} label={t("media_sticker_search")} />

	<!-- Sticker grid, with a sticker's menu on a right-click -->
	<ContextMenu>
		{#snippet target(props)}
			<div
				{...withoutLongPress(props)}
				class="min-h-0 flex-1 overflow-y-auto px-[7px] pt-0.5 pb-[7px]"
				oncontextmenu={(e) => {
					if (pickSticker(e)) (props.oncontextmenu as ((e: MouseEvent) => void) | undefined)?.(e);
				}}
			>
				{#if groups.length === 0 && packs.length === 0 && mine.length === 0 && loading && !given}
					<div class="h-full" aria-busy="true"></div>
				{:else if groups.length === 0 && packs.length === 0 && mine.length === 0}
					<div class="text-duvet-ink2 flex h-full flex-col items-center justify-center gap-2 text-center">
						<StickerIcon size={32} strokeWidth={1.5} aria-hidden="true" />
						<p class="text-xs">{t("media_sticker_empty")}</p>
					</div>
				{:else if shownFavourites.length === 0 && filtered.length === 0 && filteredPacks.length === 0}
					<div class="text-duvet-ink2 py-8 text-center text-[13px]">
						{t("media_picker_no_results", { query: searchQuery })}
					</div>
				{:else}
					{#if shownFavourites.length > 0}
						<div class="{OVERLINE} flex items-center gap-1.5 px-1 pt-3 pb-1.5">
							<StarIcon size={14} strokeWidth={2} aria-hidden="true" />
							<span class="truncate">{t("media_favourites")}</span>
						</div>
						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<div class="grid grid-cols-3 gap-1" onkeydown={gridKeys}>
							{#each shownFavourites as favourite (favourite.ref.target)}
								{@render favouriteCell(favourite)}
							{/each}
						</div>
					{/if}
					{#each filteredPacks as pack (pack.id)}
						<div class="{OVERLINE} flex items-center gap-1.5 px-1 pt-3 pb-1.5">
							<StickerIcon size={14} strokeWidth={2} aria-hidden="true" />
							<span class="truncate">{pack.name}</span>
						</div>
						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<div class="grid grid-cols-3 gap-1" onkeydown={gridKeys}>
							{#each pack.stickers as sticker (sticker.id)}
								<button
									class="hover:bg-duvet-hover focus-visible:bg-duvet-hover flex aspect-square cursor-pointer items-center justify-center rounded-xl p-1.5 transition-[background-color,transform] duration-100 hover:scale-105 active:scale-100 motion-reduce:transition-none motion-reduce:hover:scale-100"
									data-sticker-pick={sticker.id}
									onclick={() => onSelect(sticker.id)}
									title={sticker.name}
									aria-label={sticker.name}
								>
									<span class="pointer-events-none contents select-none" aria-hidden="true">
										<DefaultStickerImage id={sticker.id} {sticker} class="size-full" />
									</span>
								</button>
							{/each}
						</div>
					{/each}
					{#each filtered as group (group.space.id)}
						<div class="{OVERLINE} flex items-center gap-1.5 px-1 pt-3 pb-1.5">
							<span class="contents" aria-hidden="true">
								<SpaceIcon
									src={group.space.icon ? getAvatarURL(group.space.id, group.space.icon) : null}
									name={group.space.name}
									size={16}
								/>
							</span>
							<span class="truncate">{group.space.name}</span>
						</div>
						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<div class="grid grid-cols-3 gap-1" onkeydown={gridKeys}>
							{#each group.items as sticker (sticker.id)}
								<button
									class="hover:bg-duvet-hover focus-visible:bg-duvet-hover flex aspect-square cursor-pointer items-center justify-center rounded-xl p-1.5 transition-[background-color,transform] duration-100 hover:scale-105 active:scale-100 motion-reduce:transition-none motion-reduce:hover:scale-100"
									data-sticker-pick={sticker.attachment_id}
									data-sticker-id={sticker.id}
									data-sticker-space={group.space.id}
									onclick={() => onSelect(sticker.attachment_id)}
									title={sticker.name}
									aria-label={sticker.name}
								>
									<img
										src="{host}/attachments/{sticker.attachment_id}"
										alt={sticker.name}
										class="pointer-events-none size-full object-contain select-none"
										loading="lazy"
									/>
								</button>
							{/each}
						</div>
					{/each}
				{/if}
			</div>
		{/snippet}
		{#if menuFor}
			{@const { sticker, favourite, spaceId } = menuFor}
			{@const from = spaceId ? $gatewaySpaces.find((s) => s.id === spaceId) : undefined}
			{#if sticker !== null}
				<MenuItem icon={SendHorizontal} onSelect={() => onSelect(sticker)}>{t("chat_send")}</MenuItem>
			{/if}
			<FavouriteItem {favourite} usable={sticker !== null} />
			{#if from}
				<MenuItem
					icon={ArrowUpRight}
					onSelect={() => openPlaceRequest.set({ id: crypto.randomUUID(), spaceId: from.id, how: "here" })}
					>{t("shell_menu_open_space", { name: from.name })}</MenuItem
				>
			{/if}
		{/if}
	</ContextMenu>
</div>
