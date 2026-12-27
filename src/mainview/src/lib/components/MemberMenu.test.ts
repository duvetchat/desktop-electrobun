import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const menu = readFileSync(join(import.meta.dir, "MemberMenu.svelte"), "utf8");

// #696: whom it's offered on is memberMenuItems' call (lib/member-menu.test.ts), and what it keeps lib/voice-volume.ts's.
test("someone in the user's voice, a room's or a call's, has their volume and Mute for me, which leave the menu open", () => {
	expect(menu).toContain("inMyVoice: !!$currentVoicePlace?.states.some((state) => state.user_id === person.id),");
	const sound = /\{#if items\.sound\}([\s\S]*?)\n\{\/if\}/.exec(menu)?.[1] ?? "";
	expect(sound).toMatch(
		/<MenuSlider\s+label=\{t\("people_menu_volume"\)\}\s+value=\{sound\.volume\}\s+max=\{PERSON_VOLUME_MAX\}\s+step=\{PERSON_VOLUME_STEP\}\s+onChange=\{\(volume\) => setPersonVolume\(person\.id, volume\)\}\s+\/>/,
	);
	expect(sound).toMatch(
		/checked=\{sound\.muted\}\s+closeOnSelect=\{false\}\s+onSelect=\{\(\) => setPersonMuted\(person\.id, !sound\.muted\)\}/,
	);
});
