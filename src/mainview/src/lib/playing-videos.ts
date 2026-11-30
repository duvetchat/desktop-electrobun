// Which of a view's videos show frames, by a key of the view's own (a voice view's tiles): until a tile's video has
// one to show, the tile draws a face or a loader over it.

/** What this needs of a <video>: its events. */
type VideoNode = Pick<EventTarget, "addEventListener" | "removeEventListener">;

/**
 * An action for a view's <video>s, given each one's key: `report` hears when a key starts and stops showing frames.
 * A key shows frames while any of its videos plays, so a video that goes takes nothing from another of the same key.
 */
export function playingVideos(report: (key: string, playing: boolean) => void) {
	const showing = new Map<string, Set<VideoNode>>();

	function set(key: string, node: VideoNode, on: boolean) {
		const nodes = showing.get(key) ?? new Set<VideoNode>();
		const was = nodes.size > 0;
		if (on) nodes.add(node);
		else nodes.delete(node);
		if (nodes.size > 0) showing.set(key, nodes);
		else showing.delete(key);
		if (was !== nodes.size > 0) report(key, nodes.size > 0);
	}

	return function track(node: VideoNode, key: string) {
		// Whether this video shows frames, whichever key it has now.
		let on = false;
		const mark = (value: boolean) => {
			on = value;
			set(key, node, value);
		};
		const onPlaying = () => mark(true);
		const onStalled = () => mark(false);
		node.addEventListener("playing", onPlaying);
		node.addEventListener("waiting", onStalled);
		node.addEventListener("emptied", onStalled);
		return {
			// A view keeps a <video> when what it shows changes (a voice view's stage, as another tile takes it): from
			// then on the video is the new key's, as far as it plays. Its own events say when the new stream does.
			update(next: string) {
				if (next === key) return;
				set(key, node, false);
				key = next;
				set(key, node, on);
			},
			destroy() {
				node.removeEventListener("playing", onPlaying);
				node.removeEventListener("waiting", onStalled);
				node.removeEventListener("emptied", onStalled);
				set(key, node, false);
			},
		};
	};
}
