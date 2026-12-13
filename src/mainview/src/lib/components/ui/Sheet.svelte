<script lang="ts">
	import { claimLayer, layerStyle, releaseLayer } from "$lib/overlay-layers";
	import { held } from "$lib/motion";
	import type { Snippet } from "svelte";
	import { Dialog } from "bits-ui";
	import { X } from "@lucide/svelte";
	import { t } from "$lib/i18n";
	import { FLOATING_CARD, SCRIM, iconButtonClass } from "./recipes";

	// A sheet: a card in the middle of the window, over a scrim, for a task with a few fields (a new chat, an
	// invite, a new room). A press on the scrim or Esc closes it. Its title is in Fraunces; `foot` holds its buttons,
	// the first pushed to the left. `lead` sits before the title (whose form it is). A sheet whose fields would be
	// lost says so: `interactOutsideBehavior="ignore"` keeps it open under a press on the scrim, and a busy one
	// ignores Esc too. `onOpenAutoFocus` puts the focus where the task starts, instead of on the close button.
	let {
		open = $bindable(false),
		onOpenChange = undefined,
		title,
		description = undefined,
		closeLabel = undefined,
		class: className = "",
		interactOutsideBehavior = "close",
		escapeKeydownBehavior = "close",
		onOpenAutoFocus = undefined,
		onCloseAutoFocus = undefined,
		lead = undefined,
		children,
		foot = undefined,
	}: {
		open?: boolean;
		onOpenChange?: (open: boolean) => void;
		title: string;
		description?: string;
		closeLabel?: string;
		class?: string;
		interactOutsideBehavior?: "close" | "ignore";
		escapeKeydownBehavior?: "close" | "ignore";
		onOpenAutoFocus?: (event: Event) => void;
		onCloseAutoFocus?: (event: Event) => void;
		lead?: Snippet;
		children: Snippet;
		foot?: Snippet;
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

<Dialog.Root bind:open {onOpenChange}>
	<Dialog.Portal>
		<!-- Leaving, the scrim and the card take no presses: the page under them has them at once (#822). -->
		<Dialog.Overlay style={layerStyle(layer)} inert={!open} class={SCRIM} />
		<Dialog.Content
			bind:ref={card}
			style={layerStyle(layer)}
			inert={!open}
			{interactOutsideBehavior}
			{escapeKeydownBehavior}
			{onOpenAutoFocus}
			{onCloseAutoFocus}
			class="{FLOATING_CARD} animate-sheet-in data-[state=closed]:animate-sheet-out text-duvet-ink fixed top-1/2 left-1/2 z-[900] flex max-h-[84%] w-[min(520px,calc(100%-48px))] -translate-x-1/2 -translate-y-1/2 flex-col gap-3 rounded-3xl p-[15px] outline-none {className}"
		>
			<!-- Drawn as its child, so that bits-ui lifts its lock on the page as the sheet starts to close, not once its
			     card has gone; what it shows is held as it was while it leaves (lib/motion.ts). -->
			{#snippet child({ props })}
				<div {...props}>
					{#if open}
						<div class="contents" out:held>
							<div class="flex items-center gap-2">
								{@render lead?.()}
								<Dialog.Title
									class="font-serif-lg min-w-0 flex-1 text-[21px] leading-[1.2] font-normal tracking-[-0.01em]"
								>
									{title}
								</Dialog.Title>
								<Dialog.Close aria-label={closeLabel ?? t("shell_close")} class={iconButtonClass()}>
									<X size={16} />
								</Dialog.Close>
							</div>
							{#if description}
								<Dialog.Description class="text-duvet-ink2 -mt-1.5 text-[13px] hyphens-auto"
									>{description}</Dialog.Description
								>
							{/if}
							{@render children()}
							{#if foot}
								<!-- Buttons a longer language leaves no room for beside the others go to a line of their own, at
								     the right (#562). -->
								<div class="mt-1 flex flex-wrap items-center justify-end gap-2 [&>:first-child]:mr-auto">
									{@render foot()}
								</div>
							{/if}
						</div>
					{/if}
				</div>
			{/snippet}
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
