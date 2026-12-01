<script lang="ts">
	import { onMount } from "svelte";
	import { Check, HeadphoneOff, Headphones, Headset, Mic, MicOff, Settings as GearSixIcon } from "@lucide/svelte";
	import Popover from "$lib/components/ui/Popover.svelte";
	import Slider from "$lib/components/settings/Slider.svelte";
	import MediaButton from "$lib/components/MediaButton.svelte";
	import UserSettings from "$lib/components/UserSettings.svelte";
	import { isMicInUse, micName, type MicChoice } from "$lib/media-state";
	import { liveMedia, liveMediaActions } from "$lib/media-source";
	import { voiceOutputVolume } from "$lib/stores.svelte";
	import { iconButtonClass, menuItemClass, OVERLINE } from "$lib/components/ui/recipes";
	import { SETTINGS_MENU_COMMAND } from "$lib/app-menu";
	import { getElectrobunRpc } from "$lib/electrobun-rpc";
	import { t } from "$lib/i18n";
	import { formatNumber } from "$lib/i18n/format";
	import { currentShell } from "$lib/platform";
	import { isSettingsShortcut } from "$lib/shell-layout";
	import { addWindowCommands, answerWindowCommand } from "$lib/window-commands";

	// The user's own controls, at the end of the profile row (#357, S-07): one button for the voice, and Settings. The
	// voice's button is red while the user is muted or deafened, its tooltip saying which, and opens a panel over the
	// row with mute and deafen, the microphone to use and how loud the others play. They were four controls in the row (mute and
	// deafen, each with a chevron), which left the user's own name little room. Folded (`collapsed`), the narrow edge
	// has room for Settings alone, its media controls (with the microphone) standing above it.
	let { collapsed = false }: { collapsed?: boolean } = $props();

	const media = $derived($liveMedia);
	const actions = liveMediaActions;

	let mics = $state<MicChoice[]>([]);
	// Before the list first loads, the picker says nothing rather than "No microphones found".
	let micsLoaded = $state(false);

	// The panel opens for mute, deafen or the volume as much as for the microphones, so opening it only looks at them:
	// it never asks for the microphone, which a person who came to deafen didn't mean to give. Before the microphone
	// was ever allowed they have no names, and are named by place; picking one then asks, and names them.
	async function loadMics(open: boolean, ask = false) {
		if (!open) return;
		mics = await actions.listMics(ask);
		micsLoaded = true;
	}

	function pickMic(mic: MicChoice) {
		actions.selectMic(mic.id);
		if (!mic.label) void loadMics(true, true);
	}

	// The panel takes the focus itself as it opens: on its first button, the button's tooltip would open over the
	// panel and repeat the words under it.
	let panel = $state<HTMLDivElement | null>(null);
	function focusPanel(event: Event) {
		event.preventDefault();
		panel?.focus();
	}

	// A moderator's mute or deafen is in the button's name, as the button shows it held and can't take it off.
	const micLabel = $derived(
		media.serverMuted ? t("call_server_muted") : media.muted ? t("shell_unmute") : t("shell_mute"),
	);
	const deafenLabel = $derived(
		media.serverDeafened ? t("call_server_deafened") : media.deafened ? t("shell_undeafen") : t("shell_deafen"),
	);
	const micTip = $derived(
		media.serverMuted ? t("call_server_muted") : media.canSpeak ? micLabel : t("shell_cant_speak"),
	);
	// How the user stands, on the voice's button: deafened hears no one and says nothing, so it comes first.
	const deafened = $derived(media.deafened || media.serverDeafened);
	const muted = $derived(media.muted || media.serverMuted);
	// Its name says it, as its icon is the same either way; its tooltip says a moderator's hold, which the user can't
	// take off, in place of it.
	const voiceLabel = $derived(t("shell_voice_button", { state: deafened ? "deafened" : muted ? "muted" : "none" }));
	const voiceTip = $derived(
		media.serverDeafened ? t("call_server_deafened") : media.serverMuted ? t("call_server_muted") : voiceLabel,
	);

	let showUserSettings = $state(false);

	// Settings' own shortcut: ⌘, on macOS, Ctrl , elsewhere. Not over another dialog.
	const mac = currentShell().os === "mac";
	/** Opens Settings, unless another dialog is up; whether they're open. */
	function openSettings(): boolean {
		if (!showUserSettings && document.querySelector('[role="dialog"], [role="alertdialog"]')) return false;
		showUserSettings = true;
		return true;
	}
	function onKeydown(event: KeyboardEvent) {
		if (!isSettingsShortcut(event, mac) || showUserSettings || !openSettings()) return;
		event.preventDefault();
	}
	// And the menu bar's Settings… on macOS (src/bun/app-menu.ts), whose ⌘, the page sees first: Bun sends it to the main
	// window's page as a command (lib/window-commands.ts), which this bar answers while it is mounted, as one is at a time.
	onMount(() => {
		const stop = addWindowCommands(SETTINGS_MENU_COMMAND.channel, { [SETTINGS_MENU_COMMAND.name]: openSettings });
		getElectrobunRpc()
			.then((rpc) => rpc?.on.windowCommand(answerWindowCommand))
			.catch((err: unknown) => console.error("[settings] The menu bar's Settings… won't reach this page:", err));
		return stop;
	});
</script>

<!-- The microphones to choose from, in the voice's panel: the one in use has the check. -->
{#snippet micList()}
	<div class="{OVERLINE} px-1.5">{t("call_microphone")}</div>
	{#if mics.length === 0}
		{#if micsLoaded}
			<div class="text-duvet-ink2 px-1.5 py-1 text-[13px]">{t("call_no_microphones")}</div>
		{/if}
	{:else}
		<div class="flex flex-col" role="group" aria-label={t("call_choose_microphone")}>
			{#each mics as mic, index (mic.id || index)}
				{@const inUse = isMicInUse(mic, media.micId)}
				<button
					type="button"
					class="{menuItemClass()} hover:bg-duvet-accent-tint focus-visible:bg-duvet-accent-tint"
					aria-pressed={inUse}
					onclick={() => pickMic(mic)}
				>
					<span class="text-duvet-accent-text grid w-[18px] shrink-0 place-items-center">
						{#if inUse}<Check size={15} />{/if}
					</span>
					<span class="min-w-0 flex-1 truncate">{micName(mic, index)}</span>
				</button>
			{/each}
		</div>
	{/if}
{/snippet}

<svelte:window onkeydown={onKeydown} />

{#if collapsed}
	<button class={iconButtonClass()} aria-label={t("shell_settings")} title={t("shell_settings")} onclick={openSettings}>
		<GearSixIcon class="size-4" />
	</button>
{:else}
	<div class="flex shrink-0 items-center gap-0.5">
		<!-- The voice: one button, red while the user is muted or deafened, whose panel has the rest. Its icon is its
		     own (a headset: what is heard and what is said), not the microphone's or the headphones', which are the
		     panel's two buttons. -->
		<Popover
			side="top"
			align="end"
			label={t("call_voice_controls")}
			class="rounded-panel"
			onOpenChange={(open) => loadMics(open)}
			onOpenAutoFocus={focusPanel}
		>
			{#snippet trigger(props)}
				<MediaButton
					label={voiceLabel}
					tip={voiceTip}
					pressed={deafened || muted}
					pressedTone="danger"
					stateInName
					triggerProps={props}
					tone="quiet"
					shape="square"
					class="rounded-tile! size-8!"
				>
					<Headset size={16} />
				</MediaButton>
			{/snippet}
			<div class="flex w-64 flex-col gap-3 p-2.5 outline-none" tabindex="-1" bind:this={panel}>
				<!-- Mute and deafen, each a press: its name says what the press does, on a line of its own, as a
				     language's words for it can be long ("Stummschaltung aufheben", "Muted by a moderator"). -->
				<div class="flex flex-col gap-1.5">
					<MediaButton
						label={micLabel}
						tip={micTip}
						pressed={muted}
						pressedTone="danger"
						stateInName
						disabled={!media.canSpeak || media.serverMuted}
						shape="panel"
						class="flex! h-9! items-center justify-center gap-1.5 px-2 text-[12.5px] font-medium"
						onclick={actions.toggleMute}
					>
						{#if muted}<MicOff size={15} class="shrink-0" />{:else}<Mic size={15} class="shrink-0" />{/if}
						<span class="min-w-0 truncate">{micLabel}</span>
					</MediaButton>
					<MediaButton
						label={deafenLabel}
						pressed={deafened}
						pressedTone="danger"
						stateInName
						disabled={media.serverDeafened}
						shape="panel"
						class="flex! h-9! items-center justify-center gap-1.5 px-2 text-[12.5px] font-medium"
						onclick={actions.toggleDeafen}
					>
						{#if deafened}<HeadphoneOff size={15} class="shrink-0" />{:else}<Headphones
								size={15}
								class="shrink-0"
							/>{/if}
						<span class="min-w-0 truncate">{deafenLabel}</span>
					</MediaButton>
				</div>
				<div class="flex flex-col gap-1">{@render micList()}</div>
				<!-- How loud the others play: a bar over the voice and shared sound. -->
				<div class="flex flex-col gap-2 px-1.5 pb-1" role="group" aria-label={t("shell_audio_output")}>
					<div class="flex items-center justify-between gap-2">
						<span class={OVERLINE}>{t("shell_output_volume")}</span>
						<span class="text-duvet-ink2 text-[11px] tabular-nums"
							>{formatNumber(Math.round($voiceOutputVolume * 100) / 100, { style: "percent" })}</span
						>
					</div>
					<Slider
						value={Math.round($voiceOutputVolume * 100)}
						label={t("shell_output_volume")}
						oninput={(v) => voiceOutputVolume.set(v / 100)}
						class="w-full!"
					/>
				</div>
			</div>
		</Popover>

		<MediaButton
			label={t("shell_settings")}
			tip={t("shell_settings")}
			tone="quiet"
			shape="square"
			class="rounded-tile! size-8!"
			onclick={openSettings}
		>
			<GearSixIcon size={16} />
		</MediaButton>
	</div>
{/if}

<UserSettings bind:open={showUserSettings} />
