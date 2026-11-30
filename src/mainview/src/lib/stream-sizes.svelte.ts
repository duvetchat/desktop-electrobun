import { parseStreamSizes, STREAM_SIZES_KEY, type StreamSizes } from "$lib/stream-sizes";

function readSaved(): StreamSizes {
	if (typeof localStorage === "undefined") return parseStreamSizes(null);
	try {
		return parseStreamSizes(localStorage.getItem(STREAM_SIZES_KEY));
	} catch {
		return parseStreamSizes(null);
	}
}

/** The streams' sizes: the stream window and a call's stage read them, and change them as they're dragged. Every change
 * is saved at once. */
export const streamSizes: StreamSizes = $state(readSaved());

$effect.root(() => {
	$effect(() => {
		const value = JSON.stringify({ window: streamSizes.window, callStage: streamSizes.callStage });
		try {
			localStorage.setItem(STREAM_SIZES_KEY, value);
		} catch {
			// no storage (private mode, or a full quota): the sizes last until the app closes
		}
	});
});
