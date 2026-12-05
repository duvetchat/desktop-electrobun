<script lang="ts">
	import type { Snippet } from "svelte";
	import type { MemberOnSidebar } from "$lib/types";
	import StatusDot from "$lib/components/StatusDot.svelte";
	import { PRESENCE_DOTS, type PresenceAvatar } from "./recipes";

	// A person's picture, a circle (a bot's is a rounded square), with their presence at its bottom right when
	// `status` is given: the dot every avatar of its size has (PRESENCE_DOTS: recipes.ts, #773), its colour reaching
	// 1 px past the avatar's edge, ringed in the color of what's behind it (`ring`, any CSS color; the page's by
	// default). Online is the live green, idle the warning color, do not disturb the danger color with a bar across,
	// each drawn by StatusDot as every status dot is; offline is a hollow ring, and someone only on their phone gets the
	// phone the app draws. The picture is `src`, or the caller's own drawing as children (a face for someone without
	// one). Its size is one PRESENCE_DOTS has, as any avatar can be given a presence.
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
		size?: PresenceAvatar;
		bot?: boolean;
		status?: MemberOnSidebar["status"];
		mobileOnly?: boolean;
		ring?: string;
		class?: string;
		children?: Snippet;
	} = $props();

	const dot = $derived(PRESENCE_DOTS[size]);
</script>

<span class="relative inline-block shrink-0 align-middle {className}" style="width: {size}px; height: {size}px;">
	<span class="bg-duvet-secondary-fill block size-full overflow-hidden {bot ? 'rounded-[28%]' : 'rounded-full'}">
		{#if children}
			{@render children()}
		{:else if src}
			<img {src} alt={name} class="block size-full object-cover" draggable="false" loading="lazy" />
		{/if}
	</span>
	{#if status}
		<!-- Every presence, offline's too, stands 3 px past the avatar's corner: its ring, a 2 px border inside its width,
		     and 1 px more, so its colour reaches 1 px past the avatar's edge. shortcut: one place for a 2 px ring, which
		     every avatar but a profile's 80 px one has; give the place its ring's width if an Avatar ever draws that one. -->
		<span class="absolute -right-[3px] -bottom-[3px] flex" style="color: {ring};">
			{#if status === "offline" && !mobileOnly}
				<!-- A hollow ring of the second ink, inside the ring of what's behind the avatar -->
				<span
					class="aspect-square rounded-full border-current bg-current shadow-[inset_0_0_0_2px_var(--duvet-ink2)] {dot}"
				></span>
			{:else}
				<StatusDot {status} {mobileOnly} avatar={size} />
			{/if}
		</span>
	{/if}
</span>
