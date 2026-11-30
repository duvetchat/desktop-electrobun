import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	CALL_STAGE_MAX,
	CALL_STAGE_MIN,
	clampCallStageHeight,
	defaultStreamSizes,
	draggedWindowWidth,
	parseStreamSizes,
	STREAM_SIZES_KEY,
	STREAM_WINDOW_DEFAULT,
	STREAM_WINDOW_MAX,
	STREAM_WINDOW_MIN,
	streamWindowSize,
} from "$lib/stream-sizes";

const source = (file: string) => readFileSync(join(import.meta.dir, file), "utf8");

describe("the stream window's size", () => {
	test("16 to 9, at the width asked for", () => {
		expect(streamWindowSize(480, 1280, 800)).toEqual({ width: 480, height: 270 });
		expect(streamWindowSize(320, 1280, 800)).toEqual({ width: 320, height: 180 });
	});

	test("starts larger than it used to be (320 by 180)", () => {
		expect(STREAM_WINDOW_DEFAULT).toBeGreaterThan(320);
		expect(defaultStreamSizes.window).toBe(STREAM_WINDOW_DEFAULT);
	});

	test("between its narrowest and its widest", () => {
		expect(streamWindowSize(10, 1920, 1200).width).toBe(STREAM_WINDOW_MIN);
		expect(streamWindowSize(5000, 4000, 3000).width).toBe(STREAM_WINDOW_MAX);
		expect(streamWindowSize(Number.NaN, 1920, 1200).width).toBe(STREAM_WINDOW_DEFAULT);
	});

	test("never more than the app's window has room for, across or down", () => {
		// 16 px kept on each side.
		expect(streamWindowSize(1000, 800, 2000).width).toBe(768);
		// (500 - 32) tall leaves 832 across at 16 to 9.
		expect(streamWindowSize(1000, 2000, 500)).toEqual({ width: 832, height: 468 });
	});

	test("an app window too small for its narrowest still gets the narrowest", () => {
		expect(streamWindowSize(480, 200, 150).width).toBe(STREAM_WINDOW_MIN);
	});

	test("a view not measured yet bounds nothing", () => {
		expect(streamWindowSize(480, 0, 0)).toEqual({ width: 480, height: 270 });
	});
});

describe("the stream window's corner, dragged", () => {
	test("up and left makes it wider, down and right narrower", () => {
		expect(draggedWindowWidth(480, -100, 0)).toBe(580);
		expect(draggedWindowWidth(480, 100, 0)).toBe(380);
	});

	test("the corner follows the pointer the way it went farther, keeping 16 to 9", () => {
		// 90 px up is 160 px of width.
		expect(draggedWindowWidth(480, 0, -90)).toBe(640);
		expect(draggedWindowWidth(480, -40, -90)).toBe(640);
		expect(draggedWindowWidth(480, -200, -90)).toBe(680);
	});

	test("within its narrowest and its widest", () => {
		expect(draggedWindowWidth(480, 2000, 2000)).toBe(STREAM_WINDOW_MIN);
		expect(draggedWindowWidth(480, -5000, 0)).toBe(STREAM_WINDOW_MAX);
	});
});

describe("a call's stage's height", () => {
	test("within its shortest and its tallest, in whole pixels", () => {
		expect(clampCallStageHeight(10)).toBe(CALL_STAGE_MIN);
		expect(clampCallStageHeight(99999)).toBe(CALL_STAGE_MAX);
		expect(clampCallStageHeight(420.6)).toBe(421);
	});

	test("the app's own until the user drags it", () => expect(defaultStreamSizes.callStage).toBeNull());
});

describe("the sizes a saved value holds", () => {
	test("nothing saved, or something unreadable, is the defaults", () => {
		expect(parseStreamSizes(null)).toEqual(defaultStreamSizes);
		expect(parseStreamSizes("{")).toEqual(defaultStreamSizes);
		expect(parseStreamSizes("[1, 2]")).toEqual(defaultStreamSizes);
		expect(parseStreamSizes('"480"')).toEqual(defaultStreamSizes);
	});

	test("each size it holds, within its bounds", () => {
		expect(parseStreamSizes('{"window": 640, "callStage": 500}')).toEqual({ window: 640, callStage: 500 });
		expect(parseStreamSizes('{"window": 99999, "callStage": 5}')).toEqual({
			window: STREAM_WINDOW_MAX,
			callStage: CALL_STAGE_MIN,
		});
	});

	test("one it lacks, or holds something else in, at its default", () => {
		expect(parseStreamSizes('{"window": "wide"}')).toEqual(defaultStreamSizes);
		expect(parseStreamSizes('{"callStage": null, "window": 300}')).toEqual({ window: 300, callStage: null });
	});

	test("the parse doesn't hand out the defaults themselves", () => {
		parseStreamSizes(null).window = 999;
		expect(defaultStreamSizes.window).toBe(STREAM_WINDOW_DEFAULT);
	});
});

// The sizes' store is a .svelte.ts module, whose runes only Svelte's compiler knows: its source is read here.
describe("the sizes, kept", () => {
	const store = source("stream-sizes.svelte.ts");

	test("read from this device as the app starts, and saved at every change", () => {
		expect(store).toContain("parseStreamSizes(localStorage.getItem(STREAM_SIZES_KEY))");
		expect(store).toMatch(
			/const value = JSON\.stringify\(\{ window: streamSizes\.window, callStage: streamSizes\.callStage \}\);\s*try \{\s*localStorage\.setItem\(STREAM_SIZES_KEY, value\);/,
		);
		expect(STREAM_SIZES_KEY).toBe("duvet.streams.v1");
	});

	test("the stream window is as wide as they say, and saves the width its corner was dragged to", () => {
		const view = source("components/StreamWindow.svelte");
		expect(view).toContain("streamWindowSize(dragWidth ?? streamSizes.window, viewWidth, viewHeight)");
		expect(view).toContain("if (dragWidth !== null) streamSizes.window = size.width;");
		expect(view).toContain("width: {size.width}px; height: {size.height}px;");
		// The corner and the call card's place follow the size it has.
		expect(view).toContain("{ right, bottom, width: size.width, height: size.height }");
	});

	test("a call's stage is as tall as they say, by the call's bottom edge; a double click gives the app's own back", () => {
		const view = source("components/VoiceChannelView.svelte");
		expect(view).toContain("const stageHeight = $derived(dragHeight ?? streamSizes.callStage);");
		expect(view).toMatch(/style=\{stagedTile && stageHeight !== null \? `height: \$\{stageHeight\}px` : undefined\}/);
		expect(view).toContain("streamSizes.callStage = clampCallStageHeight(stageEl.offsetHeight);");
		expect(view).toContain("ondblclick={() => (streamSizes.callStage = null)}");
		expect(view).toMatch(/role="separator"\s*aria-orientation="horizontal"\s*aria-label=\{t\("call_resize_call"\)\}/);
	});

	// Its handle gone mid-drag (the share stopped), no pointerup or pointercancel came, nor a lostpointercapture to it,
	// which the browser fires at the document: the box kept the drag's size and followed the next pointer over it.
	test("a drag ends with its handle", () => {
		const stage = source("components/VoiceChannelView.svelte");
		expect(stage).toMatch(/function dropStageResize\(\) \{\s*resizeFrom = null;\s*dragHeight = null;\s*\}/);
		expect(stage).toMatch(
			/ondblclick=\{\(\) => \(streamSizes\.callStage = null\)\}\s*\{@attach \(\) => dropStageResize\}/,
		);
		const floating = source("components/StreamWindow.svelte");
		expect(floating).toMatch(/function dropDrags\(\) \{\s*drag = null;\s*resizeFrom = null;\s*dragWidth = null;\s*\}/);
		expect(floating).toMatch(/\{onkeydown\}\s*\{@attach \(\) => dropDrags\}/);
	});

	test("the call takes up to three quarters of its chat's pane, where it took half", () => {
		expect(source("components/ConversationView.svelte")).toContain("max-h-[75%]");
	});
});
