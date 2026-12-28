<script lang="ts">
	import { SvelteSet } from "svelte/reactivity";
	import {
		Download as DownloadIcon,
		ExternalLink as OpenIcon,
		FileText as FileIcon,
		Link as LinkIcon,
		Trash2 as TrashIcon,
	} from "@lucide/svelte";
	import AudioFilePlayer from "$lib/components/AudioFilePlayer.svelte";
	import ContextMenu from "$lib/components/ui/ContextMenu.svelte";
	import MenuItem from "$lib/components/ui/MenuItem.svelte";
	import DefaultStickerImage from "$lib/components/DefaultStickerImage.svelte";
	import SealedFile from "$lib/components/e2e/SealedFile.svelte";
	import SpoilerCover from "$lib/components/SpoilerCover.svelte";
	import TextFileCard from "$lib/components/TextFileCard.svelte";
	import VoiceNotePlayer from "$lib/components/VoiceNotePlayer.svelte";
	import { isImageAttachment, isTextAttachment, isVideoAttachment } from "$lib/attachment-preview";
	import { iconButtonClass } from "$lib/components/ui/recipes";
	import { getHostURL } from "$lib/common/common";
	import { stickerOf } from "$lib/context-menus";
	import { openLink } from "$lib/external-links";
	import { favouriteKey, favourites, stickerFavourite } from "$lib/favourites";
	import { t } from "$lib/i18n";
	import { spaceStickers, textFileRequest } from "$lib/stores.svelte";
	import type { MessageLink } from "$lib/urls";
	import { displayName, isSpoiler } from "$lib/spoilers";
	import { MessageType, type Message } from "$lib/types";
	import { allUp, cancelUpload, chatFileSize, fileShare, messageUploadNote, messageUploads } from "$lib/uploads";
	import { typeMayMove } from "$lib/still-images";
	import {
		MESSAGE_CARD,
		MESSAGE_CARD_ACTION,
		MESSAGE_MEDIA,
		MESSAGE_MEDIA_PENDING,
		MESSAGE_MEDIA_SUNK,
		MESSAGE_PLACEHOLDER,
	} from "$lib/message-styles";

	// A message's voice note, sticker or files as the chat shows them, for the message list and the message
	// previews (pins, search results). Images and videos fit in maxWidth × maxHeight; a click on an image or
	// a sticker calls onPreview. Two pictures or more show as one grid of tiles, each cropped to its tile (a
	// click shows it whole); one alone keeps its own shape. data-attachments marks all of it, so a click on a
	// file can be told from a click on its message. A spoiler file (lib/spoilers) is blurred under a cover
	// until a click reveals it, for as long as this view shows the message, and its name shows without the
	// prefix. A conversation's file (its `sealed`) is drawn by SealedFile alone, from what this device decrypted of it.
	// A right-click on a picture or a sticker offers View first (data-menu-lead, the default menu's), a sticker its name,
	// its place among the favourites (#749) and its Space, and a file its Open and Copy link (#445). A text file's card
	// opens its preview (#695), with its download at its end; any other file's card is its download.
	let {
		message,
		channelName,
		link = null,
		onPreview,
		maxWidth = 360,
		maxHeight = 380,
		preview = false,
	}: {
		message: Message;
		/** The room's name for the players' "now playing": "" where there's none (a conversation), null for a room the
		 * app doesn't know, which the bar names in the language of the moment. */
		channelName: string | null;
		/** The message, as the players' bar jumps to it (#445). */
		link?: MessageLink | null;
		onPreview: (src: string, alt?: string) => void;
		maxWidth?: number;
		maxHeight?: number;
		/** A message preview's (pins, search results, a thread's messages), which SealedFile draws its files for. */
		preview?: boolean;
	} = $props();

	const attachmentHost = getHostURL();
	// The spoiler files a click revealed, by attachment ID.
	const revealed = new SvelteSet<string>();
	// The pictures and videos that didn't load after their tries (loadAgain), by attachment ID, and the sticker that
	// didn't load, by its attachment ID: their places say so, in the language of the moment.
	const failedMedia = new SvelteSet<string>();
	let failedSticker = $state<string | null>(null);
	// How far the message's files are while this window sends it (lib/uploads), which every list showing it reads.
	const upload = $derived(message.nonce ? $messageUploads[message.nonce] : undefined);
	const sizes = $derived(message.attachments?.map((a) => a.size_bytes) ?? []);

	// The pictures that tile: those that are up and still there, when there are two or more.
	const tiled = $derived.by(() => {
		const pictures = (message.attachments ?? []).filter(
			(a) => isImageAttachment(a.content_type) && !a.pending && !a.deleted_at,
		);
		return pictures.length >= 2 ? pictures : [];
	});

	// A picture's or a video's box, inside maxWidth × maxHeight with its shape. A conversation's file is drawn from what
	// its sender says of it before its bytes are here, any sides from 1 to 65535: never thinner than a tap's room, so
	// it shows and takes a click (desktop-electrobun#544).
	const SEALED_BOX_LEAST = 48;
	function boxOf(att: NonNullable<Message["attachments"]>[number]): { width: number; height: number } {
		const width = att.width ?? maxWidth;
		const height = att.height ?? maxHeight;
		const scale = Math.min(maxWidth / width, maxHeight / height, 1);
		const least = att.sealed ? SEALED_BOX_LEAST : 0;
		const side = (value: number, most: number) => Math.min(most, Math.max(least, Math.round(value * scale)));
		return { width: side(width, maxWidth), height: side(height, maxHeight) };
	}

	// A file's kind, as its card says it after its size: its name's extension.
	function fileKind(name: string): string {
		const dot = name.lastIndexOf(".");
		return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1).toUpperCase() : "";
	}

	// A picture or a video that fails to load is asked for again every second, ten times, then says so.
	function loadAgain(e: Event, id: string) {
		const media = e.currentTarget as HTMLImageElement | HTMLVideoElement;
		const retries = parseInt(media.dataset.retries ?? "0");
		if (retries < 10) {
			media.dataset.retries = String(retries + 1);
			setTimeout(() => {
				const base = media.src.replace(/[&?]r=\d+/, "");
				media.src = base + (base.includes("?") ? "&" : "?") + "r=" + Date.now();
			}, 1000);
		} else {
			failedMedia.add(id);
		}
	}

	function loaded(e: Event) {
		(e.currentTarget as HTMLElement).parentElement?.querySelector(".media-skeleton")?.remove();
	}
</script>

<div data-attachments class="contents">
	{#if message.type === MessageType.Voice}
		<!-- Voice note -->
		{@const voiceAtt = message.attachments?.find((a) => a.content_type.startsWith("audio/"))}
		{#if voiceAtt?.pending}
			<div
				class="bg-duvet-card shadow-duvet-raised flex w-[300px] max-w-full items-center gap-2.5 rounded-[18px] py-[7px] pr-2.5 pl-[7px]"
			>
				<div class="bg-duvet-secondary-fill size-[34px] shrink-0 animate-pulse rounded-full"></div>
				<div class="flex flex-1 flex-col gap-1.5">
					<div class="bg-duvet-secondary-fill h-5 animate-pulse rounded"></div>
					<span class="text-duvet-ink2 text-[11px]">{t("chat_voice_note_sending")}</span>
				</div>
			</div>
		{:else if voiceAtt?.sealed}
			<SealedFile {preview} att={voiceAtt} kind="voice" authorName={message.author_name} {channelName} {link} />
		{:else if voiceAtt && !voiceAtt.deleted_at}
			<VoiceNotePlayer
				src="{attachmentHost}{voiceAtt.url ?? `/attachments/${voiceAtt.id}`}"
				attachmentId={voiceAtt.id}
				authorName={message.author_name}
				{channelName}
				{link}
			/>
		{:else}
			<div
				class="border-duvet-line text-duvet-ink2 flex h-12 items-center gap-2 rounded-[18px] border border-dashed px-4"
			>
				<TrashIcon size={16} class="shrink-0 opacity-60" />
				<span class="text-xs italic">{t("chat_voice_note_deleted")}</span>
			</div>
		{/if}
	{:else if message.default_sticker_id}
		<!-- One of the default stickers: its own animated picture, for the theme -->
		<DefaultStickerImage id={message.default_sticker_id} />
	{:else if message.sticker_attachment_id}
		{@const stickerId = message.sticker_attachment_id}
		{@const sticker = stickerOf(stickerId, $spaceStickers)}
		{@const favourite = stickerFavourite(sticker?.id, stickerId, $favourites)}
		{#if failedSticker === stickerId}
			<div
				class="border-duvet-line rounded-card flex size-[136px] flex-col items-center justify-center gap-1 border border-dashed"
			>
				<span class="text-2xl">💩</span>
				<span class="text-duvet-ink2 text-xs">{t("chat_sticker_deleted")}</span>
			</div>
		{:else}
			<button
				type="button"
				class="size-[136px] cursor-zoom-in"
				data-menu-lead="view"
				data-menu-sticker={sticker?.name}
				data-menu-space={sticker?.spaceId}
				data-menu-favourite={favourite ? favouriteKey(favourite) : undefined}
				onclick={() => onPreview(`${attachmentHost}/attachments/${stickerId}`)}
			>
				<img
					src="{attachmentHost}/attachments/{stickerId}"
					alt={t("chat_sticker_alt")}
					class="size-[136px] object-contain"
					loading="lazy"
					onerror={() => (failedSticker = stickerId)}
				/>
			</button>
		{/if}
	{:else if message.attachments && message.attachments.length > 0}
		<div class="flex max-w-full flex-col gap-1">
			{#if tiled.length > 0}
				<!-- Two side by side; three as one large and two small; more in two columns of squares -->
				<div
					class="{MESSAGE_MEDIA} grid max-w-full gap-[3px] {tiled.length === 2
						? 'aspect-[2/1.15] grid-cols-2'
						: tiled.length === 3
							? 'aspect-[3/2.1] grid-cols-[2fr_1fr] grid-rows-2'
							: 'grid-cols-2'}"
					style="width: {Math.min(360, maxWidth)}px;"
				>
					{#each tiled as att, i (att.id)}
						{@const name = displayName(att.filename)}
						{@const hidden = isSpoiler(att.filename) && !revealed.has(att.id)}
						<div
							class="bg-duvet-sunk relative min-h-0 overflow-hidden {tiled.length === 3 && i === 0
								? 'row-span-2'
								: ''} {tiled.length > 3 ? 'aspect-square' : ''}"
						>
							{@render picture(att, name, hidden, "object-cover")}
							{#if hidden}
								<SpoilerCover onReveal={() => revealed.add(att.id)} />
							{/if}
						</div>
					{/each}
				</div>
			{/if}
			{#each message.attachments as att, i}
				{@const name = displayName(att.filename)}
				{@const hidden = isSpoiler(att.filename) && !revealed.has(att.id)}
				{#if tiled.includes(att)}
					<!-- In the grid above -->
				{:else if att.pending}
					{@const share = upload ? fileShare(sizes, i, upload.sent, upload.total) : null}
					{@const pulse = share === null ? "animate-pulse" : ""}
					<!-- While its upload is followed, its share of it shows as a bar along its bottom, which takes the pulse's place -->
					{#if isImageAttachment(att.content_type)}
						<div class="{MESSAGE_MEDIA_PENDING} flex h-40 w-64 max-w-full items-center justify-center {pulse}">
							<span class="text-duvet-ink2 px-3 text-center text-xs">{t("chat_upload_file", { name })}</span>
							{@render fileBar(share)}
						</div>
					{:else if isVideoAttachment(att.content_type, name)}
						<div class="{MESSAGE_MEDIA_PENDING} flex h-44 w-80 max-w-full items-center justify-center {pulse}">
							<span class="text-duvet-ink2 px-3 text-center text-xs">{t("chat_upload_file", { name })}</span>
							{@render fileBar(share)}
						</div>
					{:else}
						<div class="{MESSAGE_CARD} relative inline-flex w-[300px] max-w-full items-center gap-2 px-3 py-3 {pulse}">
							<span class="text-duvet-ink2 min-w-0 truncate text-xs">{t("chat_upload_file", { name })}</span>
							<span class="text-duvet-ink2 shrink-0 text-xs opacity-60">{chatFileSize(att.size_bytes)}</span>
							{@render fileBar(share)}
						</div>
					{/if}
				{:else if att.deleted_at}
					{@const dw = Math.min(att.width ?? 200, maxWidth)}
					{@const dh = Math.min(att.height ?? 48, maxHeight)}
					<div
						class="{MESSAGE_PLACEHOLDER} flex flex-col items-center justify-center gap-1"
						style="width: {dw}px; height: {dh}px; max-width: 100%;"
					>
						<TrashIcon size={18} class="opacity-60" />
						<span class="text-xs">{t("chat_attachment_deleted")}</span>
					</div>
				{:else if isImageAttachment(att.content_type)}
					{@const box = boxOf(att)}
					<div class={MESSAGE_MEDIA_SUNK} style="width: {box.width}px; height: {box.height}px; max-width: 100%;">
						{@render picture(att, name, hidden, "object-contain")}
						{#if hidden}
							<SpoilerCover onReveal={() => revealed.add(att.id)} />
						{/if}
					</div>
				{:else if isVideoAttachment(att.content_type, name)}
					{@const box = boxOf(att)}
					<div class={MESSAGE_MEDIA_SUNK} style="width: {box.width}px; height: {box.height}px; max-width: 100%;">
						{#if att.sealed}
							<div class="size-full {hidden ? 'blur-xl' : ''}" inert={hidden}>
								<SealedFile {preview} {att} kind="video" {hidden} />
							</div>
						{:else if failedMedia.has(att.id)}
							{@render mediaFailed()}
						{:else}
							<div
								class="media-skeleton bg-duvet-secondary-fill absolute inset-0 flex animate-pulse items-center justify-center"
							>
								<span class="text-duvet-ink2 text-xs">{t("chat_video_loading")}</span>
							</div>
							<!-- svelte-ignore a11y_media_has_caption -->
							<video
								src="{attachmentHost}{att.url ?? `/attachments/${att.id}`}"
								controls
								class="relative h-full w-full {hidden ? 'blur-xl' : ''}"
								inert={hidden}
								onloadeddata={loaded}
								onerror={(e) => loadAgain(e, att.id)}
							></video>
						{/if}
						{#if hidden}
							<SpoilerCover onReveal={() => revealed.add(att.id)} />
						{/if}
					</div>
				{:else if att.content_type.startsWith("audio/")}
					<!-- As wide as the player. It clips only while hidden: the volume slider pops out above it. -->
					<div class="rounded-card relative max-w-87.5 {hidden ? 'overflow-hidden' : ''}">
						<div class={hidden ? "blur-md" : ""} inert={hidden}>
							{#if att.sealed}
								<SealedFile {preview} {att} kind="audio" authorName={message.author_name} {channelName} {link} />
							{:else}
								<AudioFilePlayer
									src="{attachmentHost}{att.url ?? `/attachments/${att.id}`}"
									attachmentId={att.id}
									filename={name}
									sizeBytes={att.size_bytes}
									authorName={message.author_name}
									{channelName}
									{link}
								/>
							{/if}
						</div>
						{#if hidden}
							<SpoilerCover onReveal={() => revealed.add(att.id)} />
						{/if}
					</div>
				{:else}
					{@const kind = fileKind(name)}
					{@const size = chatFileSize(att.size_bytes)}
					{@const detail = kind ? t("chat_file_size_kind", { size, kind }) : size}
					{@const url = `${attachmentHost}${att.url ?? `/attachments/${att.id}`}`}
					<!-- Its menu opens it and copies its link, as its card's link does (#445); a conversation's file, saved as
					     bytes and never opened (Review Focus 6), has none. -->
					<ContextMenu disabled={!!att.sealed}>
						{#snippet target(props)}
							<div {...props} class="rounded-card relative w-[300px] max-w-full overflow-hidden">
								{#if att.sealed}
									<div class={hidden ? "blur-md" : ""} inert={hidden}>
										<SealedFile {preview} {att} kind="file" />
									</div>
								{:else if isTextAttachment(att.content_type, name)}
									<div class={hidden ? "blur-md" : ""} inert={hidden}>
										<TextFileCard
											{name}
											{detail}
											label={t("settings_attachment_preview_named", { name })}
											onOpen={() => textFileRequest.set({ id: att.id, src: url, name, contentType: att.content_type })}
										>
											{#snippet download()}
												<a
													href={url}
													target="_blank"
													rel="noopener noreferrer"
													class={iconButtonClass()}
													title={t("settings_attachment_download")}
													aria-label={t("settings_attachment_download_named", { name })}
												>
													<DownloadIcon size={16} />
												</a>
											{/snippet}
										</TextFileCard>
									</div>
								{:else}
									<a
										href={url}
										target="_blank"
										rel="noopener noreferrer"
										class="{MESSAGE_CARD_ACTION} text-duvet-ink flex items-center gap-2.5 p-2.5 no-underline {hidden
											? 'blur-md'
											: ''}"
										inert={hidden}
									>
										<span
											class="bg-duvet-secondary-fill text-duvet-accent-text rounded-row grid size-10 shrink-0 place-items-center"
										>
											<FileIcon size={20} />
										</span>
										<span class="flex min-w-0 flex-1 flex-col gap-0.5">
											<span class="truncate text-[13.5px] leading-tight font-semibold">{name}</span>
											<span class="text-duvet-ink2 text-[11.5px] leading-tight">{detail}</span>
										</span>
										<DownloadIcon size={16} class="text-duvet-ink2 mr-1 shrink-0" />
									</a>
								{/if}
								{#if hidden}
									<SpoilerCover onReveal={() => revealed.add(att.id)} />
								{/if}
							</div>
						{/snippet}
						<MenuItem icon={OpenIcon} onSelect={() => openLink(url)}>{t("shell_menu_open")}</MenuItem>
						<MenuItem icon={LinkIcon} onSelect={() => void navigator.clipboard.writeText(url).catch(console.error)}
							>{t("shell_menu_copy_link")}</MenuItem
						>
					</ContextMenu>
				{/if}
			{/each}
			{#if upload && message.attachments.some((a) => a.pending)}
				<p class="text-duvet-ink2 flex items-center gap-2 px-1 text-xs">
					<span class="tabular-nums">{messageUploadNote(sizes, upload.sent, upload.total)}</span>
					{#if !allUp(upload.sent, upload.total)}
						<!-- Only while its bytes go up: once they're all up, the API may post the message whatever happens here. It
						     takes the pointer the message being sent doesn't. -->
						<button
							type="button"
							class="text-duvet-ink pointer-events-auto cursor-pointer hover:underline"
							aria-label={t("chat_upload_cancel_label")}
							onclick={() => cancelUpload(message.nonce!)}>{t("chat_upload_cancel")}</button
						>
					{/if}
				</p>
			{/if}
		</div>
	{/if}
</div>

<!-- A picture in its box, which a click shows whole: pulsing until it loads, blurred while it's a spoiler -->
{#snippet picture(att: NonNullable<Message["attachments"]>[number], name: string, hidden: boolean, fit: string)}
	{#if att.sealed}
		<div class="size-full {hidden ? 'blur-xl' : ''}" inert={hidden}>
			<SealedFile {preview} {att} kind="image" {fit} onPreview={(src) => onPreview(src, name)} />
		</div>
	{:else}
		{@render network(att, name, hidden, fit)}
	{/if}
{/snippet}

<!-- A picture of a room's message, at the API's URL -->
{#snippet network(att: NonNullable<Message["attachments"]>[number], name: string, hidden: boolean, fit: string)}
	{#if failedMedia.has(att.id)}
		{@render mediaFailed()}
	{:else}
		<button
			type="button"
			class="group/tile relative block size-full cursor-zoom-in overflow-hidden"
			data-menu-lead="view"
			inert={hidden}
			onclick={() => onPreview(`${attachmentHost}${att.url ?? `/attachments/${att.id}`}`, name)}
		>
			<div class="media-skeleton bg-duvet-secondary-fill absolute inset-0 animate-pulse"></div>
			<img
				src="{attachmentHost}{att.url ?? `/attachments/${att.id}`}"
				alt={name}
				data-static={typeMayMove(att.content_type) ? undefined : ""}
				class="relative size-full text-transparent transition-transform duration-[350ms] group-hover/tile:scale-[1.03] motion-reduce:transition-none {fit} {hidden
					? 'blur-xl'
					: ''}"
				loading="lazy"
				onload={loaded}
				onerror={(e) => loadAgain(e, att.id)}
			/>
		</button>
	{/if}
{/snippet}

<!-- A picture or a video that didn't load after its tries, in its place -->
{#snippet mediaFailed()}
	<div class="bg-duvet-secondary-fill flex h-full w-full flex-col items-center justify-center gap-1">
		<span class="text-2xl">💩</span>
		<span class="text-duvet-ink2 text-xs">{t("chat_media_load_failed")}</span>
	</div>
{/snippet}

{#snippet fileBar(share: number | null)}
	{#if share !== null}
		<span class="bg-duvet-ink/10 absolute inset-x-3 bottom-1.5 h-1 overflow-hidden rounded-full" aria-hidden="true">
			<span class="bg-duvet-accent block h-full rounded-full" style="width: {share * 100}%"></span>
		</span>
	{/if}
{/snippet}
