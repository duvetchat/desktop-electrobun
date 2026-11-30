// The main window, full screen for a stream that fills its page (the page's lib/stream-full-screen.ts), and back as it
// was once the stream no longer does. A window the user had already made full screen stays so afterwards.

/** What this needs of the window. */
export interface FullScreenWindow {
	isFullScreen(): boolean;
	setFullScreen(fullScreen: boolean): unknown;
}

export interface StreamFullScreen {
	/** Whether the window is full screen for a stream, and not by the user's own doing: not a state to open in again. */
	readonly ours: boolean;
	/** A stream fills the page (on), or no longer does. */
	set(on: boolean): void;
}

/**
 * Not on Windows, where Electrobun takes a window with no caption, as the main one is, for a full-screen one (index.ts's
 * mainWindowKeeper): the stream fills the window as it is there.
 */
export function streamFullScreen(win: FullScreenWindow, platform: string): StreamFullScreen {
	let ours = false;
	return {
		get ours() {
			return ours;
		},
		set(on) {
			if (platform === "win32") return;
			if (on) {
				if (ours || win.isFullScreen()) return;
				win.setFullScreen(true);
				ours = true;
			} else if (ours) {
				ours = false;
				// Left meanwhile by the system's own way out (the green button, a shortcut): nothing to give back.
				if (win.isFullScreen()) win.setFullScreen(false);
			}
		},
	};
}
