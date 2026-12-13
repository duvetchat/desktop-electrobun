<script lang="ts">
	import { onMount, tick, untrack } from "svelte";
	import { Check, X } from "@lucide/svelte";
	import Button from "$lib/components/ui/Button.svelte";
	import IconButton from "$lib/components/ui/IconButton.svelte";
	import UserAvatar from "$lib/components/UserAvatar.svelte";
	import { t } from "$lib/i18n";
	import { roomNames } from "$lib/stores.svelte";
	import { getHostURL } from "$lib/common/common";
	import {
		caretAt,
		formatInput,
		formatKey,
		historyInput,
		historyKey,
		rawOf,
		rawOffsetOf,
		toggleFormat,
		type Format,
	} from "$lib/message-box";
	import { EditHistory } from "$lib/edit-history";
	import { currentShell } from "$lib/platform";
	import { richTextHtml } from "$lib/message-rich";
	import { emojiDataNow, loadEmojiData } from "$lib/emoji";
	import { emojiSuggestions, type PickerGroup } from "$lib/space-emojis";
	import type { CustomEmojiMap } from "$lib/markdown";
	import type { GatewayRoom, MemberOnSidebar, SpaceEmoji } from "$lib/types";
	import { editBoxOf } from "$lib/edit-box.svelte";

	// A message's own text, edited where it is (#357): a rich box on the message's place, with Save and Discard beside
	// it. Its mentions, rooms, custom emoji and Unicode emoji draw as the message draws them, and the raw text they stand
	// for is what Save keeps. Typing @, # or : suggests the same people, rooms and emoji the composer does. Esc discards;
	// Enter saves, as it sends a message, and so does Ctrl or ⌘ with Enter, as the message box's own edit did;
	// Shift+Enter starts a line (#632). A formatting key (Ctrl or ⌘ with B, I or U, and Shift with X) writes its Markdown
	// marks around the selection, as text: the web view's own bold was a <b> the saved text never had (#731). Ctrl or ⌘
	// with Z undoes, and with Shift (or Ctrl Y) redoes, from the box's own history (lib/edit-history.ts), never the web
	// view's, which is the page's. A save whose answer is words was refused: the box stays, with what was typed, and
	// says them (T-M1). While a save waits for that answer, the box takes nothing more: no second Save, no Discard, its
	// text as it was saved (#578, lib/edit-box.svelte.ts). From its first save the chat keeps it, so a box mounted again
	// for the message (#584) is the one kept.
	type Suggestion =
		| { kind: "mention"; member: MemberOnSidebar }
		| { kind: "room"; room: GatewayRoom }
		| { kind: "emoji"; token: string; name: string; glyph: string; customUrl?: string };

	let {
		chat,
		message,
		content,
		mentionMap = {},
		customEmojiMap = {},
		members = [],
		rooms = [],
		emojiGroups = [],
		spaceId = null,
		onSave,
		onCancel,
	}: {
		chat: string;
		message: string;
		content: string;
		/** What each mentioned member reads, by user ID. */
		mentionMap?: Record<string, string>;
		customEmojiMap?: CustomEmojiMap;
		/** The people @ suggests. */
		members?: MemberOnSidebar[];
		/** The rooms # suggests, those the user can view. */
		rooms?: GatewayRoom[];
		/** Every Space's custom emoji, the one being written in first. */
		emojiGroups?: PickerGroup<SpaceEmoji>[];
		/** The Space the message is in, whose custom emoji : suggests first; none in a conversation. */
		spaceId?: string | null;
		onSave: (text: string) => void | string | false | Promise<void | string | false>;
		onCancel: () => void;
	} = $props();

	const attachmentHost = getHostURL();
	const mac = currentShell().os === "mac";
	const uid = $props.id();
	const customEmojis = $derived(emojiGroups.flatMap((group) => group.items));
	const box = untrack(() => editBoxOf(chat, message, content));
	// What Ctrl+Z goes back through, from the text the box opens with, its caret at the end.
	const edits = untrack(() => new EditHistory({ raw: box.text, start: box.text.length, end: box.text.length }));
	let editor: HTMLDivElement | null = $state(null);
	let suggestions = $state<Suggestion[]>([]);
	let selected = $state(0);
	let queryStart = $state(-1);
	let queryKind = $state<"mention" | "room" | "emoji" | null>(null);

	function html(raw: string): string {
		return richTextHtml(raw, {
			mentionText: (id) => `@${mentionMap[id] ?? id.slice(0, 8)}`,
			roomText: (id) => `#${$roomNames[id] ?? t("chat_room_unknown")}`,
			customEmoji: (id) => {
				const emoji = customEmojiMap[id];
				return emoji ? { name: emoji.name, url: `${attachmentHost}/attachments/${emoji.attachment_id}` } : null;
			},
		});
	}

	// What's typed, into the box, which takes none of it while a save waits (the editor isn't editable then either).
	function read() {
		if (editor) box.type(rawOf(editor));
	}

	function closeSuggestions() {
		suggestions = [];
		selected = 0;
		queryStart = -1;
		queryKind = null;
	}

	function suggestionLabel(): string {
		return queryKind === "mention"
			? t("chat_mention_suggestions")
			: queryKind === "room"
				? t("chat_room_suggestions")
				: t("chat_emoji_suggestions");
	}

	function caretOffset(): number | null {
		if (!editor) return null;
		const selection = window.getSelection();
		if (!selection || selection.rangeCount === 0) return null;
		const range = selection.getRangeAt(0);
		if (!editor.contains(range.startContainer)) return null;
		return rawOffsetOf(editor, range.startContainer, range.startOffset);
	}

	// The selection from one offset into the raw text to another: a caret when they're the same.
	function setSelection(start: number, end = start) {
		if (!editor) return;
		const range = document.createRange();
		const from = caretAt<Node>(editor, start);
		if (!from) {
			range.selectNodeContents(editor);
			range.collapse(false);
		} else {
			if (from.at === "before") range.setStartBefore(from.node);
			else if (from.at === "after") range.setStartAfter(from.node);
			else range.setStart(from.node, from.at);
			const to = end === start ? null : caretAt<Node>(editor, end);
			if (!to) range.collapse(true);
			else if (to.at === "before") range.setEndBefore(to.node);
			else if (to.at === "after") range.setEndAfter(to.node);
			else range.setEnd(to.node, to.at);
		}
		const selection = window.getSelection();
		selection?.removeAllRanges();
		selection?.addRange(range);
	}

	const setCaret = (offset: number) => setSelection(offset);

	// A formatting's Markdown marks around the selection, or off it (#731): the box is drawn again from the raw text,
	// as a suggestion's pick draws it, with the same text selected.
	function applyFormat(format: Format) {
		if (!editor || box.saving) return;
		const selection = window.getSelection();
		if (!selection || selection.rangeCount === 0) return;
		const range = selection.getRangeAt(0);
		if (!editor.contains(range.startContainer) || !editor.contains(range.endContainer)) return;
		const raw = rawOf(editor);
		const start = rawOffsetOf(editor, range.startContainer, range.startOffset);
		const end = rawOffsetOf(editor, range.endContainer, range.endOffset);
		const next = toggleFormat(raw, start, end, format);
		edits.changed({ raw, start, end }, next);
		box.type(next.raw);
		editor.innerHTML = html(next.raw);
		setSelection(next.start, next.end);
		closeSuggestions();
	}

	// An undo or a redo: the box as it was at that step of its own history, with what was selected in it then.
	function travel(direction: "undo" | "redo") {
		if (!editor || box.saving) return;
		const step = direction === "undo" ? edits.undo() : edits.redo();
		if (!step) return;
		box.type(step.raw);
		editor.innerHTML = html(step.raw);
		setSelection(step.start, step.end);
		closeSuggestions();
	}

	// The web view's own formatting (its menus, a system's shortcut) never reaches the box: it would draw what the
	// saved text doesn't hold. What it asks for is written as Markdown instead. The text's direction is the web view's
	// to set.
	function onBeforeInput(event: InputEvent) {
		// Its Edit menu's or its context menu's Undo and Redo go through the box's own history too.
		const direction = historyInput(event.inputType);
		if (direction) {
			event.preventDefault();
			travel(direction);
			return;
		}
		if (!event.inputType.startsWith("format") || event.inputType.includes("TextDirection")) return;
		event.preventDefault();
		const format = formatInput(event.inputType);
		if (format) applyFormat(format);
	}

	function checkAutocomplete() {
		if (!editor) return;
		const offset = caretOffset();
		if (offset === null) return closeSuggestions();
		const raw = rawOf(editor);
		const before = raw.slice(0, offset);

		const mention = /(?<=^|\s)@([\p{L}\p{N}_]*)$/u.exec(before);
		if (mention && members.length > 0) {
			const query = mention[1]!.toLowerCase();
			const matches = members
				.filter((m) => m.raw_username.toLowerCase().startsWith(query) || m.username.toLowerCase().startsWith(query))
				.slice(0, 8)
				.map((member): Suggestion => ({ kind: "mention", member }));
			if (matches.length > 0) {
				suggestions = matches;
				selected = 0;
				queryStart = before.length - mention[0].length;
				queryKind = "mention";
				return;
			}
		}

		const room = /(?<=^|\s)#([\p{L}\p{N}_-]*)$/u.exec(before);
		if (room && rooms.length > 0) {
			const query = room[1]!.toLowerCase();
			const named = [...rooms].sort((a, b) => a.name.localeCompare(b.name));
			const starts = named.filter((r) => r.name.toLowerCase().startsWith(query));
			const contains = named.filter((r) => !starts.includes(r) && r.name.toLowerCase().includes(query));
			const matches = [...starts, ...contains].slice(0, 8).map((r): Suggestion => ({ kind: "room", room: r }));
			if (matches.length > 0) {
				suggestions = matches;
				selected = 0;
				queryStart = before.length - room[0].length;
				queryKind = "room";
				return;
			}
		}

		const emoji = /(?<=^|\s):([\w\d_]{2,})$/.exec(before);
		if (emoji) {
			const query = emoji[1]!;
			const custom = emojiSuggestions(query, customEmojis, spaceId).map(
				(e): Suggestion => ({
					kind: "emoji",
					token: `<:${e.id}:>`,
					name: e.name,
					glyph: "",
					customUrl: `${attachmentHost}/attachments/${e.attachment_id}`,
				}),
			);
			const data = emojiDataNow();
			if (!data) void loadEmojiData().then(() => editor && checkAutocomplete());
			const standard = (data?.searchEmojis(query) ?? []).map(
				(e): Suggestion => ({ kind: "emoji", token: e.emoji, name: e.name, glyph: e.emoji }),
			);
			const matches = [...custom, ...standard].slice(0, 10);
			if (matches.length > 0) {
				suggestions = matches;
				selected = 0;
				queryStart = before.length - emoji[0].length;
				queryKind = "emoji";
				return;
			}
		}

		closeSuggestions();
	}

	function applySuggestion(suggestion: Suggestion) {
		if (!editor || queryStart < 0 || box.saving) return;
		const raw = rawOf(editor);
		const offset = caretOffset() ?? raw.length;
		const token =
			suggestion.kind === "mention"
				? `<@${suggestion.member.id}> `
				: suggestion.kind === "room"
					? `<#${suggestion.room.id}> `
					: suggestion.token;
		const next = raw.slice(0, queryStart) + token + raw.slice(offset);
		const caret = queryStart + token.length;
		edits.changed({ raw, start: offset, end: offset }, { raw: next, start: caret, end: caret });
		box.type(next);
		editor.innerHTML = html(next);
		editor.focus();
		setCaret(caret);
		closeSuggestions();
	}

	// Refused, the box stays: back to its text, which the disabled Save took the focus from.
	async function save() {
		read();
		closeSuggestions();
		await box.save(onSave);
		if (!box.refused) return;
		// Editable again once it's drawn so.
		await tick();
		editor?.focus();
		placeCaretAtEnd();
	}

	function onKeydown(event: KeyboardEvent) {
		if (event.isComposing) return;
		if (event.key === "Escape") {
			event.preventDefault();
			event.stopPropagation();
			if (suggestions.length > 0) closeSuggestions();
			else box.discard(onCancel);
			return;
		}
		if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			void save();
			return;
		}
		const direction = historyKey(event, mac);
		if (direction) {
			event.preventDefault();
			travel(direction);
			return;
		}
		const format = formatKey(event, mac);
		if (format) {
			event.preventDefault();
			applyFormat(format);
			return;
		}
		if (event.key === "Enter" && event.shiftKey) {
			closeSuggestions();
			return;
		}
		if (suggestions.length > 0) {
			if (event.key === "ArrowDown" || event.key === "ArrowUp") {
				event.preventDefault();
				const step = event.key === "ArrowDown" ? 1 : -1;
				selected = (selected + step + suggestions.length) % suggestions.length;
				return;
			}
			if (event.key === "Enter" || event.key === "Tab") {
				event.preventDefault();
				const picked = suggestions[selected];
				if (picked) applySuggestion(picked);
			}
			return;
		}
		// Enter alone saves, as it sends a message (#632); Shift+Enter, above, starts a line as the browser does.
		if (event.key === "Enter") {
			event.preventDefault();
			void save();
		}
	}

	function handleInput(event?: Event) {
		if ((event as InputEvent | undefined)?.isComposing) return;
		read();
		const caret = caretOffset() ?? box.text.length;
		edits.typed({ raw: box.text, start: caret, end: caret }, Date.now());
		checkAutocomplete();
	}

	function placeCaretAtEnd() {
		if (!editor) return;
		const range = document.createRange();
		range.selectNodeContents(editor);
		range.collapse(false);
		const selection = window.getSelection();
		selection?.removeAllRanges();
		selection?.addRange(range);
	}

	onMount(async () => {
		await tick();
		if (!editor) return;
		editor.innerHTML = html(box.text);
		editor.focus();
		placeCaretAtEnd();
	});
</script>

<!-- Its accent line is a border around its box, which is 1 px bigger on each side and pulled back by as much (-m-px),
     with its corners 1 px rounder and its fill inside the border: the line and what's inside stay where they were. -->
<div
	aria-busy={box.saving}
	class="bg-duvet-card shadow-duvet-raised border-duvet-accent/35 -m-px flex w-[calc(100%+2px)] max-w-[762px] flex-col gap-1 rounded-[17px] border bg-clip-padding p-2"
>
	<div
		bind:this={editor}
		contenteditable={box.saving ? "false" : "true"}
		role="textbox"
		tabindex="0"
		aria-multiline="true"
		aria-readonly={box.saving}
		aria-label={t("chat_edit_message")}
		aria-autocomplete="list"
		aria-controls={suggestions.length > 0 ? `${uid}-suggestions` : undefined}
		aria-activedescendant={suggestions.length > 0 ? `${uid}-suggestion-${selected}` : undefined}
		data-placeholder={t("chat_edit_placeholder")}
		onbeforeinput={onBeforeInput}
		oninput={handleInput}
		oncompositionend={handleInput}
		onkeydown={onKeydown}
		onblur={closeSuggestions}
		class="focus-override font-content text-duvet-ink caret-duvet-ink relative block max-h-[45vh] min-h-14 w-full overflow-y-auto bg-transparent px-1 py-1 text-[16px] leading-[1.45] wrap-anywhere whitespace-pre-wrap outline-none select-text {box.text ===
		''
			? 'before:text-duvet-ink2 before:pointer-events-none before:absolute before:top-1 before:left-1 before:content-[attr(data-placeholder)]'
			: ''}"
	></div>
	{#if box.refused}
		<p role="alert" class="text-duvet-danger px-1 text-[12px]">{box.refused}</p>
	{/if}

	{#if suggestions.length > 0}
		<div
			id="{uid}-suggestions"
			role="listbox"
			aria-label={suggestionLabel()}
			class="bg-duvet-bg border-duvet-line rounded-panel max-h-56 overflow-y-auto border p-1.5"
		>
			{#each suggestions as suggestion, i}
				<button
					type="button"
					id="{uid}-suggestion-{i}"
					role="option"
					aria-selected={i === selected}
					class="rounded-tile flex min-h-8 w-full items-center gap-2 px-2 py-1.5 text-left {i === selected
						? 'bg-duvet-accent-tint'
						: ''}"
					onmousedown={(event) => {
						event.preventDefault();
						applySuggestion(suggestion);
					}}
					onmouseenter={() => (selected = i)}
				>
					{#if suggestion.kind === "mention"}
						<UserAvatar src={suggestion.member.avatar_url} name={suggestion.member.username} size={22} />
						<span class="text-duvet-ink min-w-0 flex-1 truncate text-[13px] font-semibold"
							>{suggestion.member.username}</span
						>
						{#if suggestion.member.raw_username !== suggestion.member.username}
							<span class="text-duvet-ink2 shrink-0 text-xs">@{suggestion.member.raw_username}</span>
						{/if}
					{:else if suggestion.kind === "room"}
						<span class="text-duvet-ink2 shrink-0 text-[13px]">#</span>
						<span class="text-duvet-ink min-w-0 flex-1 truncate text-[13px] font-medium">{suggestion.room.name}</span>
					{:else}
						{#if suggestion.customUrl}
							<img
								src={suggestion.customUrl}
								alt={suggestion.name}
								class="size-5 shrink-0 object-contain"
								loading="lazy"
								draggable="false"
							/>
						{:else}
							<span class="shrink-0 text-[16px] leading-none">{suggestion.glyph}</span>
						{/if}
						<span class="text-duvet-ink min-w-0 flex-1 truncate text-[13px] font-medium">{suggestion.name}</span>
					{/if}
				</button>
			{/each}
		</div>
	{/if}

	<div class="flex items-center gap-1">
		<span class="text-duvet-ink2 min-w-0 flex-1 truncate px-1 text-[11px]">
			{box.saving ? t("chat_edit_saving") : t("chat_edit_keys")}
		</span>
		<IconButton
			label={t("chat_edit_cancel")}
			title={t("chat_edit_discard")}
			size="sm"
			disabled={box.saving}
			onclick={() => box.discard(onCancel)}
		>
			<X size={15} />
		</IconButton>
		<Button size="sm" disabled={box.saving} onclick={() => void save()}>
			<Check size={14} />
			{t("chat_edit_save")}
		</Button>
	</div>
</div>
