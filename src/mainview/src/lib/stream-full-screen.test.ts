import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { get } from "svelte/store";
import { enterFullScreen, fullScreenStream, fullScreenToShow, leaveFullScreen } from "$lib/stream-full-screen";

const source = (file: string) => readFileSync(join(import.meta.dir, file), "utf8");

describe("the stream that fills the screen", () => {
	test("nothing until one is asked for", () => {
		expect(fullScreenToShow(null, "me", ["ana"], new Set(["ana"]))).toBeNull();
	});

	test("someone else's, while the user watches it and it's here", () => {
		expect(fullScreenToShow("ana", "me", ["ben", "ana"], new Set(["ana"]))).toBe("ana");
		// No longer watched: Stop on its tile, or its sharer away past the grace (lib/watching.ts).
		expect(fullScreenToShow("ana", "me", ["ben"], new Set(["ana"]))).toBeNull();
		// Watched, but not here: the sharer stopped or left, or incoming video is off.
		expect(fullScreenToShow("ana", "me", ["ana"], new Set(["ben"]))).toBeNull();
	});

	// Full screen, the app covers the screen it captures: the stream showed itself inside itself, each frame and the
	// pointer left over the last. Another session of the same user's shares under the same ID.
	test("never the user's own share", () => {
		expect(fullScreenToShow("me", "me", ["me"], new Set(["me"]))).toBeNull();
	});

	test("asked for, it's the one; another takes its place, and leaving asks for none", () => {
		enterFullScreen("ana");
		expect(get(fullScreenStream)).toBe("ana");
		enterFullScreen("ben");
		expect(get(fullScreenStream)).toBe("ben");
		leaveFullScreen();
		expect(get(fullScreenStream)).toBeNull();
		leaveFullScreen();
		expect(get(fullScreenStream)).toBeNull();
	});
});

describe("full screen in the app", () => {
	test("the app page mounts it once the app is up, as it does the stream window", () => {
		expect(source("../routes/app/+page.svelte")).toMatch(
			/\{#if \$currentUser && \$friendsReady\}\s*<StreamFullScreen \/>\s*\{\/if\}/,
		);
	});

	test("a watched screen's tile and the stream window each open it, for someone else's stream alone", () => {
		const tile = source("components/VoiceChannelView.svelte");
		expect(tile).toMatch(
			/\{#if screenStream && !isLocal\}\s*<button\s*type="button"\s*aria-label=\{t\("call_full_screen"\)\}/,
		);
		expect(tile.match(/enterFullScreen\(/g)).toHaveLength(1);
		expect(tile).toContain("enterFullScreen(user.id);");
		const floating = source("components/StreamWindow.svelte");
		expect(floating).toMatch(
			/\{#if !shown\.own\}\s*\{@const sharer = shown\.userId\}\s*<button\s*type="button"\s*aria-label=\{t\("call_full_screen"\)\}/,
		);
		expect(floating.match(/enterFullScreen\(/g)).toHaveLength(1);
		expect(floating).toContain("onclick={() => enterFullScreen(sharer)}");
	});

	test("the viewer shows what the user watches, never what they share", () => {
		const viewer = source("components/StreamFullScreen.svelte");
		expect(viewer).toContain(
			"fullScreenToShow($fullScreenStream, $currentUser?.id ?? null, $watchedStreams, available)",
		);
		expect(viewer).not.toContain("voiceLocalVideoStream");
	});

	test("the stream window goes while a stream fills the screen", () => {
		expect(source("components/StreamWindow.svelte")).toContain(
			"if (!place || $chatsOnScreen.has(place.id) || $fullScreenStream) return null;",
		);
	});

	const viewer = source("components/StreamFullScreen.svelte");

	test("a stream that went takes its full screen with it", () => {
		expect(viewer).toMatch(/if \(\$fullScreenStream && !shown\) leaveFullScreen\(\);/);
	});

	test("the window follows: full screen while a stream fills it, and back when the viewer goes too", () => {
		expect(viewer).toMatch(/if \(open === filled\) return;\s*filled = open;\s*void setStreamFullScreen\(open\);/);
		expect(viewer).toMatch(/onDestroy\(\(\) => \{\s*if \(filled\) void setStreamFullScreen\(false\);\s*\}\);/);
	});

	// By the event's currentTarget nothing took the focus: what the user typed over the stream went into the message box
	// of the chat behind it, and Enter sent it.
	test("it takes the focus as it opens, by its own panel: what's typed while it shows is its own", () => {
		expect(viewer).toContain("bind:ref={panel}");
		expect(viewer).toMatch(/onOpenAutoFocus=\{\(e\) => \{[^}]*e\.preventDefault\(\);\s*panel\?\.focus\(\);\s*\}\}/);
	});

	test("Esc, its button and a double click leave it", () => {
		expect(viewer).toMatch(/\(value\) => \{\s*if \(!value\) leaveFullScreen\(\);\s*\}/);
		expect(viewer).toContain("onclick={leaveFullScreen}");
		expect(viewer).toMatch(
			/ondblclick=\{\(e\) => \{\s*if \(!\(e\.target as Element\)\.closest\("button"\)\) leaveFullScreen\(\);/,
		);
	});

	test("the page asks Bun for the window, and goes full screen itself in a browser", () => {
		expect(source("window-controls.ts")).toMatch(
			/if \(rpc\) \{\s*rpc\.send\.streamFullScreen\(\{ on \}\);\s*return;\s*\}\s*if \(on === !!document\.fullscreenElement\) return;/,
		);
	});
});
