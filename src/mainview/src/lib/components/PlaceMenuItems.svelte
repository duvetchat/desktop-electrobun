<script lang="ts">
	import { ArrowUpRight, PhoneOff } from "@lucide/svelte";
	import MenuItem from "$lib/components/ui/MenuItem.svelte";
	import { t } from "$lib/i18n";
	import { leaveLabel, type MediaActions, type MediaState } from "$lib/media-state";

	// The voice the user is in, on a right-click (#445): its room or call opens, as the place's own button does, and Leave
	// takes them out of it, as Disconnect does. The call panel's place row (VoiceStatus.svelte) and the folded edge's
	// media controls (MediaControls.svelte, #753) have it, from the state they draw.
	let { state: media, actions }: { state: MediaState; actions: MediaActions } = $props();
</script>

{#if media.place}
	<MenuItem icon={ArrowUpRight} onSelect={actions.openPlace}>
		{t("call_open_place", { place: media.place.where })}
	</MenuItem>
{/if}
<MenuItem icon={PhoneOff} danger onSelect={actions.disconnect}>{leaveLabel(media)}</MenuItem>
