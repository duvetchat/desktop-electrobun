<script lang="ts" generics="Value extends string">
	import type { Component } from "svelte";
	import { RadioGroup } from "bits-ui";
	import { FOCUS_RING_INSET } from "$lib/components/ui/recipes";

	// The sidebar's All · Chats · Spaces switch, in its half of the title line where Call history and New chat were
	// (SpaceNav.svelte). A radio group, as the Segmented control is: the arrows move the pick, Tab passes it by. The
	// line has little room, so only the picked option shows its words beside its icon; the others are their icon, named
	// for a screen reader and by their tooltip. In a sidebar under 272 px (the title line's 264 inside its padding,
	// SpaceNav's `title` container) the picked option is its icon too: beside Create, its words had room for a letter.
	// An option whose side isn't listed carries a dot while something there is unread.
	let {
		options,
		value = $bindable(),
		label,
		class: className = "",
	}: {
		options: readonly {
			value: Value;
			label: string;
			/** Its tooltip: what it shows. */
			title: string;
			icon: Component<{ size?: number | string; class?: string }>;
			/** A screen reader's words for the dot it carries, or none. */
			dot?: string | null;
		}[];
		value: Value;
		/** What the options choose between, for a screen reader. */
		label: string;
		class?: string;
	} = $props();
</script>

<RadioGroup.Root
	bind:value={() => value, (picked) => (value = picked as Value)}
	orientation="horizontal"
	aria-label={label}
	class="bg-duvet-seg-track flex min-w-0 shrink items-center gap-0.5 rounded-[10px] p-0.5 {className}"
>
	{#each options as option (option.value)}
		{@const picked = option.value === value}
		{@const dot = picked ? null : (option.dot ?? null)}
		<!-- A radio's children are presentational: a screen reader reads its name alone, so the dot's words are in it. -->
		<RadioGroup.Item
			value={option.value}
			aria-label={dot ? `${option.label}, ${dot}` : option.label}
			title={option.title}
			class="relative flex h-[26px] items-center rounded-lg text-[12.5px] leading-none font-semibold transition-colors duration-[120ms] motion-reduce:transition-none {FOCUS_RING_INSET} {picked
				? 'bg-duvet-seg-thumb shadow-duvet-control text-duvet-ink min-w-0 gap-1.5 pr-2.5 pl-2 @max-[264px]/title:w-[30px] @max-[264px]/title:shrink-0 @max-[264px]/title:justify-center @max-[264px]/title:px-0'
				: 'text-duvet-ink2 hover:text-duvet-ink w-[30px] shrink-0 justify-center'}"
		>
			<option.icon size={15} class="shrink-0" />
			{#if picked}<span class="min-w-0 truncate @max-[264px]/title:hidden">{option.label}</span>{/if}
			{#if dot}
				<span
					class="bg-duvet-accent pointer-events-none absolute top-1 right-1 size-[5px] rounded-full"
					aria-hidden="true"
				></span>
			{/if}
		</RadioGroup.Item>
	{/each}
</RadioGroup.Root>
