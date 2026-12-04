<script lang="ts">
	import { claimLayer, layerStyle, releaseLayer } from "$lib/overlay-layers";
	import type { Snippet } from "svelte";
	import { ContextMenu } from "bits-ui";
	import { MENU_PANEL } from "./recipes";

	// A menu on a right-click: the same glass panel and items as Menu (MenuItem, MenuSeparator, MenuSub), opened at
	// the pointer. What is right-clicked is the `target` snippet, which spreads the props it gets on its element.
	let {
		open = $bindable(false),
		onOpenChange = undefined,
		onOpenAutoFocus = undefined,
		onCloseAutoFocus = undefined,
		disabled = false,
		label = undefined,
		above = 0,
		class: className = "",
		target,
		children,
	}: {
		open?: boolean;
		onOpenChange?: (open: boolean) => void;
		/** Where the focus goes as it opens, for a menu whose first stop isn't an item: preventDefault() keeps it. */
		onOpenAutoFocus?: (event: Event) => void;
		/** Where the focus goes as it closes, when not back to what was right-clicked: preventDefault() keeps it. */
		onCloseAutoFocus?: (event: Event) => void;
		/** Leaves the right-click to the system's own menu. */
		disabled?: boolean;
		label?: string;
		/** A z-index the menu goes above, for what floats over every overlay (the call card, the notices: 9990 and up). */
		above?: number;
		class?: string;
		target: Snippet<[Record<string, unknown>]>;
		children: Snippet;
	} = $props();

	// bits-ui's dismissible layers take a left press inside anything marked `data-context-menu-trigger` for a press
	// outside them, so a target in a popover or a dialog (the sticker picker's grid) closed it before its click (#758).
	function unmarked(props: Record<string, unknown>): Record<string, unknown> {
		const kept = { ...props };
		delete kept["data-context-menu-trigger"];
		return kept;
	}

	// What opens last is in front, whatever opened it (lib/overlay-layers.ts).
	const layer = $derived(open ? claimLayer() : 0);
	$effect(() => {
		const mine = layer;
		if (mine) return () => releaseLayer(mine);
	});
</script>

<ContextMenu.Root bind:open {onOpenChange}>
	<ContextMenu.Trigger {disabled}>
		{#snippet child({ props })}
			{@render target(unmarked(props))}
		{/snippet}
	</ContextMenu.Trigger>
	<!-- The portal only while open: bits-ui's Portal mounts what it holds as it's created, open or not, and a menu of
	     each message's part (a reaction, a card, a player) would leave one in the page's body for every row (#319). -->
	{#if layer}
		<ContextMenu.Portal>
			<!-- The panel's positioner takes no layer of its own: this holds it, at the overlay's (lib/overlay-layers.ts). -->
			<div class="fixed top-0 left-0" style={layerStyle(Math.max(layer, above + 1))}>
				<ContextMenu.Content
					collisionPadding={10}
					{onOpenAutoFocus}
					{onCloseAutoFocus}
					aria-label={label}
					class="{MENU_PANEL} origin-(--bits-floating-transform-origin) {className}"
				>
					{@render children()}
				</ContextMenu.Content>
			</div>
		</ContextMenu.Portal>
	{/if}
</ContextMenu.Root>
