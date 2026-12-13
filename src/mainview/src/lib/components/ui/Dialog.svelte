<script lang="ts">
	import { claimLayer, layerStyle, releaseLayer } from "$lib/overlay-layers";
	import { held } from "$lib/motion";
	import type { Snippet } from "svelte";
	import { AlertDialog } from "bits-ui";
	import { FLOATING_CARD, SCRIM } from "./recipes";

	// A dialog: a question that needs an answer before anything else (delete this, leave that). The sheet's card, in
	// a narrower panel, without a close button: a press outside doesn't answer it, Esc is its Cancel. `actions` holds
	// its buttons, the one that cancels first. While its answer is being carried out it can ignore Esc
	// (`escapeKeydownBehavior="ignore"`); `onOpenAutoFocus` puts the focus in its field when it has one. `body` is
	// what it shows past its sentence, with buttons of its own (the recovery key's), outside what describes it.
	let {
		open = $bindable(false),
		onOpenChange = undefined,
		title,
		class: className = "",
		escapeKeydownBehavior = "close",
		onOpenAutoFocus = undefined,
		children,
		body = undefined,
		actions = undefined,
	}: {
		open?: boolean;
		onOpenChange?: (open: boolean) => void;
		title: string;
		class?: string;
		escapeKeydownBehavior?: "close" | "ignore";
		onOpenAutoFocus?: (event: Event) => void;
		/** What will happen, in a sentence or two. */
		children?: Snippet;
		body?: Snippet;
		actions?: Snippet;
	} = $props();

	// What opens last is in front, whatever opened it (lib/overlay-layers.ts), and it keeps its layer while its card
	// leaves (#822): bits-ui takes the card away once its exit has ended.
	let card = $state<HTMLElement | null>(null);
	const shown = $derived(open || card !== null);
	const layer = $derived(shown ? claimLayer() : 0);
	$effect(() => {
		const mine = layer;
		if (mine) return () => releaseLayer(mine);
	});
</script>

<AlertDialog.Root bind:open {onOpenChange}>
	<AlertDialog.Portal>
		<!-- Leaving, the scrim and the card take no presses: the page under them has them at once (#822). -->
		<AlertDialog.Overlay style={layerStyle(layer)} inert={!open} class={SCRIM} />
		<AlertDialog.Content
			bind:ref={card}
			style={layerStyle(layer)}
			inert={!open}
			{escapeKeydownBehavior}
			{onOpenAutoFocus}
			class="{FLOATING_CARD} animate-sheet-in data-[state=closed]:animate-sheet-out text-duvet-ink fixed top-1/2 left-1/2 z-[900] flex max-h-[84%] w-[min(400px,calc(100%-48px))] -translate-x-1/2 -translate-y-1/2 flex-col gap-3 rounded-3xl p-[15px] outline-none {className}"
		>
			<!-- Drawn as its child, so that bits-ui lifts its lock on the page as the dialog starts to close, not once its
			     card has gone; what it says is held as it was while it leaves (lib/motion.ts). -->
			{#snippet child({ props })}
				<div {...props}>
					{#if open}
						<div class="contents" out:held>
							<AlertDialog.Title class="font-serif-lg text-[21px] leading-[1.2] font-normal tracking-[-0.01em]">
								{title}
							</AlertDialog.Title>
							{#if children}
								<AlertDialog.Description class="text-duvet-ink2 font-content text-[13.5px] leading-[1.4] hyphens-auto">
									{@render children()}
								</AlertDialog.Description>
							{/if}
							{@render body?.()}
							{#if actions}
								<!-- A button a longer language leaves no room for beside the others goes to a line of its own, at the
								     right (#562). -->
								<div class="mt-2 flex flex-wrap items-center justify-end gap-2">
									{@render actions()}
								</div>
							{/if}
						</div>
					{/if}
				</div>
			{/snippet}
		</AlertDialog.Content>
	</AlertDialog.Portal>
</AlertDialog.Root>
