import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const source = (file: string) => readFileSync(join(import.meta.dir, file), "utf8");

// #445: a tile's member menu has Profile, which opens their card beside the tile, as every list of people has it; and
// Mention only where the view has a message box to put it in: a call's, under its stage. A Space's voice room has none.
test("a voice tile's menu opens their profile beside the tile, and mentions them only in a call's box", () => {
	const view = source("VoiceChannelView.svelte");
	expect(view).toContain("onProfile={member ? () => (tileProfile = { member, anchor }) : undefined}");
	expect(view.match(/<MemberMenu[\s\S]*?\/>/)?.[0]).toContain("{onMention}");
	expect(view).toMatch(/<MemberProfilePopover[^>]*anchor=\{tileProfile\.anchor\}/);
	// A call's people, as its conversation lists them, whose profiles the tiles open.
	expect(view).toContain(": (callMembers.find((m) => m.id === user.id) ?? null);");
	const call = source("ConversationView.svelte").match(/<VoiceChannelView[^>]*\/>/)?.[0] ?? "";
	expect(call).toContain("callMembers={convMembers}");
	expect(call).toContain("onMention={mentionHere}");
	const room = source("PaneView.svelte").match(/<VoiceChannelView[^>]*\/>/)?.[0] ?? "";
	expect(room).toContain("spaceId=");
	expect(room).not.toContain("onMention");
});
