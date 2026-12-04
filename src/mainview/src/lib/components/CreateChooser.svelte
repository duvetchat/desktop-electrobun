<script lang="ts" module>
	/** What the Create chooser offers. A call waits until there is a way to start one from the sidebar (#771). */
	export type CreateChoice = "chat" | "group" | "space";
</script>

<script lang="ts">
	import {
		LayoutGrid as LayoutGridIcon,
		MessageCircle as MessageCircleIcon,
		UsersRound as UsersRoundIcon,
	} from "@lucide/svelte";
	import { listStep } from "$lib/focus-wrap";
	import { t, type MessageKey } from "$lib/i18n";
	import Sheet from "$lib/components/ui/Sheet.svelte";
	import { FOCUS_RING, iconTileClass } from "$lib/components/ui/recipes";

	// The Create chooser (#771), from the sidebar's Create button or ⌘N / Ctrl N: what the user wants to make, one row
	// each, and each goes on into the dialog that makes it. It only routes: Chat and Group open the new group dialog
	// (FriendsView.svelte), for one friend or for several, and Space opens Add a Space (AddSpaceModal.svelte). It opens
	// on its first row; the arrows, Home and End move between the rows, Enter picks one, Esc closes it. Closed, the focus
	// goes back to the button that opened it (`opener`), or, opened by the shortcut, to where it was. A choice opens its
	// dialog once that's done, so that dialog gives the focus back to the same place as it closes.
	let {
		open = $bindable(false),
		opener = $bindable(null),
		onPick,
	}: {
		open?: boolean;
		/** The button that opened it, which has the focus back as it closes, and is forgotten then; null when the shortcut
		 * opened it. */
		opener?: HTMLElement | null;
		onPick: (choice: CreateChoice) => void;
	} = $props();

	// The rows' icons are the sidebar's own: the Chats filter's, a group's mark (GroupMark.svelte) and the Spaces filter's.
	const CHOICES: { value: CreateChoice; label: MessageKey; line: MessageKey; icon: typeof MessageCircleIcon }[] = [
		{ value: "chat", label: "shell_create_chat", line: "shell_create_chat_line", icon: MessageCircleIcon },
		{ value: "group", label: "shell_create_group", line: "shell_create_group_line", icon: UsersRoundIcon },
		{ value: "space", label: "shell_create_space", line: "shell_create_space_line", icon: LayoutGridIcon },
	];

	let listEl = $state<HTMLElement | null>(null);
	let picked: CreateChoice | null = null;

	// The rows, from the list once it's bound, or from the page as it opens: what's in the sheet is in it by then.
	function rows(): HTMLElement[] {
		return [...(listEl ?? document).querySelectorAll<HTMLElement>("[data-create-choice]")];
	}

	function pick(choice: CreateChoice) {
		picked = choice;
		open = false;
	}

	function rowKeys(e: KeyboardEvent) {
		const all = rows();
		const to = listStep(all.length, all.indexOf(e.currentTarget as HTMLElement), e.key);
		if (to === null) return;
		e.preventDefault();
		all[to]?.focus();
	}
</script>

<Sheet
	bind:open
	title={t("shell_create_title")}
	class="max-w-[400px]"
	onOpenAutoFocus={(e) => {
		e.preventDefault();
		rows()[0]?.focus();
	}}
	onCloseAutoFocus={(e) => {
		const button = opener;
		opener = null;
		if (button?.isConnected) {
			e.preventDefault();
			button.focus();
		}
		const choice = picked;
		picked = null;
		if (choice) onPick(choice);
	}}
>
	<ul class="flex flex-col gap-0.5" bind:this={listEl}>
		{#each CHOICES as choice (choice.value)}
			<li>
				<button
					type="button"
					class="hover:bg-duvet-hover rounded-row flex w-full items-center gap-3 px-2 py-2 text-left transition-colors duration-[120ms] motion-reduce:transition-none {FOCUS_RING}"
					data-create-choice={choice.value}
					onclick={() => pick(choice.value)}
					onkeydown={rowKeys}
				>
					<span class={iconTileClass("lg")} aria-hidden="true"><choice.icon size={18} /></span>
					<span class="flex min-w-0 flex-1 flex-col gap-0.5">
						<span class="text-duvet-ink text-[13.5px] leading-[1.2] font-semibold">{t(choice.label)}</span>
						<span class="text-duvet-ink2 text-[12.5px] leading-[1.3]">{t(choice.line)}</span>
					</span>
				</button>
			</li>
		{/each}
	</ul>
</Sheet>
