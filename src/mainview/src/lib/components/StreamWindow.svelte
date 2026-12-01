<script lang="ts" module>
	// Where the window was dragged, as its distance from the app's bottom right corner, for the session: the app page
	// mounts it again on every READY. It starts in the corner, where its menu's Reset position puts it back (#445).
	const FIRST_SPOT = { right: 16, bottom: 16 };
	let kept = FIRST_SPOT;
</script>

<script lang="ts">
	import { ArrowUpRight, Maximize, RotateCcw, X } from "@lucide/svelte";
	import ContextMenu from "$lib/components/ui/ContextMenu.svelte";
	import MenuItem from "$lib/components/ui/MenuItem.svelte";
	import MenuSeparator from "$lib/components/ui/MenuSeparator.svelte";
	import { onDestroy, onMount } from "svelte";
	import StreamViewers from "$lib/components/StreamViewers.svelte";
	import { streamWindowBox } from "$lib/corner";
	import { t } from "$lib/i18n";
	import { chatsOnScreen } from "$lib/on-screen";
	import {
		currentUser,
		incomingVideo,
		isScreenSharing,
		voiceLocalVideoStream,
		voiceRemoteVideoStreams,
		watchedStreams,
		watchingNow,
	} from "$lib/stores.svelte";
	import { startMediaBridge } from "$lib/media-popout.svelte";
	import { openVoicePlaceWith } from "$lib/media-source";
	import { enterFullScreen, fullScreenStream } from "$lib/stream-full-screen";
	import { draggedWindowWidth, SIZE_STEP, streamWindowSize } from "$lib/stream-sizes";
	import { streamSizes } from "$lib/stream-sizes.svelte";
	import { stopScreenShare } from "$lib/voice";
	import { currentVoicePlace, type VoicePlace } from "$lib/voice-place";
	import { stopWatching, streamToShow, viewersOf } from "$lib/watching";

	// A stream the user shares or watches, while the view of its room or call isn't on screen (desktop#299): their own
	// screen first, else the last one they opened. A click goes back to the view, a drag moves it, its top left corner
	// resizes it, and its ✕ stops it. Someone else's can fill the screen (StreamFullScreen.svelte), and needs no window
	// while it does; the user's own can't, as it would show itself inside itself (lib/stream-full-screen.ts).
	let { onOpen }: { onOpen: (place: VoicePlace) => void } = $props();

	// The app page's way of opening a voice room's view or a call's chat is given to this window, which is there as long
	// as the app is: it hands it on to the call panel's first line, and to the pop-out's (lib/media-source.ts).
	// The media controls' pop-out needs the same life: the main window's side of it starts and stops here, so the
	// controls can pop out whether or not the sidebar shows (lib/media-popout.svelte.ts).
	onMount(() => {
		openVoicePlaceWith(onOpen);
		const stopBridge = startMediaBridge();
		return () => {
			stopBridge();
			openVoicePlaceWith(null);
		};
	});

	// A press that moves farther than this is a drag, not a click.
	const CLICK_SLOP = 4;

	const place = $derived($currentVoicePlace);
	const shown = $derived.by(() => {
		if (!place || $chatsOnScreen.has(place.id) || $fullScreenStream) return null;
		const available = new Set(
			$incomingVideo
				? place.states.filter((s) => s.screen_sharing && $voiceRemoteVideoStreams[s.user_id]).map((s) => s.user_id)
				: [],
		);
		return streamToShow($isScreenSharing && !!$voiceLocalVideoStream, $watchedStreams, available);
	});
	const stream = $derived(
		!shown ? null : shown.own ? $voiceLocalVideoStream : ($voiceRemoteVideoStreams[shown.userId] ?? null),
	);
	const sharerId = $derived(!shown ? null : shown.own ? ($currentUser?.id ?? null) : shown.userId);
	const title = $derived(
		!shown || !place
			? ""
			: shown.own
				? t("call_stream_own")
				: t("call_stream_of", { name: place.person(shown.userId).name }),
	);
	// What a screen reader hears of the window: whose screen, and where.
	const label = $derived(
		!shown || !place
			? ""
			: shown.own
				? t("call_stream_own_in", { place: place.name })
				: t("call_stream_of_in", { name: place.person(shown.userId).name, place: place.name }),
	);
	const viewers = $derived.by(() => {
		if (!place || !sharerId) return [];
		const me = $currentUser ? { id: $currentUser.id, watching: $watchingNow } : null;
		return viewersOf(sharerId, place.states, me).map((id) => place.person(id));
	});

	let viewWidth = $state(0);
	let viewHeight = $state(0);
	let spot = $state.raw(kept);
	// As wide as the user made it, by its top left corner, and remembered (lib/stream-sizes.ts): 16 to 9, and never
	// more than the app's window has room for. While the corner is dragged the width is the drag's.
	let dragWidth = $state<number | null>(null);
	const size = $derived(streamWindowSize(dragWidth ?? streamSizes.window, viewWidth, viewHeight));
	// Inside the app's window, which can shrink after a drag.
	const right = $derived(clamp(spot.right, viewWidth - size.width));
	const bottom = $derived(clamp(spot.bottom, viewHeight - size.height));

	function clamp(value: number, max: number): number {
		return Math.min(Math.max(value, 0), Math.max(max, 0));
	}

	// Where it is while it shows, so a call card goes right above it when it covers the card's place (lib/corner.ts).
	$effect(() => {
		streamWindowBox.set(shown && place ? { right, bottom, width: size.width, height: size.height } : null);
	});
	onDestroy(() => streamWindowBox.set(null));

	let video = $state<HTMLVideoElement | null>(null);
	$effect(() => {
		if (video && video.srcObject !== stream) video.srcObject = stream;
	});

	let drag: { pointer: number; x: number; y: number; right: number; bottom: number; moved: boolean } | null = null;

	function onpointerdown(e: PointerEvent) {
		if (e.button !== 0 || (e.target as Element).closest("button")) return;
		drag = { pointer: e.pointerId, x: e.clientX, y: e.clientY, right, bottom, moved: false };
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
	}

	function onpointermove(e: PointerEvent) {
		if (!drag || drag.pointer !== e.pointerId) return;
		const dx = e.clientX - drag.x;
		const dy = e.clientY - drag.y;
		if (!drag.moved && Math.hypot(dx, dy) <= CLICK_SLOP) return;
		drag.moved = true;
		spot = kept = {
			right: clamp(drag.right - dx, viewWidth - size.width),
			bottom: clamp(drag.bottom - dy, viewHeight - size.height),
		};
	}

	function onpointerup(e: PointerEvent) {
		if (!drag || drag.pointer !== e.pointerId) return;
		const clicked = !drag.moved;
		drag = null;
		if (clicked && place) onOpen(place);
	}

	function onpointercancel() {
		drag = null;
	}

	function onkeydown(e: KeyboardEvent) {
		if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ") || !place) return;
		e.preventDefault();
		onOpen(place);
	}

	// The corner the window grows from: its bottom right one stays where the window was put.
	let resizeFrom: { x: number; y: number; width: number } | null = null;

	function startResize(e: PointerEvent) {
		if (e.button !== 0) return;
		e.preventDefault();
		resizeFrom = { x: e.clientX, y: e.clientY, width: size.width };
		dragWidth = size.width;
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
	}

	function moveResize(e: PointerEvent) {
		if (resizeFrom)
			dragWidth = draggedWindowWidth(resizeFrom.width, e.clientX - resizeFrom.x, e.clientY - resizeFrom.y);
	}

	// Saved as the width the window has, which the app's window may have held under the drag's.
	function endResize() {
		if (dragWidth !== null) streamSizes.window = size.width;
		resizeFrom = null;
		dragWidth = null;
	}

	// The window going mid-drag (the stream stopped, or fills the screen) takes its pointer's capture with it, and no up
	// or cancel comes to end the drag: shown again, it would keep the drag's size, and follow the next pointer over it.
	function dropDrags() {
		drag = null;
		resizeFrom = null;
		dragWidth = null;
	}

	// The same corner from the keyboard: the arrows move it 16 px at a time, up and left for wider.
	function keyResize(e: KeyboardEvent) {
		const wider = e.key === "ArrowLeft" || e.key === "ArrowUp";
		if (!wider && e.key !== "ArrowRight" && e.key !== "ArrowDown") return;
		e.preventDefault();
		streamSizes.window = streamWindowSize(size.width + (wider ? SIZE_STEP : -SIZE_STEP), viewWidth, viewHeight).width;
	}

	// Your own screen stops being shared; someone else's stops being watched, at once.
	function stop() {
		if (!shown || !place) return;
		if (shown.own) stopScreenShare(place.id);
		else stopWatching(shown.userId);
	}
</script>

<svelte:window bind:innerWidth={viewWidth} bind:innerHeight={viewHeight} />

{#if shown && place}
	{@const at = place}
	{@const own = shown.own}
	<!-- A right-click opens its room or call, as its click does, stops it, as its ✕ does, and puts it back in its corner
	     (#445). -->
	<ContextMenu>
		{#snippet target(props)}
			<div
				{...props}
				role="button"
				tabindex="0"
				aria-label={label}
				class="group bg-duvet-stage shadow-duvet-float inset-ring-fixed-white/8 fixed z-40 cursor-pointer touch-none overflow-hidden rounded-2xl inset-ring-1 select-none"
				style="right: {right}px; bottom: {bottom}px; width: {size.width}px; height: {size.height}px;"
				{onpointerdown}
				{onpointermove}
				{onpointerup}
				{onpointercancel}
				{onkeydown}
				{@attach () => dropDrags}
			>
				<video bind:this={video} autoplay muted playsinline class="pointer-events-none size-full object-contain"
				></video>
				<div
					class="absolute inset-x-0 top-0 flex items-center gap-1.5 p-2 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 motion-reduce:transition-none"
				>
					<StreamViewers {viewers} meId={$currentUser?.id} />
					<span
						class="bg-duvet-media-scrim text-duvet-media-ink min-w-0 truncate rounded-[10px] px-2.5 py-[5px] text-xs leading-[1.2] font-semibold backdrop-blur-[14px]"
						>{title}</span
					>
					<span class="flex-1"></span>
					{#if !shown.own}
						{@const sharer = shown.userId}
						<button
							type="button"
							aria-label={t("call_full_screen")}
							title={t("call_full_screen")}
							class="bg-duvet-media-scrim text-duvet-media-ink hover:bg-fixed-white/22 rounded-tile grid size-[26px] shrink-0 place-items-center backdrop-blur-[14px] transition-colors motion-reduce:transition-none"
							onclick={() => enterFullScreen(sharer)}
						>
							<Maximize size={13} />
						</button>
					{/if}
					<button
						type="button"
						aria-label={shown.own ? t("call_stop_sharing") : t("call_stop_watching")}
						title={shown.own ? t("call_stop_sharing") : t("call_stop_watching")}
						class="bg-duvet-media-scrim text-duvet-media-ink hover:bg-duvet-call-red hover:text-fixed-white rounded-tile grid size-[26px] shrink-0 place-items-center backdrop-blur-[14px] transition-colors motion-reduce:transition-none"
						onclick={stop}
					>
						<X size={14} />
					</button>
				</div>
				<!-- The top left corner resizes the window. A button, so a press on it doesn't drag or open the window. -->
				<button
					type="button"
					aria-label={t("call_resize_stream_window")}
					title={t("call_resize_stream_window")}
					class="focus-visible:bg-duvet-accent absolute top-0 left-0 z-10 size-3.5 cursor-nwse-resize touch-none rounded-br-lg outline-none focus-visible:opacity-100 {dragWidth !==
					null
						? 'bg-duvet-accent'
						: 'bg-fixed-white/45 opacity-0 group-hover:opacity-100'}"
					onpointerdown={startResize}
					onpointermove={moveResize}
					onpointerup={endResize}
					onpointercancel={endResize}
					onkeydown={keyResize}
				></button>
			</div>
		{/snippet}
		<MenuItem icon={ArrowUpRight} onSelect={() => onOpen(at)}>{t("call_open_place", { place: at.name })}</MenuItem>
		<MenuItem icon={X} onSelect={stop}>{own ? t("call_stop_sharing") : t("call_stop_watching")}</MenuItem>
		<MenuSeparator />
		<MenuItem icon={RotateCcw} onSelect={() => (spot = kept = FIRST_SPOT)}>{t("call_stream_window_reset")}</MenuItem>
	</ContextMenu>
{/if}
