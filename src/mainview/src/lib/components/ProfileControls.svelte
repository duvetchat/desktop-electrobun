<script lang="ts">
	import { onMount, untrack } from "svelte";
	import { HeadphoneOff, Headphones, Mic, MicOff, Settings as GearSixIcon } from "@lucide/svelte";
	import ContextMenu from "$lib/components/ui/ContextMenu.svelte";
	import MenuItem from "$lib/components/ui/MenuItem.svelte";
	import Slider from "$lib/components/settings/Slider.svelte";
	import MediaButton from "$lib/components/MediaButton.svelte";
	import UserSettings from "$lib/components/UserSettings.svelte";
	import { isMicInUse, micName, type MicChoice } from "$lib/media-state";
	import { liveMedia, liveMediaActions } from "$lib/media-source";
	import { voiceOutputVolume } from "$lib/stores.svelte";
	import { OVERLINE } from "$lib/components/ui/recipes";
	import { SETTINGS_MENU_COMMAND } from "$lib/app-menu";
	import { getElectrobunRpc } from "$lib/electrobun-rpc";
	import { t } from "$lib/i18n";
	import { formatNumber } from "$lib/i18n/format";
	import { currentShell } from "$lib/platform";
	import { settingsRequest, type SettingsAsk } from "$lib/settings-sections";
	import { isSettingsShortcut } from "$lib/shell-layout";
	import { addWindowCommands, answerWindowCommand } from "$lib/window-commands";

	// The user's own controls, at the end of the profile row (#357, S-07): mute and deafen, each one press, and Settings.
	// What else they set is on a right-click of each (or the menu key): mute's has the microphone to use, deafen's how
	// loud the others play. They were one voice button with a panel (#746), a click more for every mute (#772).

	const media = $derived($liveMedia);
	const actions = liveMediaActions;

	let mics = $state<MicChoice[]>([]);
	// Before the list first loads, the picker says nothing rather than "No microphones found".
	let micsLoaded = $state(false);

	// Mute's menu opens for the microphones alone, so it asks for the microphone when they have no names yet, as the
	// media controls' does (MediaPanel.svelte).
	async function loadMics(open: boolean) {
		if (!open) return;
		mics = await actions.listMics();
		micsLoaded = true;
	}

	// Deafen's menu is the volume's bar alone, which takes the focus as the menu opens: a menu's Tab leaves it, so the
	// keyboard's menu key would otherwise open a bar no key reaches. The arrows then move it.
	let volume = $state<HTMLDivElement | null>(null);
	function focusVolume(event: Event) {
		event.preventDefault();
		volume?.querySelector("input")?.focus();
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
	const deafened = $derived(media.deafened || media.serverDeafened);
	const muted = $derived(media.muted || media.serverMuted);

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
	// Settings asked for at a section from elsewhere in the page, taken once as it comes: the status menu's Add account
	// opens My account with its form for another account (#809).
	let asked = $state<SettingsAsk | null>(null);
	$effect(() => {
		const ask = $settingsRequest;
		if (!ask) return;
		settingsRequest.set(null);
		untrack(() => {
			if (openSettings()) asked = ask;
		});
	});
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

<!-- The microphones to choose from, in mute's menu: the one in use has the check. -->
{#snippet micList()}
	<div class="text-duvet-ink2 px-2 pt-1 pb-1.5 text-[11.5px] leading-none font-semibold">{t("call_microphone")}</div>
	{#if mics.length === 0}
		{#if micsLoaded}
			<div class="text-duvet-ink2 px-2 py-1.5 text-[13px]">{t("call_no_microphones")}</div>
		{/if}
	{:else}
		{#each mics as mic, index (mic.id || index)}
			<MenuItem checked={isMicInUse(mic, media.micId)} onSelect={() => actions.selectMic(mic.id)}>
				{micName(mic, index)}
			</MenuItem>
		{/each}
	{/if}
{/snippet}

<svelte:window onkeydown={onKeydown} />

<div class="flex shrink-0 items-center gap-0.5">
	<!-- The microphone: a press mutes; a right-click, or the menu key, picks the device. -->
	<ContextMenu label={t("call_microphone")} onOpenChange={loadMics}>
		{#snippet target(props)}
			<MediaButton
				label={micLabel}
				tip={micTip}
				pressed={muted}
				pressedTone="danger"
				stateInName
				disabled={!media.canSpeak || media.serverMuted}
				triggerProps={props}
				tone="quiet"
				shape="square"
				class="rounded-tile! size-8!"
				onclick={actions.toggleMute}
			>
				{#if muted}<MicOff size={16} />{:else}<Mic size={16} />{/if}
			</MediaButton>
		{/snippet}
		{@render micList()}
	</ContextMenu>

	<!-- Deafen: a press silences everyone; a right-click, or the menu key, sets how loud they play. -->
	<ContextMenu label={t("shell_audio_output")} onOpenAutoFocus={focusVolume}>
		{#snippet target(props)}
			<MediaButton
				label={deafenLabel}
				pressed={deafened}
				pressedTone="danger"
				stateInName
				disabled={media.serverDeafened}
				triggerProps={props}
				tone="quiet"
				shape="square"
				class="rounded-tile! size-8!"
				onclick={actions.toggleDeafen}
			>
				{#if deafened}<HeadphoneOff size={16} />{:else}<Headphones size={16} />{/if}
			</MediaButton>
		{/snippet}
		<!-- How loud the others play: a bar over the voice and shared sound. -->
		<div class="flex flex-col gap-2 px-2 pt-1 pb-1.5" bind:this={volume}>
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
	</ContextMenu>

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

<UserSettings bind:open={showUserSettings} {asked} />
