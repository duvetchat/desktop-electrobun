<script lang="ts">
	import helloOnLight from "$lib/assets/mascot/light/hello.svg";
	import helloOnDark from "$lib/assets/mascot/dark/hello.svg";
	import type { Conversation } from "$lib/api/conversations";
	import { getAvatarURL } from "$lib/common/common";
	import { conversationTitle, otherMember } from "$lib/pane";
	import { currentShell } from "$lib/platform";
	import { t } from "$lib/i18n";
	import { keysFor, SHELL_KEYS, type OpenHow } from "$lib/shell-layout";
	import { conversations, currentUser } from "$lib/stores.svelte";
	import ChatMenuItems from "$lib/components/ChatMenuItems.svelte";
	import GroupMark from "$lib/components/GroupMark.svelte";
	import UserAvatar from "$lib/components/UserAvatar.svelte";
	import ContextMenu from "$lib/components/ui/ContextMenu.svelte";
	import Kbd from "$lib/components/ui/Kbd.svelte";
	import Rich from "$lib/components/Rich.svelte";

	// A pane with no chat open (#357, S-12): the mascot, where to go from here, and the user's latest chats to open
	// in it with one click, or as their row in the sidebar's chats opens them from its right-click (#753). A room or a
	// chat can still be dragged onto it.
	let { onOpen }: { onOpen: (conversation: Conversation, how: OpenHow) => void } = $props();

	const mac = currentShell().os === "mac";
	const keys = $derived(keysFor(mac, SHELL_KEYS.switcher));
	// The conversations come with the latest first.
	const recent = $derived($conversations.slice(0, 4));
</script>

{#snippet keycap(text: string)}<Kbd>{text}</Kbd>{/snippet}

<div class="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 overflow-y-auto p-10 text-center">
	<img src={helloOnLight} alt="" class="hidden size-28 in-[.duvet-light]:block" draggable="false" />
	<img src={helloOnDark} alt="" class="size-28 in-[.duvet-light]:hidden" draggable="false" />
	<h2 class="font-serif-lg text-duvet-ink mt-1.5 text-2xl leading-[1.2] font-normal">{t("shell_empty_pane_title")}</h2>
	<p class="text-duvet-ink2 flex flex-wrap items-center justify-center gap-1.5 text-[13px]">
		<Rich key="shell_empty_pane_hint" values={{ keys }} tags={{ key: keycap }} />
	</p>
	{#if recent.length > 0}
		<ul class="mt-3.5 flex max-w-xl flex-wrap justify-center gap-2" aria-label={t("shell_empty_pane_recent")}>
			{#each recent as conversation (conversation.id)}
				{@const title = conversationTitle(conversation, $currentUser?.id)}
				{@const other = otherMember(conversation, $currentUser?.id)}
				<li>
					<ContextMenu>
						{#snippet target(props)}
							<div {...props} class="contents">
								<button
									type="button"
									class="bg-duvet-card text-duvet-ink shadow-duvet-raised hover:shadow-duvet-lifted focus-visible:outline-duvet-accent flex h-[34px] max-w-56 items-center gap-2 rounded-xl pr-3 pl-2 text-[13px] font-medium transition-shadow duration-[120ms] focus-visible:outline-2 motion-reduce:transition-none"
									onclick={() => onOpen(conversation, "here")}
								>
									{#if other}
										<UserAvatar src={getAvatarURL(other.user_id, other.user?.avatar)} name={title} size={18} />
									{:else}
										<GroupMark size={18} />
									{/if}
									<span class="truncate">{title}</span>
								</button>
							</div>
						{/snippet}
						<ChatMenuItems conversationId={conversation.id} onOpen={(how) => onOpen(conversation, how)} />
					</ContextMenu>
				</li>
			{/each}
		</ul>
	{/if}
</div>
