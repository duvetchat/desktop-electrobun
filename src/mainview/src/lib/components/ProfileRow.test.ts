import { describe, expect, mock, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { render } from "svelte/server";
import { drawnBorder, drawnWidth, tags } from "./server-render";
import type { CustomStatus } from "$lib/custom-status";
import { statusDotClass } from "$lib/status";
import { menuItemClass } from "./ui/recipes";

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
const { default: StatusDot } = await import("./StatusDot.svelte");

// Ana, signed in, in the status she chose, with a custom status if she set one.
const signIn = (chosen: 1 | 2, custom: CustomStatus = {}) =>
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

	// Mute, deafen and Settings at the profile row's end, on the same stores as the media controls above them. Each is
	// one press (#772): the one voice button with a panel (#746) cost every mute a click more. What the panel also had is
	// on each button's right-click, or the menu key: the microphones on mute's, the output volume on deafen's.
	test("has mute and deafen as buttons of their own, each with its menu, and Settings at the row's end", () => {
		const expanded = bar.slice(
			bar.indexOf('<div class="flex shrink-0 items-center gap-0.5">'),
			bar.indexOf("<UserSettings"),
		);
		expect(expanded).toContain('class="flex shrink-0 items-center gap-0.5"');
		expect(expanded).toContain("label={micLabel}");
		expect(expanded).toContain("tip={micTip}");
		expect(expanded).toContain("onclick={actions.toggleMute}");
		expect(expanded).toContain("label={deafenLabel}");
		expect(script(bar)).toContain('media.deafened ? t("shell_undeafen") : t("shell_deafen")');
		expect(expanded).toContain("onclick={actions.toggleDeafen}");
		// Red while held, their names saying so.
		expect(expanded).toContain("pressed={muted}");
		expect(expanded).toContain("pressed={deafened}");
		expect(expanded.match(/\bstateInName\b/g)).toHaveLength(2);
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
		// No panel any more, nor its button.
		expect(bar).not.toContain("<Popover");
		expect(bar).not.toContain("Headset");
		expect(bar).not.toContain("shell_voice_button");
		// Two right-click menus, each on its own button: the microphones around mute, the volume around deafen.
		expect(expanded.match(/<ContextMenu\b/g)).toHaveLength(2);
		expect(expanded.match(/triggerProps=\{props\}/g)).toHaveLength(2);
		const micMenu = expanded.indexOf('<ContextMenu label={t("call_microphone")} onOpenChange={loadMics}>');
		const volumeMenu = expanded.indexOf('<ContextMenu label={t("shell_audio_output")} onOpenAutoFocus={focusVolume}>');
		const closes = [...expanded.matchAll(/<\/ContextMenu>/g)].map((m) => m.index);
		expect(micMenu).toBeGreaterThan(-1);
		expect(micMenu).toBeLessThan(mic);
		expect(closes[0]).toBeGreaterThan(expanded.indexOf("{@render micList()}"));
		expect(expanded.indexOf("{@render micList()}")).toBeGreaterThan(mic);
		expect(closes[0]).toBeLessThan(volumeMenu);
		expect(volumeMenu).toBeLessThan(deafen);
		expect(closes[1]).toBeGreaterThan(expanded.indexOf("<Slider"));
		expect(closes[1]).toBeLessThan(settings);
		const code = script(bar);
		// Mute's menu lists the microphones as it opens, asking for the microphone while they have no names; a pick sets it.
		expect(code).toMatch(
			/async function loadMics\(open: boolean\) \{\s*if \(!open\) return;\s*mics = await actions\.listMics\(\);/,
		);
		expect(bar).toContain(
			"<MenuItem checked={isMicInUse(mic, media.micId)} onSelect={() => actions.selectMic(mic.id)}>",
		);
		// Deafen's menu is the volume's bar, which takes the focus as it opens, so the menu key's menu has the arrows.
		expect(expanded).toContain("<Slider");
		expect(expanded).toContain("voiceOutputVolume");
		expect(expanded).toContain('{t("shell_output_volume")}');
		expect(code).toMatch(
			/function focusVolume\(event: Event\) \{\s*event\.preventDefault\(\);\s*volume\?\.querySelector\("input"\)\?\.focus\(\);\s*\}/,
		);
		expect(expanded).toContain("bind:this={volume}");
		const menu = readFileSync(join(import.meta.dir, "ui/ContextMenu.svelte"), "utf8");
		expect(menu).toMatch(/<ContextMenu\.Content[^>]*\{onOpenAutoFocus\}/);
		expect(code).toContain("const media = $derived($liveMedia);");
		expect(code).toContain("const actions = liveMediaActions;");
		// A moderator's mute is the label's first word (#672).
		expect(code).toMatch(
			/const micLabel = \$derived\(\s*media\.serverMuted \? t\("call_server_muted"\) : media\.muted \? t\("shell_unmute"\) : t\("shell_mute"\),\s*\);/,
		);
	});

	test("the output volume deafen's menu sets reaches everyone's sound", () => {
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
	// 48 px, flush with the bar since #803: no border to pull it back by, as there was since #800.
	const field = /<!-- The field\.[\s\S]*?-->\s*<div\s+class="([^"]*)"/.exec(box)?.[1]?.split(/\s+/) ?? [];
	expect(field).toContain("min-h-12");
	expect(box).toMatch(/contenteditable="true"[^]*?\bpy-\[12\.4px\] text-\[16px\] leading-\[1\.45\]/);
	expect(box.match(/my-\[7px\] grid size-\[34px\]/g)).toHaveLength(8);
	expect(box).not.toContain("my-1 grid size-[34px]");
});

// #774: the row's line is the custom status the user set, in Do not disturb as when online, as the avatar's dot says
// which (ui/Avatar.svelte); without one, it's the status they chose. Its emoji follows the name (#845), so the line keeps
// its words, and a status that is an emoji alone leaves the line to the status they chose. The status menu's button reads the row for a screen
// reader, with Do not disturb before the custom status, since the row shows it only by the dot.
describe("the profile row's status line", () => {
	const drawn = (chosen: 1 | 2, custom: CustomStatus = {}) => {
		signIn(chosen, custom);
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
				// The custom status's emoji after the name (#845), with its title: the whole status.
				emoji: (() => {
					const after = body.slice(body.indexOf(">Ana</span>"));
					const img = /<img\b[^>]*\balt="([^"]*)"[^>]*\btitle="([^"]*)"[^>]*\bclass="[^"]*size-\[1em\]/.exec(after);
					return img ? `${img[1]} (${img[2]})` : null;
				})(),
				// The avatar's dot in Do not disturb's colour, whatever else draws it (#773 gives it a ring of its own).
				dnd: /<span class="[^"]*\brounded-full\b[^"]*\bbg-duvet-danger\b/.test(body),
			};
		} finally {
			currentUser.set(null);
		}
	};

	test("shows the custom status in Do not disturb, as when online, the avatar's dot saying which", () => {
		const custom = { status_text: "Away", status_emoji: "🌴" };
		expect(drawn(1, custom)).toEqual({ line: "Away", label: "Ana, 🌴 Away", dnd: false, emoji: "🌴 (🌴 Away)" });
		expect(drawn(2, custom)).toEqual({
			line: "Away",
			label: "Ana, Do not disturb, 🌴 Away",
			dnd: true,
			emoji: "🌴 (🌴 Away)",
		});
	});

	test("shows a custom status that is a text alone or an emoji alone in Do not disturb too", () => {
		expect(drawn(2, { status_text: "Away", status_emoji: null })).toEqual({
			line: "Away",
			label: "Ana, Do not disturb, Away",
			dnd: true,
			emoji: null,
		});
		expect(drawn(2, { status_text: null, status_emoji: "🌴" })).toEqual({
			line: "Do not disturb",
			label: "Ana, Do not disturb, 🌴",
			dnd: true,
			emoji: "🌴 (🌴)",
		});
	});

	test("without a custom status, says the status the user chose", () => {
		expect(drawn(1)).toEqual({ line: "Online", label: "Ana, Online", dnd: false, emoji: null });
		expect(drawn(2)).toEqual({ line: "Do not disturb", label: "Ana, Do not disturb", dnd: true, emoji: null });
		// A cleared one, as the API keeps it.
		expect(drawn(2, { status_text: null, status_emoji: null })).toEqual({
			line: "Do not disturb",
			label: "Ana, Do not disturb",
			dnd: true,
			emoji: null,
		});
	});
});

// #773: the profile row's dot is 16 px across with its 2 px ring, 12 of them colour. The status menu's have no ring and
// are 14 px, the members list's dot's width, each centred on its status's name and the line under it: the menu's item
// centres what it holds in its height, and the dot's column centres the dot.
describe("the profile row's dot and the status menu's", () => {
	test("the profile row's is 16 px across, ringed 2 px, online and in do not disturb", async () => {
		for (const [chosen, shown] of [
			[1, "online"],
			[2, "dnd"],
		] as const) {
			signIn(chosen);
			try {
				const dots = (await tags(ProfileRow, {})).filter((tag) =>
					(tag.attributes.class ?? "").split(/\s+/).includes(statusDotClass(shown)),
				);
				expect(dots).toHaveLength(1);
				expect([drawnWidth(dots[0]), drawnBorder(dots[0]), dots[0]?.attributes.style]).toEqual([16, 2, undefined]);
			} finally {
				currentUser.set(null);
			}
		}
	});

	test("the status menu's are 14 px, with no ring, centred on each status's two lines", async () => {
		const menu = source("StatusMenu");
		expect(menu).toMatch(
			/\{#snippet statusLine\([^}]*\}\s*<span class="grid w-\[18px\] shrink-0 place-items-center">\s*<StatusDot status=\{userStatusToString\(choice\.status\)\} alone="menu" class="text-duvet-pop-ring" \/>/,
		);
		// Both of its menus, the button's and the right-click's, draw each status's line in a menu item.
		const items = menu.match(
			/class="\{menuItemClass\(\)\}[^"]*"[^<]*?>\s*(?:\{#snippet children\(\{ checked \}\)\}\s*)?\{@render statusLine\(/g,
		);
		expect(items).toHaveLength(2);
		expect(menuItemClass().split(/\s+/)).toEqual(expect.arrayContaining(["flex", "items-center"]));
		const [dot] = await tags(StatusDot, { status: "online", alone: "menu", class: "text-duvet-pop-ring" });
		expect([drawnWidth(dot), drawnBorder(dot), dot?.attributes.style]).toEqual([14, NaN, undefined]);
	});
});
