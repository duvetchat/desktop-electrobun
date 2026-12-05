<script lang="ts">
	import type { Snippet } from "svelte";
	import type { HTMLAttributes } from "svelte/elements";
	import { cubicIn } from "svelte/easing";
	import { fly } from "svelte/transition";
	import { motionMs } from "$lib/motion";
	import { FLOATING_CARD } from "$lib/components/ui/recipes";

	// A notice: what drops in at the top of the window when something happens elsewhere (a mention, a message, an
	// incoming call). This is its frame alone, the floating card with 18 px corners, arriving on the spring; what it says and does
	// is its content's. MentionNotices stacks the mentions' and takes a call's above them (its `children`).
	let {
		class: className = "",
		children,
		...rest
	}: Omit<HTMLAttributes<HTMLDivElement>, "class"> & { class?: string; children: Snippet } = $props();
</script>

<!-- It leaves as it came, up and away (#822), the last one too: the stack waits for it. -->
<div
	{...rest}
	out:fly|global={{ y: -20, duration: motionMs(180), easing: cubicIn }}
	class="{FLOATING_CARD} animate-notice-in text-duvet-ink pointer-events-auto flex items-start rounded-[18px] text-left {className}"
>
	{@render children()}
</div>
