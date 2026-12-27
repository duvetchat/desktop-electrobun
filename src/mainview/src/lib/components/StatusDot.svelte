<script lang="ts">
	import { statusDotClass } from "$lib/status";
	import type { MemberOnSidebar } from "$lib/types";
	import {
		PRESENCE_DOTS,
		PRESENCE_DOTS_ALONE,
		PRESENCE_HOLLOW,
		PRESENCE_HOLLOW_ALONE,
		PRESENCE_SIZES,
		PRESENCE_SIZES_ALONE,
		type PresenceAvatar,
	} from "$lib/components/ui/recipes";
	import { screenCut, statusCut } from "$lib/components/ui/cut-outs";

	// A status: a dot, or a phone for someone connected only from the mobile app (isMobileOnly in lib/status.ts), drawn
	// as the mobile app draws it. Do not disturb puts a bar across the dot, or across the phone's screen, so shape still
	// tells it from online (#773), away is a moon (#775), and offline is hollow: a ring of the second ink round a hole
	// (PRESENCE_HOLLOW). On an avatar (`avatar`, its size) it has the size and the ring every avatar of that size gives
	// it (PRESENCE_DOTS: ui/recipes.ts), the ring a border inside its width; alone, beside a status's name, it has no
	// ring, and the size of where it stands (`alone`, PRESENCE_DOTS_ALONE). class places it.
	// All of it but the status's colour is a hole, whatever is behind it shows through (#843): the ring, the bar, what
	// the moon leaves, the phone's screen and the hollow's middle. Whoever puts it on an avatar cuts its place out of
	// that avatar (presenceCut: ui/cut-outs.ts).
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
	const drawn = $derived(avatar === undefined ? PRESENCE_SIZES_ALONE[alone] : PRESENCE_SIZES[avatar]);
	const mark = $derived(mobileOnly ? screenCut(status, drawn) : statusCut(status, drawn));
</script>

{#if mobileOnly}
	<span class="flex aspect-[2/3] border-transparent {size} {className}">
		<span class="flex-1 rounded-[25%/15%] {statusDotClass(status)}" style="clip-path: {mark};"></span>
	</span>
{:else if status === "offline"}
	<!-- Hollow: the second ink inside its ring (an inset shadow is drawn inside the border), round nothing -->
	<span class="flex aspect-square rounded-full border-transparent {hollow} {size} {className}"></span>
{:else}
	<!-- The status's colour stops inside the ring (bg-clip-padding), which shows what's behind it -->
	<span
		class="flex aspect-square rounded-full border-transparent bg-clip-padding {statusDotClass(
			status,
		)} {size} {className}"
		style={mark && `clip-path: ${mark};`}
	></span>
{/if}
