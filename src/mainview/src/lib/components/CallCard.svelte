<script lang="ts">
	import { activeCall, activeVoiceRoomId, conversations, currentUser } from "$lib/stores.svelte";
	import { acceptCall, cancelCall, sendEventMessage } from "$lib/api/ws/connection";
	import { MessageCircle, Phone, PhoneIncoming, PhoneOff, PhoneOutgoing } from "@lucide/svelte";
	import ContextMenu from "$lib/components/ui/ContextMenu.svelte";
	import MenuItem from "$lib/components/ui/MenuItem.svelte";
	import MenuSeparator from "$lib/components/ui/MenuSeparator.svelte";
	import GroupMark from "$lib/components/GroupMark.svelte";
	import UserAvatar from "$lib/components/UserAvatar.svelte";
	import { getAvatarURL } from "$lib/common/common";
	import { audioStore } from "$lib/stores/audio.svelte";
	import { callRings } from "$lib/status";
	import { callCardFace } from "$lib/calls";
	import { FLOATING_CARD } from "$lib/components/ui/recipes";
	import { t } from "$lib/i18n";
	import { openCallChatWith } from "$lib/media-source";
	import { placeStyle } from "$lib/notice-place";
	import { noticeArea, watchNoticePlace } from "$lib/stores/notice-place.svelte";
	import { onDestroy, onMount } from "svelte";
	import { cubicIn } from "svelte/easing";
	import { fly } from "svelte/transition";
	import { motionMs } from "$lib/motion";

	// A call ringing here, or one the user places, as a notice at the top centre of the app (#357: the redesign moves
	// it there from the bottom right corner, DECISIONS.md): it covers nothing else and takes no focus, so the user goes
	// on with what they were doing. A click on its name opens the call's chat.
	let { onOpen }: { onOpen: (conversationId: string) => void } = $props();

	// The call panel's first line opens a call's chat too, while the call still rings (lib/media-source.ts).
	onMount(() => {
		openCallChatWith(onOpen);
		return () => openCallChatWith(null);
	});

	const call = $derived($activeCall);
	const ringing = $derived(call?.state === "ringing");
	const shown = $derived(call?.state === "ringing" || call?.state === "calling");
	const face = $derived(
		call
			? callCardFace(
					call,
					$conversations.find((c) => c.id === call.conversationId),
					$currentUser?.id,
				)
			: null,
	);

	// Its place is read from the window's title line while it shows (lib/notice-place.ts): the same distance under it
	// on every system and on the web. Until it is, the classes hold it where the shell's line puts it. The mentions'
	// notices are told how tall it is, and start under it.
	let height = $state(0);
	$effect(() => {
		if (shown) return watchNoticePlace();
	});
	$effect(() => {
		noticeArea.callHeight = shown ? height : 0;
		return () => {
			noticeArea.callHeight = 0;
		};
	});
	const place = $derived(noticeArea.place ? placeStyle(noticeArea.place) : undefined);

	let ringAudio: HTMLAudioElement | null = null;

	// In do not disturb a call coming in shows without its ring.
	$effect(() => {
		if (call && callRings(call.state, $currentUser?.status)) {
			if (!ringAudio) {
				ringAudio = audioStore.playLoop("voice_calling");
			}
		} else {
			ringAudio?.pause();
			if (ringAudio) ringAudio.currentTime = 0;
			ringAudio = null;
		}
	});

	onDestroy(() => {
		ringAudio?.pause();
	});

	function open() {
		if (call) onOpen(call.conversationId);
	}

	function accept() {
		if (!call) return;
		const convId = call.conversationId;
		acceptCall(convId);
		activeCall.update((c) => (c ? { ...c, state: "connected" } : null));
		// Delay slightly so gateway processes CALL_ACCEPT before VoiceChat sends VOICE_JOIN
		setTimeout(() => activeVoiceRoomId.set(convId), 50);
	}

	function decline() {
		if (!call) return;
		sendEventMessage("CALL_DECLINE", { conversation_id: call.conversationId });
		activeCall.set(null);
	}

	// The calling card goes, and the user's own call no longer shows as ringing the others; the gateway decides the
	// rest. When it ends the call, CALL_ENDED takes it away. When the user called back into a call going on after
	// hanging up, it takes just their voice out (decision 64): the call goes on, and its conversation shows it with
	// Join, as after hanging up.
	function cancel() {
		if (!call) return;
		cancelCall(call.conversationId);
		activeCall.set(null);
	}
</script>

{#if call && face && shown}
	<!-- A right-click has its buttons, and Open the chat as its name's click (#445). -->
	<ContextMenu above={10000}>
		{#snippet target(props)}
			<!-- Above every dialog's layer, so none covers a ringing call (CallCard.test.ts checks them all), and taking clicks
	     while a modal dialog turns them off on the body, as a toast does. Under the title bar, where the notices are.
	     It leaves as it came, up and away (#822), as it was when the call stopped ringing. -->
			<section
				{...props}
				out:fly|global={{ y: -20, duration: motionMs(180), easing: cubicIn }}
				aria-label={ringing ? t("call_incoming") : t("call_card_calling_label")}
				class="{FLOATING_CARD} text-duvet-ink animate-notice-in pointer-events-auto fixed inset-x-0 top-[62px] z-10000 mx-auto flex w-[min(420px,calc(100vw-32px))] items-center gap-3 rounded-[18px] py-[11px] pr-[11px] pl-[13px]"
				style={place}
				bind:offsetHeight={height}
			>
				<button
					type="button"
					title={t("call_card_open_chat")}
					class=" flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left"
					onclick={open}
				>
					<span class="relative shrink-0">
						<span
							class="motion-safe:animate-call-pulse absolute -inset-1 rounded-full border-2 {ringing
								? 'border-duvet-alive/50'
								: 'border-duvet-ink2/45'}"
						></span>
						{#if face.userId}
							<UserAvatar src={getAvatarURL(face.userId, face.avatar)} name={face.name} size={36} />
						{:else}
							<GroupMark size={36} />
						{/if}
					</span>
					<span class="flex min-w-0 flex-col gap-0.5">
						<span class="truncate text-[13.5px] leading-[1.25] font-semibold">{face.name}</span>
						{#if ringing}
							<span class="font-content flex min-w-0 items-center gap-1.5 text-[13.5px] leading-[1.35]">
								<PhoneIncoming class="text-duvet-alive-text shrink-0" size={13} />
								<span class="truncate"
									>{t(
										"call_incoming",
									)}{#if face.place}<!-- An expression keeps the space Svelte trims from a tag's start. --><span
											class="text-duvet-ink2">{` · ${face.place}`}</span
										>{/if}</span
								>
							</span>
						{:else}
							<span class="text-duvet-ink2 font-content flex items-center gap-1.5 text-[13.5px] leading-[1.35]">
								<PhoneOutgoing class="shrink-0" size={13} />
								<span>{t("call_calling")}</span>
							</span>
						{/if}
					</span>
				</button>
				<div class="flex shrink-0 items-center gap-2">
					{#if ringing}
						<button
							type="button"
							aria-label={t("call_decline_call")}
							title={t("call_decline")}
							class="bg-duvet-call-red text-fixed-white grid h-9 w-10 place-items-center rounded-xl transition-[filter] hover:brightness-[1.08] motion-reduce:transition-none"
							onclick={decline}
						>
							<PhoneOff size={16} />
						</button>
						<button
							type="button"
							aria-label={t("call_accept_call")}
							title={t("call_accept")}
							class="bg-duvet-alive text-duvet-on-alive animate-ring grid h-9 w-10 place-items-center rounded-xl transition-[filter] hover:brightness-[1.08] motion-reduce:transition-none"
							onclick={accept}
						>
							<Phone size={16} />
						</button>
					{:else}
						<button
							type="button"
							aria-label={t("call_cancel_call")}
							title={t("call_cancel")}
							class="bg-duvet-call-red text-fixed-white grid h-9 w-10 place-items-center rounded-xl transition-[filter] hover:brightness-[1.08] motion-reduce:transition-none"
							onclick={cancel}
						>
							<PhoneOff size={16} />
						</button>
					{/if}
				</div>
				{#if ringing}
					<span role="alert" class="sr-only">{t("call_incoming_from", { name: face.name })}</span>
				{/if}
			</section>
		{/snippet}
		{#if ringing}
			<MenuItem icon={Phone} onSelect={accept}>{t("call_accept_call")}</MenuItem>
			<MenuItem icon={PhoneOff} danger onSelect={decline}>{t("call_decline_call")}</MenuItem>
		{:else}
			<MenuItem icon={PhoneOff} danger onSelect={cancel}>{t("call_cancel_call")}</MenuItem>
		{/if}
		<MenuSeparator />
		<MenuItem icon={MessageCircle} onSelect={open}>{t("call_card_open_chat")}</MenuItem>
	</ContextMenu>
{/if}
