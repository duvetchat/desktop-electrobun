<script lang="ts">
	import { gridKeys } from "$lib/grid-keys";
	import type { DefaultStickerPack, SpaceSticker } from "$lib/types";
	import { ArrowUpRight, SendHorizontal, Sticker as StickerIcon } from "@lucide/svelte";
	import ContextMenu from "$lib/components/ui/ContextMenu.svelte";
	import MenuItem from "$lib/components/ui/MenuItem.svelte";
	import { withoutLongPress } from "$lib/default-menu";
	import { gatewaySpaces, openPlaceRequest } from "$lib/stores.svelte";
	import { getAvatarURL, getHostURL } from "$lib/common/common";
	import { t } from "$lib/i18n";
	import PickerSearch from "$lib/components/PickerSearch.svelte";
	import SpaceIcon from "$lib/components/ui/SpaceIcon.svelte";
	import { FLOATING_CARD, OVERLINE } from "$lib/components/ui/recipes";
	import type { PickerGroup } from "$lib/space-emojis";
	import DefaultStickerImage from "$lib/components/DefaultStickerImage.svelte";
	import { loadDefaultStickers } from "$lib/default-stickers";

	const host = getHostURL();

	// The default stickers first, which anyone may send anywhere, a section for each pack; then the stickers of every
	// Space the user is in, a section for each Space with stickers, in the order pickerGroups gives. A search looks in
	// all of them, a default sticker's tags too. What's picked is the sticker to send as the app carries one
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

	const filtered = $derived.by(() => {
		const q = searchQuery.trim().toLowerCase();
		if (!q) return groups;
		return groups
			.map((g) => ({ ...g, items: g.items.filter((s) => s.name.toLowerCase().includes(q)) }))
			.filter((g) => g.items.length > 0);
	});
	// The sticker a right-click is on, for its menu (#445): Send, as its click, and the Space a Space's sticker comes from.
	let menuFor = $state.raw<{ sticker: string; spaceId: string | null } | null>(null);
	function pickSticker(e: MouseEvent): boolean {
		const button = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-sticker-pick]") : null;
		const sticker = button?.dataset.stickerPick;
		if (!sticker) return false;
		menuFor = { sticker, spaceId: button.dataset.stickerSpace ?? null };
		return true;
	}

	const filteredPacks = $derived.by(() => {
		const q = searchQuery.trim().toLowerCase();
		const matches = (s: { name: string; tags: string[] }) =>
			!q || s.name.toLowerCase().includes(q) || s.tags.some((tag) => tag.toLowerCase().includes(q));
		return packs.map((p) => ({ ...p, stickers: p.stickers.filter(matches) })).filter((p) => p.stickers.length > 0);
	});
</script>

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
				{#if groups.length === 0 && packs.length === 0 && loading && !given}
					<div class="h-full" aria-busy="true"></div>
				{:else if groups.length === 0 && packs.length === 0}
					<div class="text-duvet-ink2 flex h-full flex-col items-center justify-center gap-2 text-center">
						<StickerIcon size={32} strokeWidth={1.5} aria-hidden="true" />
						<p class="text-xs">{t("media_sticker_empty")}</p>
					</div>
				{:else if filtered.length === 0 && filteredPacks.length === 0}
					<div class="text-duvet-ink2 py-8 text-center text-[13px]">
						{t("media_picker_no_results", { query: searchQuery })}
					</div>
				{:else}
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
			{@const { sticker, spaceId } = menuFor}
			{@const from = spaceId ? $gatewaySpaces.find((s) => s.id === spaceId) : undefined}
			<MenuItem icon={SendHorizontal} onSelect={() => onSelect(sticker)}>{t("chat_send")}</MenuItem>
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
