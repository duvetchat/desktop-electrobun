import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { playingVideos } from "$lib/playing-videos";

/** A view's videos, as it hears of them: which keys show frames now. */
function view() {
	const playing: Record<string, boolean> = {};
	const track = playingVideos((key, value) => (playing[key] = value));
	return { playing, track };
}

// A <video> as far as this goes: what its events are heard on.
const video = () => new EventTarget();
const fire = (node: EventTarget, type: string) => node.dispatchEvent(new Event(type));

describe("which of a view's videos show frames", () => {
	test("a video shows frames once it plays, and none while it waits or is emptied", () => {
		const { playing, track } = view();
		const node = video();
		track(node, "ana:screen");
		expect(playing["ana:screen"]).toBeUndefined();
		fire(node, "playing");
		expect(playing["ana:screen"]).toBe(true);
		fire(node, "waiting");
		expect(playing["ana:screen"]).toBe(false);
		fire(node, "playing");
		fire(node, "emptied");
		expect(playing["ana:screen"]).toBe(false);
	});

	// The loader that stayed over a stream that played, with two of them open: the stage keeps its <video> when the
	// tile on it changes, and the video went on reporting as the tile it was made for.
	test("a video given to another tile reports as that tile from then on", () => {
		const { playing, track } = view();
		const stage = video();
		const strip = video();
		const staged = track(stage, "ana:screen");
		const inStrip = track(strip, "ben:screen");
		fire(stage, "playing");
		fire(strip, "playing");

		// Ben's screen takes the stage, in Ana's video, and its strip tile goes; Ana's gets a strip tile of its own.
		staged.update("ben:screen");
		inStrip.destroy();
		const anaInStrip = video();
		track(anaInStrip, "ana:screen");
		fire(stage, "emptied");
		expect(playing["ben:screen"]).toBe(false);
		fire(stage, "playing");
		fire(anaInStrip, "playing");

		expect(playing["ben:screen"]).toBe(true);
		expect(playing["ana:screen"]).toBe(true);
	});

	test("a video that goes takes nothing from the one that plays the same tile", () => {
		const { playing, track } = view();
		const old = video();
		const fresh = video();
		const gone = track(old, "ana:screen");
		fire(old, "playing");
		track(fresh, "ana:screen");
		fire(fresh, "playing");
		gone.destroy();
		expect(playing["ana:screen"]).toBe(true);
		fire(fresh, "waiting");
		expect(playing["ana:screen"]).toBe(false);
	});

	test("a video that goes is heard no more, and its tile shows no frames", () => {
		const { playing, track } = view();
		const node = video();
		const tracked = track(node, "ana");
		fire(node, "playing");
		tracked.destroy();
		expect(playing.ana).toBe(false);
		fire(node, "playing");
		expect(playing.ana).toBe(false);
	});

	test("the same tile again changes nothing", () => {
		const { playing, track } = view();
		const node = video();
		const tracked = track(node, "ana");
		fire(node, "playing");
		tracked.update("ana");
		expect(playing.ana).toBe(true);
	});
});

test("the voice view's tiles tell their videos by key, through the tile's own key", () => {
	const source = readFileSync(join(import.meta.dir, "components/VoiceChannelView.svelte"), "utf8");
	expect(source).toContain("const trackPlaying = playingVideos(");
	expect(source.match(/use:trackPlaying=\{tile\.key\}/g)).toHaveLength(2);
});
