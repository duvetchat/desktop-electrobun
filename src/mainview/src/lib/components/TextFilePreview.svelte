<script lang="ts">
	import { Copy, Download } from "@lucide/svelte";
	import { untrack } from "svelte";
	import Button from "$lib/components/ui/Button.svelte";
	import IconButton from "$lib/components/ui/IconButton.svelte";
	import Segmented from "$lib/components/ui/Segmented.svelte";
	import Sheet from "$lib/components/ui/Sheet.svelte";
	import { iconButtonClass } from "$lib/components/ui/recipes";
	import { textKindOf } from "$lib/attachment-preview";
	import { codeHtml, drawable, highlightCodes, plainParts } from "$lib/code-highlight";
	import { decryptedFiles, saveFile, type Openable } from "$lib/e2e/decrypted-files.svelte";
	import { FileError, type FileFailure } from "$lib/e2e/engine/files";
	import { t, type MessageKey } from "$lib/i18n";
	import { formatNumber } from "$lib/i18n/format";
	import { DOCUMENT_TEXT, renderDocument } from "$lib/markdown-document";
	import { messageTextClass } from "$lib/message-styles";
	import {
		TEXT_PREVIEW_LIMIT,
		TextPreviewError,
		readTextPreview,
		signedAgain,
		type TextFile,
		type TextPreview,
		type TextPreviewFailure,
	} from "$lib/text-preview";

	// A text file, of a message or of the Attachments list, read in a dialog: the reader can select and copy it, download
	// it, and change nothing. Code shows highlighted with its lines numbered, Markdown as a document with its source a
	// press away, and anything else as it is. It is read when the dialog opens, and only its first TEXT_PREVIEW_LIMIT bytes.
	// A conversation's file is read from the bytes this device decrypted, which stay here: once the dialog closes, its
	// text is gone, and so are the bytes when it was the dialog that asked for them.
	let { open = $bindable(false), file }: { open?: boolean; file: TextFile | null } = $props();

	let preview = $state.raw<TextPreview | null>(null);
	// Why it isn't shown.
	let failure = $state<TextPreviewFailure | FileFailure | null>(null);
	// Whether it's worth another try: a link or a request that failed is, and what the file is isn't.
	const again = $derived(failure === "expired" || failure === "failed" || failure === "download");
	// The file's address, signed again when its link had expired: Download's too.
	let address = $state("");
	let view = $state<"document" | "source">("document");
	// What reads the file for this opening: closing the dialog stops it, and nothing it brings is shown.
	let reading: AbortController | null = null;
	// The conversation's file that wasn't here until this dialog asked for it.
	let brought: Openable | null = null;
	// How long "Copied!" stays beside its button.
	const COPIED_MS = 1500;
	// The copy's "Copied!" beside its button, for COPIED_MS.
	let copied = $state(false);
	let copyTimer: ReturnType<typeof setTimeout> | null = null;

	const kind = $derived(file ? textKindOf(file.contentType, file.name) : null);
	const asDocument = $derived(kind?.kind === "markdown" && view === "document");
	// Its HTML, but for plain text, and for one so long, whole or in a line, that drawing it would hold up the page, which
	// shows as it is.
	function htmlOf(text: string): string | null {
		if (!text || !kind || kind.kind === "text") return null;
		const { lang } = kind;
		if (asDocument) return drawable(text, "document", renderDocument);
		return drawable(text, "code", (code) => codeHtml(code, lang));
	}

	const FAILURES: Record<TextPreviewFailure | FileFailure, MessageKey> = {
		expired: "media_text_preview_expired",
		gone: "media_text_preview_gone",
		binary: "media_text_preview_binary",
		failed: "media_text_preview_failed",
		// A conversation's file, as its card says them.
		hash: "e2e_file_altered",
		download: "e2e_file_download_failed",
		size: "e2e_file_unavailable",
		open: "e2e_file_unavailable",
		unavailable: "e2e_file_unavailable",
	};

	function copy(text: string) {
		void navigator.clipboard.writeText(text);
		copied = true;
		if (copyTimer) clearTimeout(copyTimer);
		copyTimer = setTimeout(() => {
			copied = false;
			copyTimer = null;
		}, COPIED_MS);
	}

	// Select all is of the file, where the keyboard is, not of the dialog around it.
	function selectAll(e: KeyboardEvent & { currentTarget: HTMLElement }) {
		if (e.key.toLowerCase() !== "a" || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
		e.preventDefault();
		getSelection()?.selectAllChildren(e.currentTarget);
	}

	async function read(shown: TextFile, signal: AbortSignal): Promise<TextPreview> {
		if ("sealed" in shown) {
			if (decryptedFiles.state(shown.sealed)?.status !== "ready") brought = shown.sealed;
			const here = await decryptedFiles.open(shown.sealed, shown.messageId);
			if (here.status === "ready") return readTextPreview(here.blob);
			throw new FileError(here.status === "failed" ? here.reason : "unavailable");
		}
		address = shown.src;
		try {
			return await readTextPreview(address, TEXT_PREVIEW_LIMIT, signal);
		} catch (err) {
			// Its link lasts a while, and the message or the list that gave it may have been here for longer.
			if (!(err instanceof TextPreviewError) || err.reason !== "expired") throw err;
			address = await signedAgain(shown.id, signal);
			return await readTextPreview(address, TEXT_PREVIEW_LIMIT, signal);
		}
	}

	async function load(shown: TextFile) {
		clear();
		const { signal } = (reading = new AbortController());
		try {
			const made = await read(shown, signal);
			if (!signal.aborted) preview = made;
		} catch (err) {
			if (signal.aborted) return;
			if (import.meta.env.DEV) console.error("[TextFilePreview] The file wasn't read:", err);
			failure = err instanceof TextPreviewError || err instanceof FileError ? err.reason : "failed";
		}
	}

	// Closed, or on to another file: what was on its way isn't shown when it arrives, and nothing of the file stays.
	function clear() {
		reading?.abort();
		reading = null;
		if (brought) decryptedFiles.drop(brought);
		brought = null;
		preview = null;
		failure = null;
		view = "document";
		copied = false;
		if (copyTimer) clearTimeout(copyTimer);
		copyTimer = null;
	}

	$effect(() => {
		const shown = file;
		if (!open || !shown) return;
		untrack(() => void load(shown));
		return clear;
	});

	// The conversation's file that Download was pressed for, until it's saved: once, however long it takes to come.
	let saving = $state.raw<Openable | null>(null);
	// Saved as bytes, as its card does; one whose download failed is asked for again.
	async function save(sealed: Openable, messageId: string, name: string) {
		saving = sealed;
		const here = await decryptedFiles.open(sealed, messageId);
		if (here.status === "ready") saveFile(here.blob, name);
		if (saving === sealed) saving = null;
	}

	// How much of the file shows, in the size's words of the language of the moment: 1 MB.
	const limit = $derived(
		TEXT_PREVIEW_LIMIT % 1_000_000 === 0
			? t("format_size_mb", { size: formatNumber(TEXT_PREVIEW_LIMIT / 1_000_000, { useGrouping: false }) })
			: t("format_size_kb", { size: formatNumber(TEXT_PREVIEW_LIMIT / 1000, { useGrouping: false }) }),
	);
	const filename = $derived(file?.name ?? "");
</script>

<Sheet
	bind:open
	title={filename}
	description={t("media_text_preview_description")}
	class="w-[min(860px,calc(100%-48px))]! [&_[data-dialog-title]]:wrap-anywhere"
>
	<!-- The dialog's own, which go with it: a $derived of this component would keep a closed file's text. -->
	{@const text = preview?.text ?? ""}
	{@const html = htmlOf(text)}
	<div class="flex min-h-8 items-center gap-2">
		{#if kind?.kind === "markdown" && (html !== null || view === "source")}
			<Segmented
				bind:value={view}
				label={t("media_text_preview_view")}
				options={[
					{ value: "document", label: t("media_text_preview_document") },
					{ value: "source", label: t("media_text_preview_source") },
				]}
				class="w-[220px]"
			/>
		{/if}
		<span class="flex-1"></span>
		{#if copied}
			<span class="text-duvet-alive-text text-xs font-medium" role="status" aria-live="polite"
				>{t("media_text_preview_copied")}</span
			>
		{/if}
		{#if text}
			<IconButton
				label={t("media_text_preview_copy_label")}
				title={t("media_text_preview_copy")}
				onclick={() => copy(text)}
			>
				<Copy size={16} />
			</IconButton>
		{/if}
		{#if file && "sealed" in file}
			{@const { sealed, messageId, name } = file}
			<!-- None for one whose bytes aren't its message's, or aren't there, as its card has none -->
			{#if !failure || again || failure === "binary"}
				<IconButton
					label={t("e2e_file_save_named", { name })}
					title={t("e2e_file_save")}
					disabled={saving === sealed}
					onclick={() => void save(sealed, messageId, name)}
				>
					<Download size={16} />
				</IconButton>
			{/if}
		{:else if file}
			<a
				href={address}
				target="_blank"
				rel="noopener noreferrer"
				class={iconButtonClass()}
				title={t("settings_attachment_download")}
				aria-label={t("settings_attachment_download_named", { name: filename })}
			>
				<Download size={16} />
			</a>
		{/if}
	</div>
	{#if failure}
		<div class="flex flex-col items-center gap-3 py-6">
			<p class="text-duvet-danger text-center text-[13px]" role="alert">{t(FAILURES[failure])}</p>
			{#if again && file}
				{@const shown = file}
				<Button variant="secondary" size="sm" onclick={() => void load(shown)}>{t("dialog_try_again")}</Button>
			{/if}
		</div>
	{:else if !preview}
		<p class="text-duvet-ink2 py-6 text-center text-[13px]" role="status">{t("media_text_preview_loading")}</p>
	{:else if !text}
		<p class="text-duvet-ink2 py-6 text-center text-[13px]">{t("media_text_preview_empty")}</p>
	{:else}
		<!-- Its own scroll, which the keyboard reaches. Both renderers write their HTML, the file's text escaped in it. -->
		{#key html ?? text}
			<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
			<div
				role="region"
				aria-label={t("media_text_preview_contents", { filename })}
				tabindex="0"
				onkeydown={selectAll}
				class="rounded-control max-h-[min(60vh,520px)] min-h-0 overflow-auto select-text [tab-size:4] [&_.msg-lc]:inline-block [&_.msg-ln]:min-w-[calc(var(--digits)*1ch+1.5rem)] {messageTextClass()} {asDocument &&
				html !== null
					? `${DOCUMENT_TEXT} px-1`
					: 'bg-(--duvet-code-bg)'}"
				{@attach highlightCodes}
			>
				{#if html === null}
					<pre
						class="px-3 py-2 font-mono text-[0.82em] wrap-anywhere whitespace-pre-wrap">{#each plainParts(text) as part}<span
								class={part.class}
								style="--lines:{part.lines}">{part.text}</span
							>{/each}</pre>
				{:else if asDocument}
					{@html html}
				{:else}
					<pre class="msg-code-block my-0! w-max max-w-none! min-w-full overflow-visible!">{@html html}</pre>
				{/if}
			</div>
		{/key}
	{/if}
	{#if preview?.guessed}<p class="text-duvet-ink2 text-xs">{t("media_text_preview_encoding")}</p>{/if}
	{#if text && kind?.kind !== "text" && html === null}
		<p class="text-duvet-ink2 text-xs">{t("media_text_preview_long")}</p>
	{/if}
	{#if preview?.truncated}
		<p class="text-duvet-ink2 text-xs">{t("media_text_preview_truncated", { size: limit })}</p>
	{/if}
</Sheet>
