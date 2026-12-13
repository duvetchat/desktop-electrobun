<script lang="ts">
	import type { Snippet } from "svelte";
	import { Tooltip } from "bits-ui";

	// A tooltip: what a control does, after 520 ms of rest on it, and its shortcut if it has one (`keys`, already
	// written for this system: "⌘K" or "Ctrl K"). It sits below, centred, 6 px away, and flips when there's no room.
	// The control is the `trigger` snippet, which spreads the props it gets on its element.
	let {
		text,
		keys = undefined,
		side = "bottom",
		trigger,
	}: {
		text: string;
		keys?: string;
		side?: "top" | "bottom" | "left" | "right";
		trigger: Snippet<[Record<string, unknown>]>;
	} = $props();

	let open = $state(false);
	// The tip while it's drawn, its exit included: bits-ui takes it away once its exit has ended (#822).
	let tip = $state<HTMLElement | null>(null);
</script>

<Tooltip.Provider delayDuration={520} disableHoverableContent>
	<Tooltip.Root bind:open>
		<Tooltip.Trigger>
			{#snippet child({ props })}
				{@render trigger(props)}
			{/snippet}
		</Tooltip.Trigger>
		<Tooltip.Portal>
			<!-- Leaving, it takes no presses: the page under it has them at once (#822). Only while it's drawn: the portal
			     puts what it holds in the page's body, shown or not (#319). -->
			{#if open || tip}
				<div class="contents" inert={!open}>
					<Tooltip.Content
						bind:ref={tip}
						{side}
						sideOffset={6}
						collisionPadding={10}
						class="bg-duvet-tip-bg text-duvet-tip-ink shadow-duvet-float animate-tip-in data-[state=closed]:animate-tip-out pointer-events-none z-[3000] flex max-w-80 items-center gap-2 rounded-lg px-2 py-[5px] text-xs leading-[1.2] font-medium whitespace-nowrap"
					>
						<span class="truncate">{text}</span>
						{#if keys}<span class="text-duvet-tip-dim">{keys}</span>{/if}
					</Tooltip.Content>
				</div>
			{/if}
		</Tooltip.Portal>
	</Tooltip.Root>
</Tooltip.Provider>
