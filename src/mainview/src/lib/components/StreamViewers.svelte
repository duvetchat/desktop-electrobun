<script lang="ts">
	import { Eye } from "@lucide/svelte";
	import { LinkPreview } from "bits-ui";
	import UserAvatar from "$lib/components/UserAvatar.svelte";
	import { FLOATING_CARD } from "$lib/components/ui/recipes";
	import { t } from "$lib/i18n";
	import { formatNumber } from "$lib/i18n/format";
	import type { VoicePerson } from "$lib/voice-place";

	// The eye on a screen share: how many watch it, and who, on hover or focus (desktop#299). A click on it does nothing
	// more, and doesn't reach the tile under it.
	let { viewers, meId }: { viewers: VoicePerson[]; meId?: string } = $props();

	let open = $state(false);
</script>

<LinkPreview.Root bind:open openDelay={150} closeDelay={150}>
	<LinkPreview.Trigger onclick={(e: MouseEvent) => e.stopPropagation()}>
		{#snippet child({ props })}
			<button
				{...props}
				type="button"
				aria-label={t("call_stream_viewers_label", { count: viewers.length })}
				class="bg-duvet-media-scrim text-duvet-media-ink flex shrink-0 items-center gap-1 rounded-[10px] px-2.5 py-[5px] text-xs leading-[1.2] font-semibold tabular-nums"
			>
				<Eye size={13} />
				{formatNumber(viewers.length)}
			</button>
		{/snippet}
	</LinkPreview.Trigger>
	<LinkPreview.Portal>
		<!-- Leaving, it takes no presses: the page under it has them at once (#822). -->
		<div class="contents" inert={!open}>
			<LinkPreview.Content
				side="bottom"
				align="start"
				sideOffset={6}
				collisionPadding={10}
				class="{FLOATING_CARD} text-duvet-ink animate-float-in data-[state=closed]:animate-float-out rounded-panel z-[1000] w-56 overflow-hidden p-[5px]"
			>
				{#if viewers.length}
					<p class="text-duvet-ink2 px-2 pt-1 pb-1.5 text-[11.5px] leading-none font-semibold">
						{t("call_stream_viewers_heading", { count: viewers.length })}
					</p>
					<ul class="flex max-h-60 flex-col overflow-y-auto">
						{#each viewers as viewer (viewer.id)}
							<li class="rounded-tile flex min-h-8 items-center gap-2.5 px-2 text-[13px] font-medium">
								<UserAvatar src={viewer.src} name={viewer.name} size={20} />
								<span class="truncate">{viewer.id === meId ? t("call_you") : viewer.name}</span>
							</li>
						{/each}
					</ul>
				{:else}
					<p class="text-duvet-ink2 px-2 py-1.5 text-[13px]">{t("call_stream_no_viewers")}</p>
				{/if}
			</LinkPreview.Content>
		</div>
	</LinkPreview.Portal>
</LinkPreview.Root>
