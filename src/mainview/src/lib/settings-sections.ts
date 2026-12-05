// Settings' sections (#357): the app's own, kept through the redesign, in their order. The Settings window's page ends
// when the window closes, so the section viewed last is saved for the next one to open on.
import { writable } from "svelte/store";

export const SETTINGS_SECTIONS = [
	"account",
	"attachments",
	"security",
	"audio",
	"voice-video",
	"appearance",
	"language",
	"activity",
	"buckets",
	"developer",
	"devices",
	// The notices of what the app ships (#628, components/Licenses.svelte).
	"licenses",
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

/** A section asked of Settings, each time it is: `at` tells one asking from the next. */
export interface SettingsAsk {
	section?: SettingsSection;
	/** My account's form for signing in to another account, shown (#809). */
	addAccount?: boolean;
	at: number;
}

/** Asks the user's own controls (ProfileControls.svelte), which hold Settings, to open them as the ask says: the status
 * menu's Add account asks for My account with its form for another account (#809). */
export const settingsRequest = writable<SettingsAsk | null>(null);

/** Where the section viewed last is kept, on this device. */
export const SETTINGS_SECTION_KEY = "duvet.settings.section.v1";

const isSection = (value: unknown): value is SettingsSection =>
	typeof value === "string" && (SETTINGS_SECTIONS as readonly string[]).includes(value);

/** The section a saved or a sent value names; My account for none, for anything else, and for Activity privacy
 * outside the desktop app, which alone has it. */
export function parseSettingsSection(raw: unknown, desktopApp: boolean): SettingsSection {
	if (!isSection(raw)) return "account";
	return raw === "activity" && !desktopApp ? "account" : raw;
}
