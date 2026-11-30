import { get, writable } from "svelte/store";

// A stream that fills the app's window (StreamFullScreen.svelte), and the display with it where the app makes its
// window full screen (lib/window-controls.ts's setStreamFullScreen): one the user watches, in the voice room or call
// they're in. Never their own share: full screen, the app would cover the very screen it captures, and the stream
// would show itself inside itself, over and over, every frame and the pointer left on top of the last.

/** The sharer whose stream the user asked to see full screen (their user ID), or null. */
export const fullScreenStream = writable<string | null>(null);

/** Shows someone's stream full screen, in place of the one that was. */
export function enterFullScreen(sharerId: string): void {
	fullScreenStream.set(sharerId);
}

/** Leaves full screen, back to where the stream showed. */
export function leaveFullScreen(): void {
	if (get(fullScreenStream)) fullScreenStream.set(null);
}

/**
 * The sharer asked for, as long as their stream is there to fill the screen: while the user watches it and it's here.
 * One that's gone (stopped, no longer watched, the voice left) shows nothing, and neither does the user's own.
 */
export function fullScreenToShow(
	asked: string | null,
	meId: string | null,
	watched: readonly string[],
	available: ReadonlySet<string>,
): string | null {
	if (!asked || asked === meId) return null;
	return watched.includes(asked) && available.has(asked) ? asked : null;
}
