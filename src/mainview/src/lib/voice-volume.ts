import { get, writable, type Readable } from "svelte/store";
import { isUuid } from "$lib/common/common";

// How loud each person plays for the user in voice (#696): a volume and a mute of the user's own, kept on this device by
// the person's user ID, across calls and voice rooms. Nobody else hears of either: nothing goes to the gateway.
// VoiceChat plays each person by theirs (lib/audio/person-audio.ts), and their menu changes them (MemberMenu).

export const PERSON_SOUNDS_KEY = "duvet.voice.people.v1";

/** How loud a person plays, in percent: as they send it, and at most twice that. */
export const PERSON_VOLUME_DEFAULT = 100;
export const PERSON_VOLUME_MAX = 200;
/** What the slider moves by, so 100% is easy to come back to. */
export const PERSON_VOLUME_STEP = 5;

export interface PersonSound {
	/** In percent, on top of the output volume. */
	readonly volume: number;
	/** Muted for the user alone, whatever the volume, which stays for when the mute comes off. */
	readonly muted: boolean;
}

const DEFAULT_SOUND: PersonSound = { volume: PERSON_VOLUME_DEFAULT, muted: false };

function clampVolume(volume: number): number {
	return Math.round(Math.max(0, Math.min(PERSON_VOLUME_MAX, volume)));
}

const isDefault = (sound: PersonSound) => sound.volume === PERSON_VOLUME_DEFAULT && !sound.muted;

/** The people a saved value holds, by user ID: nothing from one that isn't what this module writes, and nobody whose
 * sound there is the default. */
export function parsePersonSounds(raw: string | null): Record<string, PersonSound> {
	const sounds: Record<string, PersonSound> = {};
	if (!raw) return sounds;
	let saved: unknown;
	try {
		saved = JSON.parse(raw);
	} catch {
		return sounds;
	}
	if (!saved || typeof saved !== "object" || Array.isArray(saved)) return sounds;
	for (const [userId, value] of Object.entries(saved) as [string, unknown][]) {
		if (!isUuid(userId) || !value || typeof value !== "object") continue;
		const sound = {
			volume:
				"volume" in value && typeof value.volume === "number" && Number.isFinite(value.volume)
					? clampVolume(value.volume)
					: PERSON_VOLUME_DEFAULT,
			muted: "muted" in value && value.muted === true,
		};
		if (!isDefault(sound)) sounds[userId] = sound;
	}
	return sounds;
}

function readSaved(): Record<string, PersonSound> {
	if (typeof localStorage === "undefined") return {};
	try {
		return parsePersonSounds(localStorage.getItem(PERSON_SOUNDS_KEY));
	} catch {
		return {};
	}
}

const sounds = writable(readSaved());

/** Everyone whose sound the user changed, by user ID; personSound reads anyone's. */
export const personSounds: Readable<Record<string, PersonSound>> = sounds;

// Another tab's changes: voice can move to this one, which would play the old ones, and save them over the new.
if (typeof window !== "undefined") {
	window.addEventListener("storage", (event) => {
		// A null key is the whole storage cleared.
		if (event.key === PERSON_SOUNDS_KEY || event.key === null) sounds.set(readSaved());
	});
}

/** How loud a person plays: what the user chose, or as they send it. */
export function personSound(chosen: Record<string, PersonSound>, userId: string): PersonSound {
	return chosen[userId] ?? DEFAULT_SOUND;
}

function change(userId: string, by: Partial<PersonSound>) {
	const { [userId]: before = DEFAULT_SOUND, ...others } = get(sounds);
	const sound = { ...before, ...by };
	// Someone back at 100% and not muted leaves no entry.
	const next = isDefault(sound) ? others : { ...others, [userId]: sound };
	sounds.set(next);
	try {
		localStorage.setItem(PERSON_SOUNDS_KEY, JSON.stringify(next));
	} catch {
		// no storage (private mode, or a full quota): the change lasts until the app closes
	}
}

/** Sets how loud a person plays for the user, in percent. */
export function setPersonVolume(userId: string, volume: number) {
	change(userId, { volume: clampVolume(volume) });
}

/** Mutes a person for the user alone, or takes that mute off. */
export function setPersonMuted(userId: string, muted: boolean) {
	change(userId, { muted });
}
