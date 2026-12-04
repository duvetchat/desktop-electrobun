<script lang="ts">
	import type { Snippet } from "svelte";
	import type { MemberOnSidebar } from "$lib/types";
	import StatusDot from "$lib/components/StatusDot.svelte";
	import { presenceRing, presenceSize } from "./recipes";

	// A person's picture, a circle (a bot's is a rounded square), with their presence at its bottom right when
	// `status` is given: the dot every avatar of its size has (presenceSize, presenceRing: recipes.ts, #773), its colour
	// reaching 1 px past the avatar's edge, ringed in the color of what's behind it (`ring`, any CSS color; the page's
	// by default). Online is the live green, idle the warning color, do not disturb the danger color with a bar across,
	// each drawn by StatusDot as every status dot is; offline is a hollow ring, and someone only on their phone gets the
	// phone the app draws. The picture is `src`, or the caller's own drawing as children (a face for someone without
	// one).
	let {
		src = undefined,
		name = "",
		size = 32,
		bot = false,
		status = undefined,
		mobileOnly = false,
		ring = "var(--duvet-bg)",
		class: className = "",
		children = undefined,
	}: {
		src?: string | null;
		/** The picture's alternative text; empty when the name is written beside it. */
		name?: string;
		size?: number;
		bot?: boolean;
		status?: MemberOnSidebar["status"];
		mobileOnly?: boolean;
		ring?: string;
		class?: string;
		children?: Snippet;
	} = $props();

	const dot = $derived(presenceSize(size));
	const ringWidth = $derived(presenceRing(size));
</script>

<span class="relative inline-block shrink-0 align-middle {className}" style="width: {size}px; height: {size}px;">
	<span class="bg-duvet-secondary-fill block size-full overflow-hidden {bot ? 'rounded-[28%]' : 'rounded-full'}">
		{#if children}
			{@render children()}
		{:else if src}
			<img {src} alt={name} class="block size-full object-cover" draggable="false" loading="lazy" />
		{/if}
	</span>
	{#if status === "offline" && !mobileOnly}
		<span
			class="absolute -right-px -bottom-px rounded-full"
			style="width: {dot}px; height: {dot}px; background: {ring}; box-shadow: 0 0 0 {ringWidth}px {ring}, inset 0 0 0 2px var(--duvet-ink2);"
		></span>
	{:else if status}
		<!-- StatusDot's ring is a border inside its width, where the hollow ring's is a shadow outside it: it stands the
		     ring's width further out, so its colour too reaches 1 px past the avatar's edge. -->
		<span class="absolute flex" style="right: {-1 - ringWidth}px; bottom: {-1 - ringWidth}px; color: {ring};">
			<StatusDot {status} {mobileOnly} avatar={size} />
		</span>
	{/if}
</span>
