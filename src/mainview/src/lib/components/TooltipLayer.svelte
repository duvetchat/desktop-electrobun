<script lang="ts">
	import { onMount } from "svelte";
	import { Tooltip } from "bits-ui";
	import { followTips, type Tip } from "$lib/tips";

	// The page's one tooltip (#843, DESIGN-MAP.md S-43), for every control: lib/tips.ts says what it shows and when. It
	// sits 7 px from its control, centred on it, and flips when there's no room; its arrow ends 2 px from the control and
	// points at it, also where a window's edge moves the tooltip off its centre. A small card, in both themes (--duvet-tip-*), its edge a
	// border the arrow carries on.

	let open = $state(false);
	// What it says and of which control, kept while it leaves.
	let tip = $state.raw<Tip | null>(null);
	// The tooltip while it's drawn, its exit included: bits-ui takes it away once its exit has ended (#822).
	let panel = $state<HTMLElement | null>(null);

	onMount(() =>
		followTips(window, (next) => {
			open = next !== null;
			if (next) tip = next;
		}),
	);

	// A control that goes takes its place with it: the tooltip leaves from where the control last was.
	const anchor = $derived.by(() => {
		const control = tip?.anchor;
		if (!control) return null;
		let box = control.getBoundingClientRect();
		return {
			contextElement: control,
			getBoundingClientRect: () => {
				if (control.getClientRects().length > 0) box = control.getBoundingClientRect();
				return box;
			},
		};
	});
</script>

<Tooltip.Provider disableHoverableContent>
	<Tooltip.Root bind:open>
		<Tooltip.Portal>
			<!-- Only while it's drawn: the portal puts what it holds in the page's body, shown or not (#319). -->
			{#if tip && (open || panel)}
				<div class="contents" inert={!open}>
					<!-- It never takes a press or an Escape of what's under it: those are the page's, and end it (lib/tips.ts). -->
					<Tooltip.Content
						bind:ref={panel}
						role="tooltip"
						customAnchor={anchor}
						side={tip.side}
						sideOffset={1}
						collisionPadding={6}
						arrowPadding={8}
						interactOutsideBehavior="defer-otherwise-ignore"
						escapeKeydownBehavior="defer-otherwise-ignore"
						class="bg-duvet-tip-bg text-duvet-tip-ink border-duvet-line shadow-duvet-float animate-tip-in data-[state=closed]:animate-tip-out pointer-events-none z-[3000] flex max-w-80 items-center gap-2 rounded-lg border px-[7px] py-1 text-xs leading-[1.2] font-medium"
					>
						<span class="min-w-0 break-words whitespace-pre-line">{tip.text}</span>
						{#if tip.keys}<span class="text-duvet-tip-dim shrink-0">{tip.keys}</span>{/if}
						<Tooltip.Arrow>
							{#snippet child({ props })}
								<!-- bits-ui hides an arrow that can't be at its control's centre: near a window's edge this one still
								     points at the control, off its centre. It goes 1 px up, over the border at its base. -->
								<span {...props} style="{props.style}; visibility: visible;">
									<svg
										width="12"
										height="6"
										viewBox="0 0 12 6"
										class="block -translate-y-px overflow-visible"
										aria-hidden="true"
									>
										<path d="M0 0 L5.2 5.2 Q6 6 6.8 5.2 L12 0 Z" class="fill-duvet-tip-bg" />
										<path d="M.5 .5 L5.2 5.2 Q6 6 6.8 5.2 L11.5 .5" class="stroke-duvet-line fill-none" />
									</svg>
								</span>
							{/snippet}
						</Tooltip.Arrow>
					</Tooltip.Content>
				</div>
			{/if}
		</Tooltip.Portal>
	</Tooltip.Root>
</Tooltip.Provider>
