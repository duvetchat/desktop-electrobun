<script lang="ts">
	import { claimLayer, layerStyle, releaseLayer } from "$lib/overlay-layers";
	import type { Component, Snippet } from "svelte";
	import { DropdownMenu } from "bits-ui";
	import { ChevronRight } from "@lucide/svelte";
	import { MENU_PANEL, menuItemClass } from "./recipes";

	// A submenu, inside a Menu or a ContextMenu: an item with a chevron that opens a second panel beside the menu, 2 px
	// away, to the right, or the left at the window's edge, its first item level with its parent. The offsets are
	// measured from the item, which sits 6 px inside the menu's panel: 6 + 2 to the side, and 6 up for the panel's own
	// padding.
	let {
		label,
		icon: Glyph = undefined,
		disabled = false,
		class: className = "",
		children,
	}: {
		label: string;
		icon?: Component<{ size?: number | string }>;
		disabled?: boolean;
		class?: string;
		children: Snippet;
	} = $props();

	let open = $state(false);

	// What opens last is in front, whatever opened it (lib/overlay-layers.ts), and it keeps its layer while its panel
	// leaves (#822): bits-ui takes the panel away once its exit has ended.
	let panel = $state<HTMLElement | null>(null);
	const shown = $derived(open || panel !== null);
	const layer = $derived(shown ? claimLayer() : 0);
	$effect(() => {
		const mine = layer;
		if (mine) return () => releaseLayer(mine);
	});
</script>

<DropdownMenu.Sub bind:open>
	<DropdownMenu.SubTrigger {disabled} class={menuItemClass()}>
		{#if Glyph}
			<span class="text-duvet-ink2 grid w-[18px] shrink-0 place-items-center"><Glyph size={16} /></span>
		{/if}
		<span class="min-w-0 flex-1 truncate">{label}</span>
		<ChevronRight size={14} class="text-duvet-ink2 shrink-0" />
	</DropdownMenu.SubTrigger>
	<!-- In the page's root, as the menu is: the menu's positioner, which moves it with a transform, would otherwise be
	     what this panel's fixed position is measured from, and it would land beside the wrong item. -->
	<DropdownMenu.Portal>
		{#if layer}
			<!-- The panel's positioner takes no layer of its own: this holds it, at the overlay's (lib/overlay-layers.ts).
			     Leaving, it takes no presses: the page under it has them at once (#822). -->
			<div class="fixed top-0 left-0" style={layerStyle(layer)} inert={!open}>
				<DropdownMenu.SubContent
					bind:ref={panel}
					side="right"
					align="start"
					sideOffset={8}
					alignOffset={-6}
					collisionPadding={10}
					class="{MENU_PANEL} z-[1001] origin-(--bits-floating-transform-origin) {className}"
				>
					{@render children()}
				</DropdownMenu.SubContent>
			</div>
		{/if}
	</DropdownMenu.Portal>
</DropdownMenu.Sub>
