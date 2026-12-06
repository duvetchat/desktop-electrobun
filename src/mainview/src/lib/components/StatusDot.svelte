<script lang="ts">
	import { statusDotClass } from "$lib/status";
	import type { MemberOnSidebar } from "$lib/types";
	import {
		PRESENCE_DOTS,
		PRESENCE_DOTS_ALONE,
		PRESENCE_HOLLOW,
		PRESENCE_HOLLOW_ALONE,
		type PresenceAvatar,
	} from "$lib/components/ui/recipes";

	// A status: a dot, or a phone for someone connected only from the mobile app (isMobileOnly in lib/status.ts), drawn
	// as the mobile app draws it. Do not disturb puts a bar across the dot, or across the phone's screen, so shape still
	// tells it from online (#773), away is a moon (#775), and offline is hollow: a ring of the second ink round a hole of
	// what's behind it
	// (PRESENCE_HOLLOW). On an avatar (`avatar`, its size) it has the size and the ring every avatar of that size gives
	// it (PRESENCE_DOTS: ui/recipes.ts), the ring a border inside its width; alone, beside a status's name, it has no
	// ring, and the size of where it stands (`alone`, PRESENCE_DOTS_ALONE). class places it and gives its text colour,
	// which is what's behind it (text-duvet-sunk): the colour of its ring, of the bar, of the phone's screen and of the
	// hollow's hole.
	// The phone is as wide as the dot and half as tall again, in the status's colour, with a deeper edge below its screen
	// than above.
	let {
		status,
		mobileOnly = false,
		avatar = undefined,
		alone = "line",
		class: className = "",
	}: {
		status: MemberOnSidebar["status"];
		mobileOnly?: boolean;
		avatar?: PresenceAvatar;
		alone?: keyof typeof PRESENCE_DOTS_ALONE;
		class?: string;
	} = $props();

	const size = $derived(avatar === undefined ? PRESENCE_DOTS_ALONE[alone] : PRESENCE_DOTS[avatar]);
	const hollow = $derived(avatar === undefined ? PRESENCE_HOLLOW_ALONE[alone] : PRESENCE_HOLLOW[avatar]);
</script>

{#if mobileOnly}
	<span class="flex aspect-[2/3] rounded-[30%/20%] border-current bg-current {size} {className}">
		<!-- The screen's edges go by the phone's width, as padding does -->
		<span class="flex flex-1 rounded-[25%/15%] px-[18%] pt-[20%] pb-[45%] {statusDotClass(status)}">
			<span class="flex flex-1 items-center justify-center rounded-[1px] bg-current">
				{#if status === "dnd"}<span class="h-0.5 w-[62.5%] {statusDotClass(status)}"></span>{/if}
			</span>
		</span>
	</span>
{:else if status === "offline"}
	<!-- Hollow: its ring, then the second ink inside it (an inset shadow is drawn inside the border), round a hole of the
	     ring's colour, what's behind it -->
	<span class="flex aspect-square rounded-full border-current bg-current {hollow} {size} {className}"></span>
{:else}
	<!-- The status's colour stops inside the ring (bg-clip-padding), so none of it shows round the ring's edge -->
	<span
		class="flex aspect-square items-center justify-center rounded-full border-current bg-clip-padding {status === 'idle'
			? 'overflow-hidden'
			: ''} {statusDotClass(status)} {size} {className}"
	>
		<!-- Do not disturb's bar across its middle, about half its width, in the colour of what's behind it, as the ring -->
		{#if status === "dnd"}<span class="h-0.5 w-[52%] shrink-0 rounded-[1px] bg-current"></span>{/if}
		<!-- Away's moon: a circle of what's behind it covers the dot from 44% of its width, as the status pill's frame
		     draws it (#775) -->
		{#if status === "idle"}<span class="size-full shrink-0 translate-x-[44%] rounded-full bg-current"></span>{/if}
	</span>
{/if}
