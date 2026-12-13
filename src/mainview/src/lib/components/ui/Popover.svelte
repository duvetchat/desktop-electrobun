<script lang="ts">
	import { claimLayer, layerStyle, releaseLayer } from "$lib/overlay-layers";
	import type { Snippet } from "svelte";
	import { Popover } from "bits-ui";
	import { FLOATING_CARD } from "./recipes";

	// A popover: a card against what opened it (8 px), below if it fits, else above, kept 10 px from the
	// window's edges. What opens it is the `trigger` snippet, which spreads the props it gets on its element. Its
	// width is the caller's (class); its corners are 20 px unless the class says otherwise.
	let {
		open = $bindable(false),
		onOpenChange = undefined,
		onOpenAutoFocus = undefined,
		side = "bottom",
		align = "start",
		sideOffset = 8,
		label = undefined,
		class: className = "rounded-card-lg",
		trigger,
		children,
	}: {
		open?: boolean;
		onOpenChange?: (open: boolean) => void;
		/** As it opens, before the focus goes to its first control: a caller that wants it elsewhere prevents that. */
		onOpenAutoFocus?: (event: Event) => void;
		side?: "top" | "bottom" | "left" | "right";
		align?: "start" | "center" | "end";
		sideOffset?: number;
		/** The panel's name for a screen reader. */
		label?: string;
		class?: string;
		trigger: Snippet<[Record<string, unknown>]>;
		children: Snippet;
	} = $props();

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

<Popover.Root bind:open {onOpenChange}>
	<Popover.Trigger>
		{#snippet child({ props })}
			{@render trigger(props)}
		{/snippet}
	</Popover.Trigger>
	<Popover.Portal>
		{#if layer}
			<!-- The panel's positioner takes no layer of its own: this holds it, at the overlay's (lib/overlay-layers.ts).
			     Leaving, it takes no presses: the page under it has them at once (#822). -->
			<div class="fixed top-0 left-0" style={layerStyle(layer)} inert={!open}>
				<Popover.Content
					bind:ref={panel}
					{side}
					{align}
					{sideOffset}
					collisionPadding={10}
					{onOpenAutoFocus}
					role="dialog"
					aria-label={label}
					class="{FLOATING_CARD} animate-float-in data-[state=closed]:animate-float-out z-[1000] origin-(--bits-floating-transform-origin) overflow-hidden outline-none {className}"
				>
					{@render children()}
				</Popover.Content>
			</div>
		{/if}
	</Popover.Portal>
</Popover.Root>
