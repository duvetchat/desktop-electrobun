// How much room a stream takes where its box is the app's to size, saved on this device: the floating stream window
// (StreamWindow.svelte), and a call's stage above its chat with a tile on it (VoiceChannelView.svelte). A voice room's
// view fills its pane, which the panes' own handles size.

export const STREAM_SIZES_KEY = "duvet.streams.v1";

/** The stream window's width, dragged by its corner; its height follows, 16 to 9. */
export const STREAM_WINDOW_MIN = 240;
export const STREAM_WINDOW_DEFAULT = 480;
export const STREAM_WINDOW_MAX = 1280;
/** How far from the app's edges the stream window at its widest keeps. */
const WINDOW_MARGIN = 16;

/** A call's stage's height with a tile on it, dragged by the call's bottom edge. */
export const CALL_STAGE_MIN = 200;
export const CALL_STAGE_MAX = 1600;

/** What the arrow keys move either by. */
export const SIZE_STEP = 16;

export type StreamSizes = {
	/** The stream window's width. */
	window: number;
	/** A call's stage's height, or null for the app's own: a share of the window's height (VoiceChannelView). */
	callStage: number | null;
};

export const defaultStreamSizes: StreamSizes = { window: STREAM_WINDOW_DEFAULT, callStage: null };

function clamp(value: number, min: number, max: number): number {
	return Math.round(Math.max(min, Math.min(max, value)));
}

export function clampStreamWindowWidth(width: number): number {
	if (!Number.isFinite(width)) return STREAM_WINDOW_DEFAULT;
	return clamp(width, STREAM_WINDOW_MIN, STREAM_WINDOW_MAX);
}

export function clampCallStageHeight(height: number): number {
	return clamp(height, CALL_STAGE_MIN, CALL_STAGE_MAX);
}

/**
 * The stream window's box for a width asked for, 16 to 9, inside an app window viewWidth by viewHeight: never wider or
 * taller than the app's window leaves room for, short of its narrowest. A view not measured yet (0) bounds nothing.
 */
export function streamWindowSize(
	width: number,
	viewWidth: number,
	viewHeight: number,
): { width: number; height: number } {
	const fitsAcross = viewWidth > 0 ? viewWidth - 2 * WINDOW_MARGIN : Infinity;
	const fitsDown = viewHeight > 0 ? ((viewHeight - 2 * WINDOW_MARGIN) * 16) / 9 : Infinity;
	const widest = Math.max(STREAM_WINDOW_MIN, Math.min(STREAM_WINDOW_MAX, fitsAcross, fitsDown));
	const fitted = Math.min(clampStreamWindowWidth(width), Math.floor(widest));
	return { width: fitted, height: Math.round((fitted * 9) / 16) };
}

/**
 * The stream window's width as its top left corner is dragged by (dx, dy) from where the press began: the corner
 * follows the pointer along whichever way it went farther, and the other side keeps 16 to 9.
 */
export function draggedWindowWidth(from: number, dx: number, dy: number): number {
	const across = -dx;
	const down = (-dy * 16) / 9;
	return clampStreamWindowWidth(from + (Math.abs(across) >= Math.abs(down) ? across : down));
}

/** The sizes a saved value holds, each one it lacks (or holds something else in) at its default. */
export function parseStreamSizes(raw: string | null): StreamSizes {
	const sizes = { ...defaultStreamSizes };
	if (!raw) return sizes;
	let saved: unknown;
	try {
		saved = JSON.parse(raw);
	} catch {
		return sizes;
	}
	if (!saved || typeof saved !== "object" || Array.isArray(saved)) return sizes;
	if ("window" in saved && typeof saved.window === "number") sizes.window = clampStreamWindowWidth(saved.window);
	if ("callStage" in saved && typeof saved.callStage === "number" && Number.isFinite(saved.callStage)) {
		sizes.callStage = clampCallStageHeight(saved.callStage);
	}
	return sizes;
}
