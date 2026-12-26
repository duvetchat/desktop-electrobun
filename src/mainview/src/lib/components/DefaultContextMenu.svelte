<script lang="ts">
	import { onMount, type Component } from "svelte";
	import { get } from "svelte/store";
	import {
		ArrowUpRight,
		Copy,
		ExternalLink,
		Image as ImageIcon,
		Link as LinkIcon,
		Maximize2,
		Search,
		SendHorizontal,
		SquareTerminal,
		Star,
		StarOff,
		TextQuote,
	} from "@lucide/svelte";
	import { base64Bytes, pngBlob } from "$lib/activity-thumbnail";
	import { copyPicture } from "$lib/copy-picture";
	import { decryptedFiles } from "$lib/e2e/decrypted-files.svelte";
	import {
		defaultMenuOf,
		isMenuKey,
		KeyMenuEcho,
		keyMenuPoint,
		menuSelection,
		pickSelection,
		readTarget,
		searchLabel,
		TEXT_FIELD,
		type DefaultItem,
	} from "$lib/default-menu";
	import { getElectrobunRpc, isElectrobunWindow } from "$lib/electrobun-rpc";
	import { openInBrowser } from "$lib/external-links";
	import { favouriteActionNow, setFavourite } from "$lib/favourites";
	import { t } from "$lib/i18n";
	import { rawOf } from "$lib/message-box";
	import { canQuote, quoteIn } from "$lib/quotes";
	import { friendsReady, gatewaySpaces, openPlaceRequest, searchEverywhereRequest } from "$lib/stores.svelte";
	import { toast } from "$lib/stores/toast.svelte";
	import ContextMenu from "$lib/components/ui/ContextMenu.svelte";
	import MenuItem from "$lib/components/ui/MenuItem.svelte";
	import MenuSeparator from "$lib/components/ui/MenuSeparator.svelte";

	// Duvet's own menu for a right-click that no menu of the app's took (#423), in the desktop app, in place of the
	// webview's: for selected text, a link, a picture or a video (lib/default-menu.ts), and nothing anywhere else. A text
	// field keeps the webview's menu, whose spelling suggestions and Paste the page can't give. Shift+F10 and the
	// context-menu key open, for what has the focus, the menu a right-click there would. A picture's menu starts with
	// what its click does, View or Send, which the menu does by clicking it, and a sticker's has its name and Space
	// (#445), and adds it to the favourites or removes it from them (#749).
	let {
		main,
		dev,
	}: {
		/** The app's main window, whose Bun side opens links and copies pictures (src/bun/index.ts). */
		main: boolean;
		/** A development build, whose main window has DevTools in the menu. */
		dev: boolean;
	} = $props();

	let open = $state(false);
	let groups = $state.raw<DefaultItem[][]>([]);
	// The menu's own trigger, hidden: a right-click anywhere is handed to it, which opens the menu at the pointer.
	let trigger = $state<HTMLElement>();
	// What the menu is about, as it opened: where the right-click was, the selection it's on, and what had the focus,
	// which gets it back as the menu closes, unless what was picked takes it (the message box, the search).
	let at: Element | null = null;
	let range: Range | null = null;
	let focusBefore: HTMLElement | null = null;
	let keepFocus = false;
	const echo = new KeyMenuEcho();

	function onContextMenu(e: MouseEvent) {
		if (e.defaultPrevented || e.target === trigger) return;
		const el = e.target instanceof Element ? e.target : null;
		// Inside a menu of the app's, open: no menu over it.
		if (el?.closest('[role="menu"]')) {
			e.preventDefault();
			return;
		}
		const picked = el && !el.closest(TEXT_FIELD) ? menuSelection(e) : null;
		const app = main && isElectrobunWindow();
		const menu = defaultMenuOf(readTarget(el, picked ? pickSelection(picked) : null, location.origin), {
			favourite: favouriteActionNow,
			quote: (messageId) => !!el && canQuote(el, messageId),
			search: get(friendsReady),
			app,
			devTools: dev && app,
		});
		// A text field: the webview's own menu.
		if (menu === "native") return;
		e.preventDefault();
		if (!menu || !trigger) return;
		groups = menu;
		at = el;
		range = picked?.cloneRange() ?? null;
		const active = document.activeElement;
		focusBefore = active instanceof HTMLElement && active !== document.body ? active : null;
		keepFocus = false;
		// To the trigger, whose handler (bits-ui's) Svelte calls as the event bubbles through the page.
		trigger.dispatchEvent(
			new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY }),
		);
	}

	// The keyboard's menu, for what has the focus, or for the selected text: the menu event a right-click would send,
	// at its bottom left. One the webview sends too (Windows does, as the key goes up) is dropped (echo).
	function onKeyDown(e: KeyboardEvent) {
		if (e.defaultPrevented || !isMenuKey(e)) return;
		const active = document.activeElement;
		const focused = active instanceof HTMLElement && active !== document.body ? active : null;
		// In a text field the webview opens its own menu, as a right-click there does; in an open menu, the menu's keys.
		if (focused?.closest(`${TEXT_FIELD}, [role="menu"]`)) return;
		e.preventDefault();
		let target: Element = focused ?? document.body;
		let rect: { left: number; bottom: number } = target.getBoundingClientRect();
		const selection = window.getSelection();
		const selected = selection && !selection.isCollapsed && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
		if (selected && (!focused || focused.contains(selected.commonAncestorContainer))) {
			const last = [...selected.getClientRects()].at(-1);
			const end = selected.endContainer;
			const holder = end instanceof Element ? end : end.parentElement;
			if (last && holder) {
				rect = last;
				target = holder;
			}
		}
		const { x, y } = keyMenuPoint(rect, { width: window.innerWidth, height: window.innerHeight });
		echo.opened(performance.now());
		target.dispatchEvent(
			new MouseEvent("contextmenu", {
				bubbles: true,
				cancelable: true,
				clientX: x,
				clientY: y,
				button: 2,
				view: window,
			}),
		);
	}

	function dropEcho(e: MouseEvent) {
		if (!e.isTrusted || !echo.takes(performance.now())) return;
		e.preventDefault();
		e.stopImmediatePropagation();
	}

	function onPointerDown(e: PointerEvent) {
		if (e.button === 2) echo.pressed();
	}

	onMount(() => {
		window.addEventListener("pointerdown", onPointerDown, true);
		window.addEventListener("contextmenu", dropEcho, true);
		window.addEventListener("contextmenu", onContextMenu);
		window.addEventListener("keydown", onKeyDown);
		return () => {
			window.removeEventListener("pointerdown", onPointerDown, true);
			window.removeEventListener("contextmenu", dropEcho, true);
			window.removeEventListener("contextmenu", onContextMenu);
			window.removeEventListener("keydown", onKeyDown);
		};
	});

	function closeFocus(e: Event) {
		e.preventDefault();
		if (!keepFocus) focusBefore?.focus({ preventScroll: true });
	}

	const copyText = (text: string) =>
		navigator.clipboard.writeText(text).catch((err: unknown) => console.error("[menu] couldn't copy:", err));

	// Bun fetches the picture and the webview writes it, in the formats every app pastes (lib/copy-picture.ts, #450).
	// Called in the menu's pick, so the clipboard's write starts in the user's gesture. A conversation's picture this
	// device decrypted is copied from memory, as nothing outside the page can fetch its blob: URL.
	function copyImage(src: string) {
		void copyPicture(src, {
			fetch: async (url) => {
				const decrypted = decryptedFiles.blobOf(url);
				if (decrypted) return new Uint8Array(await decrypted.arrayBuffer());
				const rpc = await getElectrobunRpc();
				const picture = rpc ? await rpc.request.pictureForCopy({ url }) : null;
				return picture ? base64Bytes(picture) : null;
			},
			toPng: pngBlob,
			item: (parts) => new ClipboardItem(parts),
			write: (items) => navigator.clipboard.write(items),
		}).then((copied) => {
			if (!copied) toast(t("shell_copy_image_failed"), "error");
		});
	}

	function act(item: DefaultItem) {
		switch (item.id) {
			case "view":
			case "send":
				// What takes it (the viewer, the message box) takes the focus too.
				keepFocus = true;
				at?.closest<HTMLElement>("[data-menu-lead]")?.click();
				return;
			case "copy-name":
				void copyText(item.text);
				return;
			case "add-favourite":
			case "remove-favourite":
				void setFavourite(item.sticker, item.id === "add-favourite");
				return;
			case "open-space":
				keepFocus = true;
				openPlaceRequest.set({ id: crypto.randomUUID(), spaceId: item.spaceId, how: "here" });
				return;
			case "copy-selection":
				// As a copy of it reads (rawOf): an emoji as its character, a custom one as :name:.
				if (range) void copyText(rawOf(range.cloneContents()));
				return;
			case "quote":
				keepFocus = true;
				if (at) quoteIn(at, item.messageId, item.text);
				return;
			case "search":
				keepFocus = true;
				searchEverywhereRequest.set({ id: crypto.randomUUID(), text: item.text.replace(/\s+/g, " ").trim() });
				return;
			case "open-link":
				openInBrowser(item.href);
				return;
			case "copy-link":
				void copyText(item.href);
				return;
			case "open-media":
				openInBrowser(item.src);
				return;
			case "copy-image":
				copyImage(item.src);
				return;
			case "copy-media-link":
				void copyText(item.src);
				return;
			case "devtools":
				void getElectrobunRpc().then((rpc) => rpc?.send.openDevTools());
				return;
		}
	}

	const ICONS: Record<DefaultItem["id"], Component<{ size?: number | string }>> = {
		view: Maximize2,
		send: SendHorizontal,
		"copy-name": Copy,
		"add-favourite": Star,
		"remove-favourite": StarOff,
		"open-space": ArrowUpRight,
		"copy-selection": Copy,
		quote: TextQuote,
		search: Search,
		"open-link": ExternalLink,
		"copy-link": LinkIcon,
		"open-media": ExternalLink,
		"copy-image": ImageIcon,
		"copy-media-link": LinkIcon,
		devtools: SquareTerminal,
	};

	function labelOf(item: DefaultItem): string {
		switch (item.id) {
			case "view":
				return t("shell_menu_view");
			case "send":
				return t("chat_send");
			case "copy-name":
				return t("shell_menu_copy");
			case "add-favourite":
				return t("media_favourite_add");
			case "remove-favourite":
				return t("media_favourite_remove");
			case "open-space":
				return t("shell_menu_open_space", {
					name: $gatewaySpaces.find((s) => s.id === item.spaceId)?.name ?? t("chat_search_space_unknown"),
				});
			case "copy-selection":
				return t("shell_menu_copy");
			case "quote":
				return t("shell_menu_quote");
			case "search":
				return searchLabel(item.text);
			case "open-link":
				return t("shell_menu_open_link");
			case "copy-link":
				return t("shell_menu_copy_link");
			case "open-media":
				return item.type === "image" ? t("shell_menu_open_image") : t("shell_menu_open_video");
			case "copy-image":
				return t("shell_menu_copy_image");
			case "copy-media-link":
				return item.type === "image" ? t("shell_menu_copy_image_link") : t("shell_menu_copy_video_link");
			case "devtools":
				return t("shell_menu_devtools");
		}
	}

	// The menu's name for a screen reader: what it's for, by its first group.
	const menuLabel = $derived.by(() => {
		const first = groups[0]?.[0];
		if (!first || first.id === "devtools") return t("shell_menu_for_developer");
		if (first.id === "copy-selection") return t("shell_menu_for_selection");
		if (first.id === "open-link" || first.id === "copy-link") return t("shell_menu_for_link");
		return "type" in first && first.type === "video" ? t("shell_menu_for_video") : t("shell_menu_for_image");
	});
</script>

<ContextMenu bind:open label={menuLabel} onCloseAutoFocus={closeFocus}>
	{#snippet target(props)}
		<span {...props} bind:this={trigger} class="hidden" aria-hidden="true"></span>
	{/snippet}
	{#each groups as group, i (i)}
		{#if i > 0}<MenuSeparator />{/if}
		{#each group as item (item.id)}
			<MenuItem icon={ICONS[item.id]} onSelect={() => act(item)}>{labelOf(item)}</MenuItem>
		{/each}
	{/each}
</ContextMenu>
