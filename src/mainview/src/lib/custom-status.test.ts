import { describe, expect, test } from "bun:test";
import {
	customStatusLabel,
	customStatusOf,
	customStatusPatch,
	hasCustomStatus,
	pickedStatusEmoji,
	statusEmojiOf,
} from "./custom-status";

const PARTY = "0190a3b2-0000-7000-8000-0000000000e3";
const ELSEWHERE = "0190a3b2-0000-7000-8000-0000000000e4";
const known = { [PARTY]: { name: "party", attachment_id: "party-file" } };

describe("a custom status", () => {
	test("is kept on what the app shows of a user as both fields, null without one", () => {
		expect(customStatusOf({ status_text: "Out for lunch", status_emoji: "🍕" })).toEqual({
			status_text: "Out for lunch",
			status_emoji: "🍕",
		});
		// An API or a gateway from before custom statuses sends neither; a user may be unknown.
		expect(customStatusOf({})).toEqual({ status_text: null, status_emoji: null });
		expect(customStatusOf(undefined)).toEqual({ status_text: null, status_emoji: null });
		expect(customStatusOf({ status_text: "", status_emoji: null })).toEqual({ status_text: null, status_emoji: null });
	});

	test("shows with a text, an emoji or both, and not without either", () => {
		expect(hasCustomStatus({ status_text: "Away" })).toBe(true);
		expect(hasCustomStatus({ status_emoji: PARTY })).toBe(true);
		expect(hasCustomStatus({ status_text: null, status_emoji: null })).toBe(false);
		expect(hasCustomStatus({ status_text: "" })).toBe(false);
		expect(hasCustomStatus(null)).toBe(false);
	});

	test("changes only by what an update carries: a field left out stays, a null one clears it", () => {
		expect(customStatusPatch({ status_text: "Away", status_emoji: null })).toEqual({
			status_text: "Away",
			status_emoji: null,
		});
		// An API from before custom statuses: nothing to change.
		expect(customStatusPatch({})).toEqual({});
		expect(customStatusPatch({ status_emoji: "🎮" })).toEqual({ status_emoji: "🎮" });
	});
});

describe("a status's emoji", () => {
	test("is a Unicode emoji, drawn as its Twemoji", () => {
		expect(statusEmojiOf("❤️", known)).toEqual({ kind: "unicode", emoji: "❤️" });
		expect(statusEmojiOf("👍🏽", known)).toEqual({ kind: "unicode", emoji: "👍🏽" });
	});

	test("is a custom one by its ID: the user's Spaces' from its image, any other from the API by its ID", () => {
		expect(statusEmojiOf(PARTY, known)).toEqual({ kind: "known", name: "party", attachmentId: "party-file" });
		expect(statusEmojiOf(ELSEWHERE, known)).toEqual({ kind: "elsewhere", id: ELSEWHERE });
		// A name the map would have of its prototype isn't an emoji of the user's.
		expect(statusEmojiOf("toString", {})).toEqual({ kind: "unicode", emoji: "toString" });
	});

	test("is none without one", () => {
		expect(statusEmojiOf(null, known)).toBeNull();
		expect(statusEmojiOf(undefined, known)).toBeNull();
		expect(statusEmojiOf("", known)).toBeNull();
	});

	test("comes from the picker as the API takes it: a custom one by its ID, a Unicode one as it is", () => {
		expect(pickedStatusEmoji(`<:${PARTY}:>`)).toBe(PARTY);
		expect(pickedStatusEmoji("🎉")).toBe("🎉");
	});
});

describe("what a status reads for a screen reader", () => {
	test("is its emoji, as a character or by its name, then its text", () => {
		expect(customStatusLabel({ status_text: "Out for lunch", status_emoji: "🍕" }, known)).toBe("🍕 Out for lunch");
		expect(customStatusLabel({ status_text: "Party", status_emoji: PARTY }, known)).toBe(":party: Party");
		expect(customStatusLabel({ status_emoji: "🍕" }, known)).toBe("🍕");
		expect(customStatusLabel({ status_text: "Away" }, known)).toBe("Away");
	});

	test("leaves out a custom emoji whose name the app doesn't know, which leaves nothing to read without a text", () => {
		expect(customStatusLabel({ status_text: "Away", status_emoji: ELSEWHERE }, known)).toBe("Away");
		expect(customStatusLabel({ status_emoji: ELSEWHERE }, known)).toBe("");
	});
});
