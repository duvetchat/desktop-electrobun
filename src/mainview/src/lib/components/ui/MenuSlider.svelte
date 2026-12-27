<script lang="ts">
	import { DropdownMenu } from "bits-ui";
	import Slider from "$lib/components/settings/Slider.svelte";
	import { formatNumber } from "$lib/i18n/format";
	import { OVERLINE } from "./recipes";

	// A menu's slider, in percent, inside a Menu, a ContextMenu or a MenuSub: its name and value over its bar. The bar is
	// an item of the menu, so Up and Down reach it and leave it as any other; Left and Right move it, and stop there, as
	// Left would close a submenu. Nothing here closes the menu.
	let {
		label,
		value,
		max = 100,
		step = 1,
		onChange,
	}: {
		label: string;
		/** In percent. */
		value: number;
		max?: number;
		step?: number;
		onChange: (value: number) => void;
	} = $props();

	const percent = $derived(formatNumber(value / 100, { style: "percent" }));

	function keepArrows(event: KeyboardEvent, menuKeys: unknown) {
		if (event.key === "ArrowLeft" || event.key === "ArrowRight") event.stopPropagation();
		else (menuKeys as ((event: KeyboardEvent) => void) | undefined)?.(event);
	}
</script>

<div class="rounded-tile has-data-highlighted:bg-duvet-accent-tint flex flex-col gap-2.5 px-2 pt-2 pb-3">
	<div class="flex items-center justify-between gap-2">
		<span class="{OVERLINE} truncate">{label}</span>
		<span class="text-duvet-ink2 shrink-0 text-[11px] tabular-nums">{percent}</span>
	</div>
	<DropdownMenu.Item closeOnSelect={false}>
		{#snippet child({ props })}
			<Slider
				{...props}
				role={undefined}
				onkeydown={(event: KeyboardEvent) => keepArrows(event, props.onkeydown)}
				{value}
				{max}
				{step}
				{label}
				valueText={percent}
				oninput={onChange}
				class="w-full! outline-none"
			/>
		{/snippet}
	</DropdownMenu.Item>
</div>
