import { describe, expect, mock, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { render } from "svelte/server";
// oxlint-disable-next-line import/no-unassigned-import -- it has Bun load .svelte files compiled for the server
import "./server-render";
import type { CustomStatus } from "$lib/custom-status";

// UserAvatar draws with facehash-sv, whose package names its entry for the "svelte" condition alone, which Bun doesn't read.
const facehash = await import(join(import.meta.dir, "../../../node_modules/facehash-sv/dist/index.js"));
void mock.module("facehash-sv", () => facehash);
// The stores' .svelte.ts modules use runes, which only Svelte's compiler knows: the value itself, and no effects.
Object.assign(globalThis, {
	$state: <T>(value: T) => value,
	$effect: Object.assign(() => {}, { root: () => () => {} }),
});
const { currentUser } = await import("$lib/stores.svelte");
const { default: ProfileRow } = await import("./ProfileRow.svelte");

// The redesign (#357) split UserStatusBar into the profile row (the shell's), the user's own bar (the microphone,
// deafen and Settings) and the media controls (calls and media's), which grow into the call panel in voice. These keep
// each part where it went.
const source = (name: string) => readFileSync(join(import.meta.dir, `${name}.svelte`), "utf8");
const row = source("ProfileRow");
const bar = source("ProfileControls");
const controls = source("MediaControls");
const status = source("VoiceStatus");
const script = (component: string) => /<script lang="ts">([\s\S]*?)<\/script>/.exec(component)?.[1] ?? "";
const svelteFiles = (dir: string): string[] =>
	readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return svelteFiles(path);
		return entry.name.endsWith(".svelte") ? [path] : [];
	});

describe("the split of the user's panel", () => {
	// The redesigned sidebar (#357, S-07) stacks its bottom itself: the playback bar, the media controls with the voice
	// status, and the profile row with the user's own controls at its end. Hidden, the sidebar draws nothing, not even
	// an edge, so its row is the only one. The stand-alone rooms and chats columns that also mounted the row are gone.
	test("UserStatusBar is gone, and the sidebar mounts its parts, in order", () => {
		expect(existsSync(join(import.meta.dir, "UserStatusBar.svelte"))).toBe(false);
		const mounts = (name: string) => [...source(name).matchAll(/<ProfileRow\b[^>]*\/>/g)].map((m) => m[0]);
		expect(mounts("DMSidebar")).toEqual([]);
		expect(mounts("ChannelsSidebar")).toEqual([]);
		const src = join(import.meta.dir, "../..");
		const mounting = svelteFiles(src)
			.filter((file) => /<ProfileRow\b/.test(readFileSync(file, "utf8")))
			.map((file) => relative(src, file).split(sep).join("/"));
		expect(mounting).toEqual(["lib/components/SpaceNav.svelte"]);
		const nav = source("SpaceNav");
		expect(mounts("SpaceNav")).toEqual(["<ProfileRow />"]);
		// What plays, then the media controls (the call panel is theirs in voice, so no voice status is mounted beside
		// them), then the profile row with the user's controls inside it.
		const order = ["<VoiceNoteBar />", "<MediaControls />", "<ProfileRow />"].map((part) => nav.indexOf(part));
		expect(order.every((at) => at !== -1)).toBe(true);
		expect(order).toEqual([...order].sort((x, y) => x - y));
	});

	test("the profile row is who the user is, with the controls at its end", () => {
		for (const part of [
			"<StatusMenu",
			"<UserAvatar",
			"status={myStatus}",
			"myStatusLabel",
			"$speakingUsers.has(",
			"<ProfileControls />",
		])
			expect(row).toContain(part);
		// The media controls are the sidebar's to mount, as one block above the row (BRIEF.md "Media controls"). The
		// call panel is theirs in voice, so the row mounts no voice status.
		expect(row).not.toContain('aria-label={t("shell_settings")}');
		expect(row).not.toContain("<UserSettings");
		expect(row).not.toContain('aria-label="Settings"');
		expect(row).not.toContain("<MediaControls");
		expect(row).not.toContain("VoiceNoteBar");
		expect(row).not.toContain("<VoiceStatus");
	});

	// The macOS menu bar's Settings… (src/bun/app-menu.ts, #372): Bun sends it to the main window's page as a command,
	// which the user's bar answers while it's mounted (one is at a time), by the rule ⌘, follows: not over another dialog.
	test("the user's bar opens Settings for the menu bar's Settings… as for ⌘,", () => {
		const code = script(bar);
		expect(code).toMatch(
			/onMount\(\(\) => \{\s*const stop = addWindowCommands\(SETTINGS_MENU_COMMAND\.channel, \{ \[SETTINGS_MENU_COMMAND\.name\]: openSettings \}\);[\s\S]*?return stop;\s*\}\);/,
		);
		// The page answers the relay's commands from here too, whoever else wired it first.
		expect(code).toContain(".then((rpc) => rpc?.on.windowCommand(answerWindowCommand))");
		expect(code).toMatch(
			/function openSettings\(\): boolean \{\s*if \(!showUserSettings && document\.querySelector\('\[role="dialog"\], \[role="alertdialog"\]'\)\) return false;\s*showUserSettings = true;\s*return true;\s*\}/,
		);
		expect(code).toContain("if (!isSettingsShortcut(event, mac) || showUserSettings || !openSettings()) return;");
		expect(script(row)).not.toContain("openSettings");
	});

	// The voice's button and Settings at the profile row's end, on the same stores as the media controls above them.
	// The one button opens a panel with mute and deafen, the microphone's picker and the output volume: they were four
	// controls in the row, which left the user's name little room.
	test("has the voice's button, with mute and deafen in its panel, and Settings at the row's end", () => {
		const expanded = bar.slice(
			bar.indexOf('<div class="flex shrink-0 items-center gap-0.5">'),
			bar.indexOf("<UserSettings"),
		);
		expect(expanded).toContain('class="flex shrink-0 items-center gap-0.5"');
		expect(expanded).toContain("label={micLabel}");
		expect(expanded).toContain("onclick={actions.toggleMute}");
		expect(expanded).toContain("label={deafenLabel}");
		expect(script(bar)).toContain('media.deafened ? t("shell_undeafen") : t("shell_deafen")');
		expect(expanded).toContain("onclick={actions.toggleDeafen}");
		// A moderator's mute or deafen locks its button too (#672).
		expect(expanded).toContain("disabled={!media.canSpeak || media.serverMuted}");
		expect(expanded).toContain("disabled={media.serverDeafened}");
		expect(expanded).toContain("onclick={openSettings}");
		const mic = expanded.indexOf("actions.toggleMute");
		const deafen = expanded.indexOf("actions.toggleDeafen");
		const settings = expanded.indexOf("onclick={openSettings}");
		expect(mic).toBeGreaterThan(-1);
		expect(mic).toBeLessThan(deafen);
		expect(deafen).toBeLessThan(settings);
		// One button opens them all, red while the user is muted or deafened, its tooltip saying which.
		expect(expanded).toMatch(
			/<Popover\s+side="top"\s+align="end"\s+label=\{t\("call_voice_controls"\)\}\s+class="rounded-panel"\s+onOpenChange=\{\(open\) => loadMics\(open\)\}\s+onOpenAutoFocus=\{focusPanel\}\s*>/,
		);
		expect(expanded.match(/<Popover\b/g)).toHaveLength(1);
		expect(expanded).toContain("pressed={deafened || muted}");
		expect(expanded).toContain("label={voiceLabel}");
		expect(expanded).toContain("tip={voiceTip}");
		// Its name says how the user stands, as its icon is one; a moderator's hold is its tooltip.
		expect(script(bar)).toContain(
			'const voiceLabel = $derived(t("shell_voice_button", { state: deafened ? "deafened" : muted ? "muted" : "none" }));',
		);
		// Opening the panel only looks at the microphones: it asks for the microphone when one is picked by place.
		expect(script(bar)).toMatch(/async function loadMics\(open: boolean, ask = false\)/);
		expect(script(bar)).toMatch(
			/function pickMic\(mic: MicChoice\) \{\s*actions\.selectMic\(mic\.id\);\s*if \(!mic\.label\) void loadMics\(true, true\);\s*\}/,
		);
		// Its icon is its own: the microphone's and the headphones' are the panel's two buttons.
		expect(expanded).toMatch(/triggerProps=\{props\}[^]*?>\s*<Headset size=\{16\} \/>\s*<\/MediaButton>/);
		expect(expanded).toContain("triggerProps={props}");
		expect(expanded.indexOf("<Popover")).toBeLessThan(mic);
		expect(expanded.indexOf("</Popover>")).toBeGreaterThan(deafen);
		expect(expanded.indexOf("</Popover>")).toBeLessThan(settings);
		expect(expanded).toContain("{@render micList()}");
		// The panel has the output volume: a bar over the voice and shared sound.
		expect(expanded).toContain("<Slider");
		expect(expanded).toContain("voiceOutputVolume");
		const code = script(bar);
		expect(code).toContain("const media = $derived($liveMedia);");
		expect(code).toContain("const actions = liveMediaActions;");
		expect(expanded).toContain('aria-label={t("shell_audio_output")}');
		expect(expanded).toContain('{t("shell_output_volume")}');
		// A moderator's mute is the label's first word (#672).
		expect(code).toMatch(
			/const micLabel = \$derived\(\s*media\.serverMuted \? t\("call_server_muted"\) : media\.muted \? t\("shell_unmute"\) : t\("shell_mute"\),\s*\);/,
		);
	});

	test("the output volume the voice's panel sets reaches everyone's sound", () => {
		const voice = readFileSync(join(import.meta.dir, "VoiceChat.svelte"), "utf8");
		expect(voice).toContain("use:applyVolume={$voiceOutputVolume}");
		expect(voice).toMatch(/function applyVolume\(node: HTMLAudioElement, volume: number\)/);
	});

	test("the profile row has none of the microphone's picker, the voice's or the ping's logic", () => {
		for (const name of [
			"isMuted",
			"isDeafened",
			"noiseSuppression",
			"selectedMicId",
			"toggleDeafen",
			"toggleMic",
			"sendVoiceSync",
			"hasPermission",
			"enumerateDevices",
			"measurePing",
			"disconnectVoice",
			"voiceConnectionState",
			"activeCall",
		])
			expect(script(row), name).not.toContain(name);
	});

	// What the controls draw is MediaPanel.test.ts's, and what they do media-state.test.ts's and media-source.test.ts's.
	// These keep each part's work where the redesign put it.
	test("the media controls keep the Speak permission's rule", () => {
		// Losing Speak in a voice room mutes at once and tells the gateway; without it the mic's button does nothing.
		expect(controls).toMatch(
			/if \(!\$canSpeakInVoice && !get\(isMuted\)\) \{[\s\S]*?isMuted\.set\(true\);\s*sendVoiceSync\(\);/,
		);
		const live = readFileSync(join(import.meta.dir, "../media-source.ts"), "utf8");
		expect(live).toContain("hasPermission($room.space, $room.room, Permission.SpeakInVoice)");
		expect(live).toMatch(/toggleMute\(\) \{[\s\S]*?if \(get\(canSpeakInVoice\)\) toggleMute\(\);/);
	});

	test("the media controls have none of the profile's parts, and no settings gear", () => {
		for (const name of ["StatusMenu", "UserAvatar", "StatusDot", "UserSettings", "currentUser", "Settings"])
			expect(controls, name).not.toContain(name);
	});

	test("the voice status draws the state it is given, and reads no store", () => {
		expect(status).not.toContain("$lib/stores");
		expect(status).toContain("onclick={actions.disconnect}");
		expect(status).toContain("onclick={actions.openPlace}");
	});
});

// The profile row and the message box's field stand side by side across the sidebar's edge: both are 48 px, the row's
// avatar 36 px, the field one line of its text (16 px at 1.45) with 12.4 px over and under, and its 34 px buttons with 7.
test("the profile row is 48 px, as tall as the message box's field with one line", () => {
	expect(row).toMatch(/<StatusMenu\s+class="[^"]*\bh-12\b/);
	expect(row).toContain("<Avatar size={36}");
	const box = source("ChatInput");
	expect(box).toMatch(/class="bg-duvet-card pointer-events-auto flex min-h-12 /);
	expect(box).toMatch(/contenteditable="true"[^]*?\bpy-\[12\.4px\] text-\[16px\] leading-\[1\.45\]/);
	expect(box.match(/my-\[7px\] grid size-\[34px\]/g)).toHaveLength(8);
	expect(box).not.toContain("my-1 grid size-[34px]");
});

// #774: the row's line is the custom status the user set, in Do not disturb as when online, as the avatar's dot says
// which (ui/Avatar.svelte); without one, it's the status they chose. The status menu's button reads the row for a screen
// reader, with Do not disturb before the custom status, since the row shows it only by the dot.
describe("the profile row's status line", () => {
	const drawn = (chosen: 1 | 2, custom: CustomStatus = {}) => {
		currentUser.set({
			id: "me",
			username: "ana",
			alias: "Ana",
			avatar: null,
			banner: null,
			email_verified: true,
			bio: null,
			flags: 0,
			badges: 0,
			is_bot: false,
			created_at: "",
			updated_at: "",
			status: chosen,
			...custom,
		});
		try {
			const body = render(ProfileRow, { props: {} }).body;
			const line = /<span class="text-duvet-ink2 truncate text-\[12px\] leading-\[1\.3\]">([\s\S]*?)<\/span>/.exec(
				body,
			);
			return {
				// What the line says: its words, its emoji by its alternative text.
				line: (line?.[1] ?? "")
					.replace(/<!--[\s\S]*?-->/g, "")
					.replace(/<img\b[^>]*\balt="([^"]*)"[^>]*>/g, "$1 ")
					.trim(),
				label: /<button class="[^"]*" aria-label="([^"]*)"[^>]*\baria-haspopup="menu"/.exec(body)?.[1],
				// The avatar's dot in Do not disturb's colour, whatever else draws it (#773 gives it a ring of its own).
				dnd: /<span class="[^"]*\brounded-full\b[^"]*\bbg-duvet-danger\b/.test(body),
			};
		} finally {
			currentUser.set(null);
		}
	};

	test("shows the custom status in Do not disturb, as when online, the avatar's dot saying which", () => {
		const custom = { status_text: "Away", status_emoji: "🌴" };
		expect(drawn(1, custom)).toEqual({ line: "🌴 Away", label: "Ana, 🌴 Away", dnd: false });
		expect(drawn(2, custom)).toEqual({ line: "🌴 Away", label: "Ana, Do not disturb, 🌴 Away", dnd: true });
	});

	test("shows a custom status that is a text alone or an emoji alone in Do not disturb too", () => {
		expect(drawn(2, { status_text: "Away", status_emoji: null })).toEqual({
			line: "Away",
			label: "Ana, Do not disturb, Away",
			dnd: true,
		});
		expect(drawn(2, { status_text: null, status_emoji: "🌴" })).toEqual({
			line: "🌴",
			label: "Ana, Do not disturb, 🌴",
			dnd: true,
		});
	});

	test("without a custom status, says the status the user chose", () => {
		expect(drawn(1)).toEqual({ line: "Online", label: "Ana, Online", dnd: false });
		expect(drawn(2)).toEqual({ line: "Do not disturb", label: "Ana, Do not disturb", dnd: true });
		// A cleared one, as the API keeps it.
		expect(drawn(2, { status_text: null, status_emoji: null })).toEqual({
			line: "Do not disturb",
			label: "Ana, Do not disturb",
			dnd: true,
		});
	});
});
