<script lang="ts">
	import type { Snippet } from "svelte";
	import { ExternalLink as OpenIcon, X as XIcon } from "@lucide/svelte";
	import ContextMenu from "$lib/components/ui/ContextMenu.svelte";
	import MenuItem from "$lib/components/ui/MenuItem.svelte";
	import { withoutLongPress } from "$lib/default-menu";
	import Notice from "$lib/components/Notice.svelte";
	import Rich from "$lib/components/Rich.svelte";
	import UserAvatar from "$lib/components/UserAvatar.svelte";
	import { t } from "$lib/i18n";
	import { renderMarkdownLine } from "$lib/markdown";
	import { dismissMentionNotice, mentionNotices, type MentionNotice } from "$lib/mention-notices";
	import { placeStyle, underCall } from "$lib/notice-place";
	import { noticeArea, watchNoticePlace } from "$lib/stores/notice-place.svelte";
	import { roomNames } from "$lib/stores.svelte";
	import { authorLabel } from "$lib/types";
	import type { MessageLink } from "$lib/urls";

	// The notices of mentions in rooms and conversations that aren't on screen (lib/mention-notices.ts), at the top
	// centre of the main column, under the window's title line, the same distance on every system and on the web
	// (lib/notice-place.ts), and under a call's notice while one is up: who, where, and their message's text on a line or two,
	// drawn as a reply's quote draws it. A click opens the message (onOpen); × takes the notice away. They stack: the
	// newest in front, the others behind it, each a little lower, smaller and fainter, and the stack fans out under the
	// pointer or the keyboard's focus so each can be read and pressed. What else notifies up there (an incoming call)
	// comes as `children`, above the stack, in a Notice of its own.
	let { onOpen, children = undefined }: { onOpen: (link: MessageLink) => void; children?: Snippet } = $props();

	// The place is read from the title line while there is something to show. Until it is, the classes hold the
	// notices where the shell's line puts them: 62 px down, in the window's middle.
	const showing = $derived($mentionNotices.length > 0 || !!children);
	$effect(() => {
		if (showing) return watchNoticePlace();
	});
	const place = $derived(noticeArea.place ? placeStyle(underCall(noticeArea.place, noticeArea.callHeight)) : undefined);

	function open(notice: MentionNotice) {
		dismissMentionNotice(notice.id);
		onOpen(notice.link);
	}

	// The notice a right-click is on, for its menu (#445): Open and Dismiss, as its click and its ×.
	let menuFor = $state.raw<MentionNotice | null>(null);
	function pickNotice(e: MouseEvent): boolean {
		const at = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-notice]")?.dataset.notice : undefined;
		const notice = at ? $mentionNotices.find((n) => n.id === at) : undefined;
		if (!notice) return false;
		menuFor = notice;
		return true;
	}
</script>

<!-- Always there, empty or not: a screen reader announces what arrives in a live region it already knows, not a region
     that arrives with its first notice. -->
<div
	class="pointer-events-none fixed inset-x-0 top-[62px] z-9990 mx-auto flex w-[min(420px,calc(100vw-32px))] flex-col gap-2"
	style={place}
	role="region"
	aria-label={t("chat_mention_notices_label")}
	aria-live="polite"
>
	{#if showing}
		{@render children?.()}
		{#if $mentionNotices.length > 0}
			<ContextMenu above={9990}>
				{#snippet target(props)}
					<div
						{...withoutLongPress(props)}
						class="group/notices grid"
						oncontextmenu={(e) => {
							if (pickNotice(e)) (props.oncontextmenu as ((e: MouseEvent) => void) | undefined)?.(e);
						}}
					>
						{#each $mentionNotices as notice, i (notice.id)}
							<!-- One cell for all of them: --i is how far back this one sits. -->
							<div
								class="ease-spring pointer-events-none z-[calc(10_-_var(--i))] col-start-1 row-start-1 origin-top translate-y-[calc(var(--i)_*_10px)] scale-[calc(1_-_var(--i)_*_0.045)] opacity-[calc(1_-_var(--i)_*_0.3)] transition-[translate,scale,opacity] duration-[350ms] group-focus-within/notices:translate-y-[calc(var(--i)_*_(100%_+_8px))] group-focus-within/notices:scale-100 group-focus-within/notices:opacity-100 group-hover/notices:translate-y-[calc(var(--i)_*_(100%_+_8px))] group-hover/notices:scale-100 group-hover/notices:opacity-100 motion-reduce:transition-none"
								style="--i: {i}"
							>
								<Notice class="group/notice" data-notice={notice.id}>
									<button
										type="button"
										class="focus-override flex min-w-0 flex-1 cursor-pointer items-start gap-3 rounded-[17px] py-[11px] pr-1 pl-[13px] text-left outline-none focus-visible:shadow-[0_0_0_2px_var(--duvet-accent)]"
										onclick={() => open(notice)}
									>
										<span class="shrink-0">
											<!-- The author and a group with no name are said as they draw, so a language switched
									     while the notice shows reaches them. -->
											<UserAvatar
												src={notice.authorAvatar}
												name={authorLabel({ author_name: notice.authorName })}
												size={36}
											/>
										</span>
										<span class="flex min-w-0 flex-1 flex-col gap-0.5">
											<span class="flex min-w-0 items-baseline gap-1 text-xs">
												<Rich
													key="chat_mention_notice_head"
													values={{
														author: authorLabel({ author_name: notice.authorName }),
														place: notice.place,
														name: notice.placeName || t("shell_chat_group_untitled"),
													}}
													tags={{ who, where }}
												/>
											</span>
											{#if notice.text}
												<span
													class="msg-content font-content text-duvet-ink line-clamp-2 text-[13.5px] leading-[1.35] wrap-break-word"
													>{@html renderMarkdownLine(
														notice.text,
														notice.mentionMap,
														notice.customEmojiMap,
														$roomNames,
													)}</span
												>
											{:else}
												<!-- No text to show: only files, a sticker or components -->
												<span class="text-duvet-ink2 text-[13.5px] leading-[1.35] italic"
													>{t("chat_quote_without_text")}</span
												>
											{/if}
										</span>
									</button>
									<!-- Out of sight until the notice is under the pointer, or the button itself has the focus. -->
									<button
										type="button"
										class="text-duvet-ink2 hover:bg-duvet-hover hover:text-duvet-ink m-[9px] grid size-6 shrink-0 place-items-center rounded-lg opacity-0 transition-opacity group-hover/notice:opacity-100 focus-visible:opacity-100 motion-reduce:transition-none"
										aria-label={t("chat_mention_notice_dismiss")}
										onclick={() => dismissMentionNotice(notice.id)}
									>
										<XIcon size={13} />
									</button>
								</Notice>
							</div>
						{/each}
					</div>
				{/snippet}
				{#if menuFor}
					{@const notice = menuFor}
					<MenuItem icon={OpenIcon} onSelect={() => open(notice)}>{t("shell_menu_open")}</MenuItem>
					<MenuItem icon={XIcon} onSelect={() => dismissMentionNotice(notice.id)}
						>{t("chat_mention_notice_dismiss")}</MenuItem
					>
				{/if}
			</ContextMenu>
		{/if}
	{/if}
</div>

<!-- The notice's head, one sentence (chat_mention_notice_head): the author whole, the place cut short when it's long. -->
{#snippet who(text: string)}<span class="text-duvet-ink shrink-0 font-semibold">{text}</span>{/snippet}
{#snippet where(text: string)}<span class="text-duvet-ink2 truncate">{text}</span>{/snippet}
