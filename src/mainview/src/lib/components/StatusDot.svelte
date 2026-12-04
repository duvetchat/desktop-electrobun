<script lang="ts">
	import { statusDotClass } from "$lib/status";
	import type { MemberOnSidebar } from "$lib/types";
	import { PRESENCE_DOT, presenceRing, presenceSize } from "$lib/components/ui/recipes";

	// A status: a dot, or a phone for someone connected only from the mobile app (isMobileOnly in lib/status.ts), drawn
	// as the mobile app draws it. Do not disturb puts a bar across the dot, or across the phone's screen, so shape still
	// tells it from online (#773). On an avatar (`avatar`, its size) it has the size and the ring every avatar of that
	// size gives it (presenceSize, presenceRing: ui/recipes.ts), the ring a border inside its width; alone, beside a
	// status's name, it is the 8 px dot with no ring (PRESENCE_DOT). class places it and gives its text colour, which is
	// what's behind it (text-duvet-sunk): the colour of its ring, of the bar and of the phone's screen. The phone is as
	// wide as the dot and half as tall again, in the status's colour, with a deeper edge below its screen than above.
	let {
		status,
		mobileOnly = false,
		avatar = undefined,
		class: className = "",
	}: { status: MemberOnSidebar["status"]; mobileOnly?: boolean; avatar?: number; class?: string } = $props();

	const ring = $derived(avatar === undefined ? 0 : presenceRing(avatar));
	const width = $derived((avatar === undefined ? PRESENCE_DOT : presenceSize(avatar)) + 2 * ring);
</script>

{#if mobileOnly}
	<span
		class="flex aspect-[2/3] rounded-[30%/20%] border-current bg-current {className}"
		style="width: {width}px; border-width: {ring}px;"
	>
		<!-- The screen's edges go by the phone's width, as padding does -->
		<span class="flex flex-1 rounded-[25%/15%] px-[18%] pt-[20%] pb-[45%] {statusDotClass(status)}">
			<span class="flex flex-1 items-center justify-center rounded-[1px] bg-current">
				{#if status === "dnd"}<span class="h-0.5 w-[62.5%] {statusDotClass(status)}"></span>{/if}
			</span>
		</span>
	</span>
{:else}
	<!-- The status's colour stops inside the ring (bg-clip-padding), so none of it shows round the ring's edge -->
	<span
		class="flex aspect-square items-center justify-center rounded-full border-current bg-clip-padding {statusDotClass(
			status,
		)} {className}"
		style="width: {width}px; border-width: {ring}px;"
	>
		<!-- Do not disturb's bar across its middle, about half its width, in the colour of what's behind it, as the ring -->
		{#if status === "dnd"}<span class="h-0.5 w-[52%] shrink-0 rounded-[1px] bg-current"></span>{/if}
	</span>
{/if}
