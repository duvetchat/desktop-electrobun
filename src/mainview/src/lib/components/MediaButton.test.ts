import { describe, expect, test } from "bun:test";
import { createRawSnippet } from "svelte";
import { tags } from "./server-render";

const { default: MediaButton } = await import("./MediaButton.svelte");

// What a held switch looks like, as the server renders it: mute and deafen take the red (#807), the others the ink.
const glyph = createRawSnippet(() => ({ render: () => "<svg></svg>" }));
type Held = { tone?: "plain" | "quiet" | "stage"; pressedTone?: "ink" | "danger"; disabled?: boolean };
async function held(props: Held): Promise<string[]> {
	const all = await tags(MediaButton, { label: "Unmute", pressed: true, children: glyph, ...props });
	return (all.find((tag) => tag.name === "button")?.attributes.class ?? "").split(/\s+/);
}

describe("a held mute or deafen", () => {
	// In the sidebar's foot (quiet), the call panel and a voice room's bar (plain): no longer a solid red, sunk by the
	// press's shadow, under a white glyph.
	test("is a tint of the destructive colour under its glyph, deeper under the pointer, with no press", async () => {
		for (const tone of ["quiet", "plain"] as const) {
			const look = await held({ tone, pressedTone: "danger" });
			expect(look, tone).toEqual(
				expect.arrayContaining(["bg-duvet-danger/15", "text-duvet-danger", "hover:bg-duvet-danger/25"]),
			);
			expect(look, tone).not.toContain("shadow-duvet-press");
		}
	});

	// The stage is dark in both themes, where the destructive colour, dark in the light theme, would be dim.
	test("on the call stage is the call red's tint behind its light ink, deeper under the pointer", async () => {
		const look = await held({ tone: "stage", pressedTone: "danger" });
		expect(look).toEqual(
			expect.arrayContaining(["bg-duvet-call-red-tint", "text-duvet-call-red-ink", "hover:bg-duvet-call-red/35"]),
		);
		expect(look).not.toContain("shadow-duvet-press");
		expect(look).not.toContain("text-duvet-danger");
	});

	test("disabled, as a moderator's mute or deafen holds it, keeps its look faded and doesn't deepen", async () => {
		for (const tone of ["quiet", "plain", "stage"] as const) {
			const rest = (await held({ tone, pressedTone: "danger" })).filter((c) => !c.startsWith("hover:"));
			const locked = await held({ tone, pressedTone: "danger", disabled: true });
			expect(locked, tone).toEqual(expect.arrayContaining([...rest, "opacity-45", "cursor-not-allowed"]));
			const hovers = locked.filter((c) => c.startsWith("hover:"));
			expect(hovers, tone).toEqual([]);
		}
	});
});

describe("a held switch of the ink", () => {
	test("keeps the ink's fill and the press, or the stage's light fill on the stage", async () => {
		expect(await held({})).toEqual(expect.arrayContaining(["bg-duvet-ink", "text-duvet-bg", "shadow-duvet-press"]));
		expect(await held({ tone: "stage" })).toEqual(expect.arrayContaining(["bg-duvet-media-ink", "text-duvet-stage"]));
	});
});
