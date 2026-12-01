<script lang="ts">
	import type { Snippet } from "svelte";
	import {
		ArrowUpRight,
		MonitorUp,
		PhoneCall,
		PhoneOff,
		SignalHigh,
		SignalLow,
		SignalMedium,
		Video,
	} from "@lucide/svelte";
	import ContextMenu from "$lib/components/ui/ContextMenu.svelte";
	import MenuItem from "$lib/components/ui/MenuItem.svelte";
	import { t } from "$lib/i18n";
	import FaceStack from "$lib/components/FaceStack.svelte";
	import ServerVoiceMark from "$lib/components/ServerVoiceMark.svelte";
	import MediaButton from "$lib/components/MediaButton.svelte";
	import Tooltip from "$lib/components/ui/Tooltip.svelte";
	import {
		isLive,
		leaveLabel,
		liveLabel,
		mediaTitle,
		openPlaceLabel,
		pingLabel,
		pingLevel,
		type MediaActions,
		type MediaState,
	} from "$lib/media-state";

	// The voice the user is in, as the call panel's first row (MediaPanel.svelte): the signal's mark, whose tooltip is
	// the ping; where they're connected, which opens that voice room or call, with a mark while someone's screen or
	// camera is on there; who is there, ringed while they speak; and Disconnect. It draws the
	// state it's given, the stores' in the main window and the mirrored one in the pop-out. It was UserStatusBar's voice
	// pill and the Now section's voice dock until the redesign (#357).
	let {
		state: media,
		actions,
		trailing = undefined,
	}: {
		state: MediaState;
		actions: MediaActions;
		/** What sits before Disconnect: the pop-out's button in the sidebar. */
		trailing?: Snippet;
	} = $props();

	const inCall = $derived(media.place?.kind === "call");
	const level = $derived(inCall ? "fine" : pingLevel(media.ping));
	// The mark's colours: live under 100 ms, the warning colour under 250 ms, the destructive one beyond.
	const TILE = {
		fine: "bg-duvet-alive/14 text-duvet-alive-text",
		slow: "bg-duvet-warn/15 text-duvet-warn",
		poor: "bg-duvet-danger/15 text-duvet-danger",
	};
	const leave = $derived(leaveLabel(media));
</script>

<!-- A right-click opens the voice room or call, as the place's click does, and leaves it, as Disconnect does (#445). -->
<ContextMenu>
	{#snippet target(props)}
		<div {...props} class="flex items-center gap-2">
			<Tooltip text={pingLabel(media)} side="top">
				{#snippet trigger(props)}
					<span
						{...props}
						class="grid size-[30px] shrink-0 place-items-center rounded-[10px] {isLive(media)
							? TILE[level]
							: 'bg-duvet-secondary-fill text-duvet-ink2'}"
					>
						{#if inCall}
							<PhoneCall size={16} />
						{:else if level === "poor"}
							<SignalLow size={16} />
						{:else if level === "slow"}
							<SignalMedium size={16} />
						{:else}
							<SignalHigh size={16} />
						{/if}
					</span>
				{/snippet}
			</Tooltip>
			<button
				type="button"
				class="group flex min-w-0 flex-1 items-center gap-2 rounded-lg text-left"
				aria-label={openPlaceLabel(media)}
				onclick={actions.openPlace}
			>
				<span class="flex min-w-0 flex-1 flex-col gap-px">
					<span
						class="flex min-w-0 items-center gap-1 text-[12.5px] leading-[1.25] font-semibold {isLive(media)
							? 'text-duvet-alive-text'
							: 'text-duvet-ink2'}"
					>
						<span class="truncate" role="status">{mediaTitle(media)}</span>
						<!-- A moderator's mute or deafen of the user's own voice (MuteMembers) -->
						{#if media.serverMuted}<ServerVoiceMark kind="muted" size={10} />{/if}
						{#if media.serverDeafened}<ServerVoiceMark kind="deafened" size={10} />{/if}
						{#if media.live}
							<span class="shrink-0" title={liveLabel(media.live)} data-live={media.live}>
								{#if media.live === "screen"}<MonitorUp size={13} aria-hidden="true" />{:else}<Video
										size={13}
										aria-hidden="true"
									/>{/if}
								<span class="sr-only">{liveLabel(media.live)}</span>
							</span>
						{/if}
					</span>
					<span
						class="text-duvet-ink2 group-hover:text-duvet-ink truncate text-[11.5px] leading-[1.25] group-hover:underline"
						>{media.place?.where ?? ""}</span
					>
				</span>
				{#if media.faces.length > 0}
					<span class="hidden shrink-0 @[13rem]:flex">
						<FaceStack faces={media.faces} more={media.more} size={18} ring="ring-duvet-sb-ring" />
					</span>
				{/if}
			</button>
			{@render trailing?.()}
			<MediaButton label={leave} tone="leave" shape="square" onclick={actions.disconnect}>
				<PhoneOff size={15} />
			</MediaButton>
		</div>
	{/snippet}
	{#if media.place}
		<MenuItem icon={ArrowUpRight} onSelect={actions.openPlace}>
			{t("call_open_place", { place: media.place.where })}
		</MenuItem>
	{/if}
	<MenuItem icon={PhoneOff} danger onSelect={actions.disconnect}>{leave}</MenuItem>
</ContextMenu>
