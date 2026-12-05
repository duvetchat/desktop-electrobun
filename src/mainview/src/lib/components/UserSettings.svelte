<script lang="ts" module>
	import { lazy } from "$lib/lazy";

	// The screen is no part of the app's page: a page that can draw it loads it apart, once (lib/lazy.ts).
	const screen = lazy(() => import("$lib/components/settings/SettingsScreen.svelte").then((module) => module.default));
</script>

<script lang="ts">
	import { onMount } from "svelte";
	import { ownMobileOnly } from "$lib/api/ws/connection";
	import {
		accountDeleted,
		alsoRemoved,
		changeKeys,
		encryption,
		finishKeysWithout,
		leaveStatements,
		removeDevice,
		removeThisDevice,
	} from "$lib/e2e/engine.svelte";
	import { isElectrobunWindow } from "$lib/electrobun-rpc";
	import { t } from "$lib/i18n";
	import { whenIdle } from "$lib/lazy";
	import { currentShell } from "$lib/platform";
	import type { SettingsAsk } from "$lib/settings-sections";
	import { openAppWindow, startSettingsHost } from "$lib/stores/settings-host-link.svelte";
	import { toast } from "$lib/stores/toast.svelte";
	import { gatewaySpaces } from "$lib/stores.svelte";
	import ServerSettings from "$lib/components/ServerSettings.svelte";

	// Settings, as the app's page opens them (#357): the screen itself is settings/SettingsScreen.svelte. On the web it is
	// a sheet of this page, which stays mounted while closed, so it reopens on the section viewed last. In the desktop
	// app it is a window of its own (routes/settings): opening it here asks Bun for that window, and this page shares
	// with it what the screen shows, starting with what the gateway connection knows of the user. The main window never
	// draws the screen, so it never loads it; the web loads it once the page is idle, or at the first opening.
	let {
		open = $bindable(false),
		asked = null,
	}: {
		open?: boolean;
		/** A section asked of the screen, each time it is: the status menu's Add account asks for My account's form
		 * (#809). */
		asked?: SettingsAsk | null;
	} = $props();

	const inWindow = isElectrobunWindow() && currentShell().settingsInWindows;
	// The page's encryption engine, for Settings → Devices and deleting the account: a sheet of this page has it, a
	// window of its own doesn't.
	const e2e = {
		encryption,
		removeDevice,
		changeKeys,
		finishKeysWithout,
		alsoRemoved,
		removeThisDevice,
		leaveStatements,
		accountDeleted,
	};
	let Screen = $state.raw(screen.value);

	// A Space the account's deletion names (#379) opens its settings over these, to be handed on or deleted.
	let ownedSpaceId = $state<string | null>(null);
	let ownedSpaceOpen = $state(false);
	function openSpaceSettings(spaceId: string) {
		ownedSpaceId = spaceId;
		ownedSpaceOpen = true;
	}

	function show() {
		if (Screen) return;
		screen.load().then(
			(loaded) => (Screen = loaded),
			(err: unknown) => {
				console.error("[settings] The screen didn't load:", err);
				// Only someone who asked for it is told; the next opening tries again.
				if (!open) return;
				open = false;
				toast(t("settings_open_failed"), "error");
			},
		);
	}

	onMount(() => {
		if (inWindow) {
			startSettingsHost(ownMobileOnly);
			return;
		}
		return whenIdle(show);
	});

	$effect(() => {
		if (!open) return;
		if (inWindow) {
			open = false;
			void openAppWindow({ window: "settings" });
			return;
		}
		show();
	});
</script>

{#if !inWindow && Screen}
	<Screen bind:open mobileOnly={$ownMobileOnly} {e2e} {openSpaceSettings} {asked} />
{/if}
{#if ownedSpaceId}
	<ServerSettings
		bind:open={ownedSpaceOpen}
		space={$gatewaySpaces.find((space) => space.id === ownedSpaceId) ?? null}
		spaceId={ownedSpaceId}
	/>
{/if}
