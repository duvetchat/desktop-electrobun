<script lang="ts">
	import type { Snippet } from "svelte";
	import type { MemberOnSidebar } from "$lib/types";
	import StatusDot from "$lib/components/StatusDot.svelte";
	import { presenceCut } from "./cut-outs";
	import type { PresenceAvatar } from "./recipes";

	// A person's picture, a circle (a bot's is a rounded square), with their presence at its bottom right when
	// `status` is given: the dot every avatar of its size has (PRESENCE_DOTS: recipes.ts, #773), its colour reaching
	// 1 px past the avatar's edge, with a gap round it cut out of the picture (presenceCut: cut-outs.ts, #843). Online is
	// the live green, idle the warning color, do not disturb the danger color with a bar across, each drawn by StatusDot
	// as every status dot is; offline is a hollow ring, and someone only on their phone gets the phone the app draws. The
	// picture is `src`, or the caller's own drawing as children (a face for someone without one). Its size is one
	// PRESENCE_DOTS has, as any avatar can be given a presence. While they speak (`speaking`), a green ring is round it,
	// which the dot's gap cuts too.
	let {
		src = undefined,
		name = "",
		size = 32,
		bot = false,
		status = undefined,
		mobileOnly = false,
		speaking = false,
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
		speaking?: boolean;
		class?: string;
		children?: Snippet;
	} = $props();

	// Every presence, offline's too, stands 3 px past the avatar's corner: its ring, a 2 px border inside its width, and
	// 1 px more, so its colour reaches 1 px past the avatar's edge. shortcut: one place for a 2 px ring, which every
	// avatar but a profile's 80 px one has; give the place its ring's width if an Avatar ever draws that one.
	const PAST = { right: 3, bottom: 3 };
	const SPEAKING_RING = 2;
	const cut = $derived(status && `clip-path: ${presenceCut(size, PAST, mobileOnly, SPEAKING_RING)};`);
</script>

<span class="relative inline-block shrink-0 align-middle {className}" style="width: {size}px; height: {size}px;">
	<span
		class="bg-duvet-secondary-fill ring-duvet-alive block size-full overflow-hidden transition-shadow duration-200 motion-reduce:transition-none {bot
			? 'rounded-[28%]'
			: 'rounded-full'} {speaking ? 'ring-2' : ''}"
		style={cut}
	>
		{#if children}
			{@render children()}
		{:else if src}
			<img {src} alt={name} class="block size-full object-cover" draggable="false" loading="lazy" />
		{/if}
	</span>
	{#if status}
		<span class="absolute -right-[3px] -bottom-[3px] flex">
			<StatusDot {status} {mobileOnly} avatar={size} />
		</span>
	{/if}
</span>
