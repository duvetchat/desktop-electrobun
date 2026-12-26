<script lang="ts">
	import type { Snippet } from "svelte";
	import type { TipSide } from "$lib/tips";

	// A tooltip: what a control does, and its shortcut if it has one (`keys`, already written for this system: "⌘K" or
	// "Ctrl K"). It sits below, or on the `side` asked for. The control is the `trigger` snippet, which spreads the props
	// it gets on its element: the page's one tooltip (TooltipLayer.svelte) reads them there, as it reads a `title`.
	let {
		text,
		keys = undefined,
		side = "bottom",
		trigger,
	}: {
		text: string;
		keys?: string;
		side?: TipSide;
		trigger: Snippet<[Record<string, unknown>]>;
	} = $props();
</script>

{@render trigger({ "data-tip": text, "data-tip-keys": keys, "data-tip-side": side })}
