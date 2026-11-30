<script lang="ts">
	import { Minimize } from "@lucide/svelte";
	import { Dialog } from "bits-ui";
	import { onDestroy, untrack } from "svelte";
	import StreamViewers from "$lib/components/StreamViewers.svelte";
	import { t } from "$lib/i18n";
	import { claimLayer, layerStyle, releaseLayer } from "$lib/overlay-layers";
	import { currentUser, incomingVideo, voiceRemoteVideoStreams, watchedStreams, watchingNow } from "$lib/stores.svelte";
	import { fullScreenStream, fullScreenToShow, leaveFullScreen } from "$lib/stream-full-screen";
	import { currentVoicePlace } from "$lib/voice-place";
	import { viewersOf } from "$lib/watching";
	import { setStreamFullScreen } from "$lib/window-controls";

	// A stream the user watches, filling the app's window, and the display where the window can be made full screen
	// (lib/stream-full-screen.ts): a tile's or the stream window's full screen button opens it. Never the user's own
	// share, which would show itself inside itself. It is a dialog of its own (bits-ui's), over whatever is on screen;
	// Esc, its button or a double click puts it away, and so does the stream going (stopped, no longer watched, the
	// voice left). The app page mounts it, as it does the stream window.

	// How long its bar and the pointer stay once the pointer rests.
	const IDLE_MS = 2500;

	const place = $derived($currentVoicePlace);
	const shown = $derived.by(() => {
		if (!place) return null;
		const available = new Set(
			$incomingVideo
				? place.states.filter((s) => s.screen_sharing && $voiceRemoteVideoStreams[s.user_id]).map((s) => s.user_id)
				: [],
		);
		return fullScreenToShow($fullScreenStream, $currentUser?.id ?? null, $watchedStreams, available);
	});
	const open = $derived(shown !== null);
	// A stream that went takes its full screen with it: it doesn't come back full screen by itself.
	$effect(() => {
		if ($fullScreenStream && !shown) leaveFullScreen();
	});

	const stream = $derived(shown ? ($voiceRemoteVideoStreams[shown] ?? null) : null);
	const title = $derived(shown && place ? t("call_stream_of", { name: place.person(shown).name }) : "");
	const label = $derived(
		shown && place ? t("call_stream_of_in", { name: place.person(shown).name, place: place.name }) : "",
	);
	const viewers = $derived.by(() => {
		if (!place || !shown) return [];
		const me = $currentUser ? { id: $currentUser.id, watching: $watchingNow } : null;
		return viewersOf(shown, place.states, me).map((id) => place.person(id));
	});

	// The window follows: full screen while a stream fills it, and as it was once it doesn't.
	let filled = false;
	$effect(() => {
		if (open === filled) return;
		filled = open;
		void setStreamFullScreen(open);
	});
	onDestroy(() => {
		if (filled) void setStreamFullScreen(false);
	});

	// The dialog's own layer, above what was open (lib/overlay-layers.ts).
	const layer = $derived(open ? claimLayer() : 0);
	$effect(() => {
		const mine = layer;
		if (mine) return () => releaseLayer(mine);
	});

	let video = $state<HTMLVideoElement | null>(null);
	$effect(() => {
		if (video && video.srcObject !== stream) video.srcObject = stream;
	});

	// The dialog's panel, which takes the focus as it opens: what's typed while a stream fills the screen is its own,
	// never the chat's behind it, which leaves a dialog's keys alone (Chat.svelte).
	let panel = $state<HTMLDivElement | null>(null);

	// The bar and the pointer show while the pointer moves, and go once it rests: the stream alone fills the screen.
	let active = $state(true);
	let idle: ReturnType<typeof setTimeout> | undefined;
	function wake() {
		active = true;
		clearTimeout(idle);
		idle = setTimeout(() => (active = false), IDLE_MS);
	}
	$effect(() => {
		if (open) untrack(wake);
		return () => clearTimeout(idle);
	});

	// In a browser, with no window of the app's to make full screen, the page itself is: leaving that (Esc is the
	// browser's own there) leaves this.
	function onfullscreenchange() {
		if (!document.fullscreenElement) leaveFullScreen();
	}
</script>

<svelte:document {onfullscreenchange} />

<Dialog.Root
	bind:open={
		() => open,
		(value) => {
			if (!value) leaveFullScreen();
		}
	}
>
	<Dialog.Portal>
		<Dialog.Content
			bind:ref={panel}
			style={layerStyle(layer)}
			class="group bg-duvet-stage fixed inset-0 z-200 outline-none select-none {active ? '' : 'cursor-none'}"
			tabindex={-1}
			onOpenAutoFocus={(e) => {
				// The dialog itself takes the focus, not its first button: the bar stays away until it's asked for. By its
				// ref: bits-ui hands this an event it never dispatches, whose currentTarget is null.
				e.preventDefault();
				panel?.focus();
			}}
			onpointermove={wake}
			onpointerdown={wake}
			ondblclick={(e) => {
				if (!(e.target as Element).closest("button")) leaveFullScreen();
			}}
		>
			<Dialog.Title class="sr-only">{label}</Dialog.Title>
			<video bind:this={video} autoplay muted playsinline class="pointer-events-none size-full object-contain"></video>
			<div
				class="absolute inset-x-0 top-0 flex items-center gap-2 p-4 transition-opacity has-focus-visible:opacity-100 motion-reduce:transition-none {active
					? 'opacity-100'
					: 'opacity-0'}"
			>
				<StreamViewers {viewers} meId={$currentUser?.id} />
				<span
					class="bg-duvet-media-scrim text-duvet-media-ink min-w-0 truncate rounded-[10px] px-3 py-1.5 text-[13px] leading-[1.2] font-semibold backdrop-blur-[14px]"
					>{title}</span
				>
				<span class="flex-1"></span>
				<button
					type="button"
					aria-label={t("call_exit_full_screen")}
					title={t("call_exit_full_screen")}
					class="bg-duvet-media-scrim text-duvet-media-ink hover:bg-fixed-white/22 grid size-8 shrink-0 place-items-center rounded-[10px] backdrop-blur-[14px] transition-colors motion-reduce:transition-none"
					onclick={leaveFullScreen}
				>
					<Minimize size={16} />
				</button>
			</div>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
