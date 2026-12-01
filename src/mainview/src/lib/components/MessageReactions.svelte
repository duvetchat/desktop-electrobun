<script lang="ts">
	import { CircleMinus as RemoveIcon, Copy as CopyIcon, Users as UsersIcon } from "@lucide/svelte";
	import ReactionCount from "$lib/components/ReactionCount.svelte";
	import ReactionEmoji from "$lib/components/ReactionEmoji.svelte";
	import SmilePlusIcon from "$lib/components/ui/icons/SmilePlus.svelte";
	import ContextMenu from "$lib/components/ui/ContextMenu.svelte";
	import MenuItem from "$lib/components/ui/MenuItem.svelte";
	import MenuSeparator from "$lib/components/ui/MenuSeparator.svelte";
	import { reactionMenu } from "$lib/context-menus";
	import { withoutLongPress } from "$lib/default-menu";
	import type { CustomEmojiMap } from "$lib/markdown";
	import { reactionKey } from "$lib/reactions";
	import { currentUser } from "$lib/stores.svelte";
	import { t } from "$lib/i18n";
	import type { MessageReaction } from "$lib/types";

	// A message's reactions, as the chat and the previews (pins, search results, a thread) show them: each emoji with its
	// count, the user's own picked out. A click adds the user's reaction or takes it back; a right click opens its menu
	// (#445): the same, who reacted with it, and its emoji to copy. Each is keyed by its emoji: a badge keeps its element,
	// and its count's roll, when another reaction comes or goes.
	let {
		reactions,
		customEmojiMap = {},
		end = false,
		onToggle,
		onShowReactors,
		onAdd = undefined,
	}: {
		reactions: MessageReaction[];
		customEmojiMap?: CustomEmojiMap;
		/** Whether the chips line up from the right: under one's own bubble. */
		end?: boolean;
		onToggle: (reaction: MessageReaction) => void;
		onShowReactors: (reaction: MessageReaction) => void;
		/** Opens the emoji picker for the message. Given, an Add reaction chip follows the reactions while their row is
		 * hovered (the row is a `group/row`). */
		onAdd?: () => void;
	} = $props();

	// The reaction the menu is for, one menu for the row: the one the right-click (or the menu key) was on.
	let menuFor = $state.raw<MessageReaction | null>(null);
	function pick(e: MouseEvent): boolean {
		const chip = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-reaction]") : null;
		const reaction = chip ? reactions.find((r) => reactionKey(r) === chip.dataset.reaction) : undefined;
		if (!reaction) return false;
		menuFor = reaction;
		return true;
	}
	const menu = $derived(menuFor ? reactionMenu(menuFor, $currentUser?.id) : null);
</script>

{#if reactions.length > 0}
	<ContextMenu>
		{#snippet target(props)}
			<div
				{...withoutLongPress(props)}
				class="flex flex-wrap gap-1 {end ? 'justify-end' : ''}"
				oncontextmenu={(e) => {
					if (pick(e)) (props.oncontextmenu as ((e: MouseEvent) => void) | undefined)?.(e);
				}}
			>
				{#each reactions as reaction (reactionKey(reaction))}
					{@const mine = $currentUser ? reaction.users.includes($currentUser.id) : false}
					<button
						data-reaction={reactionKey(reaction)}
						class="inline-flex h-6 items-center gap-1 rounded-xl px-2 text-[11.5px] leading-none font-semibold transition-transform duration-[120ms] hover:-translate-y-px active:scale-[0.96] motion-reduce:transition-none {mine
							? 'bg-duvet-chosen text-duvet-chosen-ink'
							: 'bg-duvet-secondary-fill text-duvet-ink2'}"
						onclick={() => onToggle(reaction)}
						title={reaction.emoji_name}
					>
						<ReactionEmoji {reaction} {customEmojiMap} />
						<ReactionCount count={reaction.count} />
					</button>
				{/each}
				{#if onAdd}
					<button
						type="button"
						class="text-duvet-ink2 hover:text-duvet-ink inline-flex h-6 items-center rounded-xl px-1.5 opacity-0 transition-opacity group-hover/row:opacity-100 focus-visible:opacity-100 motion-reduce:transition-none"
						title={t("media_reaction_add")}
						aria-label={t("media_reaction_add")}
						onclick={onAdd}
					>
						<SmilePlusIcon size={14} />
					</button>
				{/if}
			</div>
		{/snippet}
		{#if menuFor && menu}
			{@const reaction = menuFor}
			{#if menu.toggle === "remove"}
				<MenuItem icon={RemoveIcon} onSelect={() => onToggle(reaction)}>{t("media_reaction_remove")}</MenuItem>
			{:else}
				<MenuItem icon={SmilePlusIcon} onSelect={() => onToggle(reaction)}
					>{t("chat_react_with", { emoji: menu.copy.text })}</MenuItem
				>
			{/if}
			<MenuItem icon={UsersIcon} onSelect={() => onShowReactors(reaction)}>{t("media_reactions_who")}</MenuItem>
			<MenuSeparator />
			<MenuItem
				icon={CopyIcon}
				onSelect={() => void navigator.clipboard.writeText(menu.copy.text).catch(console.error)}
			>
				{menu.copy.custom ? t("media_reaction_copy_name") : t("media_reaction_copy")}
			</MenuItem>
		{/if}
	</ContextMenu>
{/if}
