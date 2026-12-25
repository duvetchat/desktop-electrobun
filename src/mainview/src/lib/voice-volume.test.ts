import { beforeEach, describe, expect, spyOn, test } from "bun:test";
import { get } from "svelte/store";
// oxlint-disable-next-line import/no-unassigned-import -- loaded before there is a window, whose address it would read
import "$lib/common/common";
import type { PersonSound } from "$lib/voice-volume";

const ANA = "01920000-0000-7000-8000-00000000a0a0";
const BEN = "01920000-0000-7000-8000-00000000be00";
const KEY = "duvet.voice.people.v1";

// What an earlier run of the app left, and a window that hears of other tabs' changes: the module reads both as it loads.
localStorage.setItem(KEY, JSON.stringify({ [ANA]: { volume: 150, muted: false } }));
const page = new EventTarget();
Object.assign(globalThis, { window: page });
const { parsePersonSounds, PERSON_SOUNDS_KEY, personSound, personSounds, setPersonMuted, setPersonVolume } =
	await import("$lib/voice-volume");
const kept = get(personSounds);

const saved = (): unknown => JSON.parse(localStorage.getItem(PERSON_SOUNDS_KEY) ?? "null");
const soundOf = (userId: string) => personSound(get(personSounds), userId);
/** Another tab's write: the browser changes the storage, then tells this one. */
function otherTab(value: Record<string, PersonSound> | null) {
	if (value) localStorage.setItem(PERSON_SOUNDS_KEY, JSON.stringify(value));
	else localStorage.clear();
	page.dispatchEvent(Object.assign(new Event("storage"), { key: value ? PERSON_SOUNDS_KEY : null }));
}

beforeEach(() => otherTab(null));

describe("a person's sound", () => {
	test("is the one kept on this device from before the app started", () => {
		expect(PERSON_SOUNDS_KEY).toBe(KEY);
		expect(kept).toEqual({ [ANA]: { volume: 150, muted: false } });
	});

	test("is as they send it until the user changes it", () => {
		expect(soundOf(ANA)).toEqual({ volume: 100, muted: false });
	});

	test("the user's changes stay, each person's apart, and in this device's storage", () => {
		setPersonVolume(ANA, 150);
		setPersonMuted(BEN, true);
		expect(soundOf(ANA)).toEqual({ volume: 150, muted: false });
		expect(soundOf(BEN)).toEqual({ volume: 100, muted: true });
		expect(saved()).toEqual({ [ANA]: { volume: 150, muted: false }, [BEN]: { volume: 100, muted: true } });
	});

	test("the volume goes from 0 to 200, in whole percents", () => {
		for (const [asked, set] of [
			[0, 0],
			[-20, 0],
			[72.6, 73],
			[200, 200],
			[350, 200],
		] as const) {
			setPersonVolume(ANA, asked);
			expect(soundOf(ANA).volume).toBe(set);
		}
	});

	test("the mute and the volume don't touch each other: the volume is there when the mute comes off", () => {
		setPersonVolume(ANA, 40);
		setPersonMuted(ANA, true);
		setPersonVolume(ANA, 60);
		expect(soundOf(ANA)).toEqual({ volume: 60, muted: true });
		setPersonMuted(ANA, false);
		expect(soundOf(ANA)).toEqual({ volume: 60, muted: false });
	});

	test("someone back at 100% and not muted leaves no entry", () => {
		setPersonVolume(ANA, 150);
		setPersonMuted(BEN, true);
		setPersonVolume(ANA, 100);
		expect(saved()).toEqual({ [BEN]: { volume: 100, muted: true } });
		setPersonMuted(BEN, false);
		expect(saved()).toEqual({});
		expect(get(personSounds)).toEqual({});
	});

	test("another tab's changes show here, and a change here keeps them", () => {
		otherTab({ [BEN]: { volume: 30, muted: false } });
		expect(soundOf(BEN).volume).toBe(30);
		setPersonVolume(ANA, 120);
		expect(saved()).toEqual({ [BEN]: { volume: 30, muted: false }, [ANA]: { volume: 120, muted: false } });
	});

	test("without storage a change lasts until the app closes", () => {
		const full = spyOn(localStorage, "setItem").mockImplementation(() => {
			throw new DOMException("full", "QuotaExceededError");
		});
		try {
			setPersonVolume(ANA, 20);
			setPersonMuted(BEN, true);
		} finally {
			full.mockRestore();
		}
		expect(soundOf(ANA).volume).toBe(20);
		expect(soundOf(BEN).muted).toBe(true);
	});
});

describe("what's read from the storage", () => {
	test("nothing from no value, broken JSON, or something else's", () => {
		for (const raw of [null, "", "{", "null", "7", '"x"', "[]", `[{"volume":10}]`]) {
			expect(parsePersonSounds(raw)).toEqual({});
		}
	});

	test("only user IDs, and only sounds", () => {
		const raw = `{"__proto__":{"volume":10},"toString":{"muted":true},"nobody":{"volume":10},"${ANA}":7,"${BEN}":null}`;
		expect(parsePersonSounds(raw)).toEqual({});
	});

	test("a field that's missing or wrong is the default, one out of range the nearest, and a default sound no entry", () => {
		const read = (value: unknown) => parsePersonSounds(JSON.stringify({ [ANA]: value }))[ANA];
		expect(read({ muted: true })).toEqual({ volume: 100, muted: true });
		expect(read({ volume: "50", muted: true })).toEqual({ volume: 100, muted: true });
		expect(read({ volume: 50, muted: "yes" })).toEqual({ volume: 50, muted: false });
		expect(read({ volume: 9000 })).toEqual({ volume: 200, muted: false });
		expect(read({ volume: -5 })).toEqual({ volume: 0, muted: false });
		expect(read({ volume: 100, muted: false })).toBeUndefined();
		expect(read({})).toBeUndefined();
		// 1e999 reads as Infinity.
		expect(parsePersonSounds(`{"${ANA}":{"volume":1e999}}`)).toEqual({});
	});
});
