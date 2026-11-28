<script lang="ts">
	import { GRADIENT, SIDE, TILE_RADIUS, shape } from "$lib/duvet-code";
	import UserAvatar from "$lib/components/UserAvatar.svelte";

	// A person's Duvet code ($lib/duvet-code): their user ID as a QR, in Duvet's gradient on a white tile, with their
	// avatar in its centre. White in either theme: a scanner reads dark on light, and not every one reads the reverse.
	let {
		id,
		name,
		avatar = null,
		label,
		size = 168,
	}: {
		/** The person's user ID, which the code holds. */
		id: string;
		/** Their name, for their avatar's stand-in when they have no picture. */
		name: string;
		avatar?: string | null;
		/** What a screen reader says the code is. */
		label: string;
		/** The tile's side, in pixels. */
		size?: number;
	} = $props();

	const uid = $props.id();
	const drawn = $derived(shape(id));
	const face = $derived((2 * drawn.avatar.r * size) / SIDE);
</script>

<div
	role="img"
	aria-label={label}
	class="shadow-duvet-prism bg-fixed-white relative shrink-0"
	style="width: {size}px; height: {size}px; border-radius: {(TILE_RADIUS * size) / SIDE}px"
>
	<svg viewBox="0 0 {SIDE} {SIDE}" class="block size-full" aria-hidden="true">
		<defs>
			<linearGradient id="{uid}-fill" x1="0" y1="0" x2="1" y2="1">
				{#each GRADIENT as stop (stop.at)}
					<stop offset={stop.at} stop-color={stop.color} />
				{/each}
			</linearGradient>
		</defs>
		<path d={drawn.path} fill="url(#{uid}-fill)" />
	</svg>
	<!-- Centred by a box of its own: UserAvatar sets its own position, inline, which a class of its can't move. -->
	<div class="pointer-events-none absolute inset-0 grid place-items-center">
		<UserAvatar src={avatar} {name} size={face} />
	</div>
</div>
