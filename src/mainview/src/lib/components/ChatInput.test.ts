import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// As committed, with LF line endings: a Windows checkout has CRLF (core.autocrlf), which the patterns below don't take
// (#430).
const source = (file: string) => readFileSync(join(import.meta.dir, file), "utf8").replace(/\r\n/g, "\n");

// #58: a draft per chat. A room's box stayed as the rooms changed, with its text, undo steps and recording, and a
// conversation's went with its view; the drafts themselves are lib/drafts.ts's. What follows is what a browser checked
// against a running app, kept here so it stays.
describe("a draft per chat", () => {
	const input = source("ChatInput.svelte");
	const chat = source("Chat.svelte");

	test("each chat has a box of its own, which holds that chat's draft", () => {
		expect(chat).toMatch(/\{#key channelId\}\s*<ChatInput\s+bind:this=\{chatInputRef\}\s+draftChat=\{channelId\}/);
	});

	test("the box reads its chat once: what comes after the user left it can't write the chat they went to", () => {
		expect(input).toContain("const chat = untrack(() => draftChat);");
		expect(input).toContain("changeDraft(chat, { text: kept });");
		// Every change of the text goes through the one place that keeps it.
		expect(input.match(/onValueChange\?\.\(/g)).toHaveLength(1);
		expect(input).toMatch(/function changed\(raw: string\) \{\s*keepDraft\(raw\);\s*onValueChange\?\.\(raw\);/);
	});

	test("a send and a picked command leave the box's draft empty, there and then, not when the answer comes", () => {
		expect(input).toMatch(/onSubmit\(raw, filesToSend\);[\s\S]*?keepDraft\(""\);\s*\}/);
		expect(input).toMatch(/keepDraft\(""\);\s*onCommand\?\.\(entry, app\);/);
	});

	test("a sent message, a picked file and a file chip give the box the focus back", () => {
		expect(input).toMatch(/if \(!destroyed\) focus\(\);/);
		expect(input).toMatch(/if \(!editing && !destroyed\) \{\s*inputEl\.focus\(\);\s*setOffset\(0\);/);
		expect(chat).toMatch(/toggleSpoiler\(key, i\);\s*focus\(\);/);
		expect(chat).toMatch(/removePendingFile\(key, i\);\s*focus\(\);/);
	});

	test("a box that's gone sends nothing: an Enter waiting for the commands list, a recording, a file dialog", () => {
		expect(input).toContain("if (destroyed || commandRequest !== request || getRaw(inputEl) !== raw) return;");
		expect(input).toMatch(/onDestroy\(\(\) => \{\s*destroyed = true;\s*cancelRecording\(\);/);
		expect(input).toMatch(/getUserMedia[\s\S]{0,300}if \(destroyed\) \{\s*rawStream\.getTracks\(\)/);
		expect(input).toContain("if (chunks.length > 0 && !destroyed) {");
		expect(input).toContain("if (input.files && !destroyed) {");
	});

	test("what another pane's box of the chat writes shows here, without moving the caret, and undo starts over", () => {
		const show =
			/const text = draftOf\(\$chatDrafts, chat\)\.text;[\s\S]*?closeSuggestions\(\);/.exec(input)?.[0] ?? "";
		expect(show).toContain("if (el === filledEl && text === kept) return;");
		expect(show).toContain("el.innerHTML = buildHtml(text);");
		expect(show).toContain("undoStack = [{ raw: text, cursor: text.length }];");
		expect(show).not.toContain("rerender(");
		expect(show).not.toContain("setOffset(");
	});

	test("coming back, the caret goes after the text, only where the box got the focus", () => {
		expect(input).toMatch(
			/const caretHere = selectionInBox\(\);\s*inputEl\.focus\(\);\s*if \(caretHere \|\| document\.activeElement !== inputEl\) return;\s*setOffset\(getRaw\(inputEl\)\.length\);/,
		);
		expect(chat).toContain("autofocus={!keyboard.keepNavigating}");
	});

	test("the chat's reply and files are its draft's", () => {
		expect(chat).toContain("const draft = $derived(draftOf($chatDrafts, channelId));");
		expect(chat).toMatch(/const replyTo = \$derived\(draft\.replyTo\);/);
		expect(chat).toMatch(/const pendingFiles = \$derived\(draft\.files\);/);
		expect(chat).toContain("bind:pendingFiles={() => pendingFiles, (files) => changeDraft(channelId, { files })}");
	});

	// On leaving its chat, not with each change of an object around its ID: each message that comes replaces a
	// conversation's (#655).
	test("a command and an edit end on leaving: neither is a draft", () => {
		expect(chat).toContain("const shownChat = $derived(channelId);");
		expect(chat).toMatch(
			/shownChat;\s*command = null;\s*editingMessageId = null;\s*editMessageIndex = null;\s*replyMessageIndex = null;/,
		);
		expect(source("CommandOptions.svelte")).toContain("if (!gone) onExit();");
	});

	test("a hidden chat takes no keys: they'd go into a draft nobody sees", () => {
		expect(chat).toContain("if (!rootEl?.offsetParent) return;");
	});
});

// A message the API would refuse for its size isn't sent: the box says why and keeps its text and files, so a file can
// come out and the rest go (#182). The check comes before the send and before the box is emptied.
test("a message too large for the API stays in the box, with why, and nothing is sent", () => {
	const input = source("ChatInput.svelte");
	expect(input).toMatch(
		/const tooLarge = messageTooLarge\(raw, pendingFiles, sealed, fileLimit\);\s*if \(tooLarge\) \{\s*toast\(tooLarge, "error"\);\s*return;\s*\}\s*const filesToSend = [^;]+;\s*onSubmit\(raw, filesToSend\);\s*inputEl\.innerHTML = "";/,
	);
});

// #381: an emoji picked from the : suggestions counts as a use of it, as one picked in the picker does (as on the mobile
// app), so it leads the picker's Recently used.
test("a pick from the : suggestions counts as a use of its emoji", () => {
	expect(source("ChatInput.svelte")).toMatch(
		/function insertSuggestion\(entry: EmojiEntry\) \{\s*(?:\/\/[^\n]*\n\s*)*emojiUsed\(entry\.emoji\);/,
	);
});

// #415: Shift+Enter showed a line break and left the caret on the old line (WebKit, on macOS). The box makes the break
// itself, in its text; what the break, the text read back and the caret's place are is lib/message-box.ts's, tested
// there. What real keys showed in the macOS app and in Chromium, kept here.
describe("Shift+Enter starts a new line", () => {
	const input = source("ChatInput.svelte");
	const keys = /function handleKeyDown\(e: KeyboardEvent\) \{[\s\S]*?\n\t\}\n/.exec(input)?.[0] ?? "";

	test("the box makes the line break itself: the web view's own is prevented", () => {
		expect(keys).toMatch(
			/if \(enterKey\(e\) === "break"\) \{\s*e\.preventDefault\(\);\s*insertLineBreak\(\);\s*return;\s*\}/,
		);
		expect(input).toMatch(
			/function insertLineBreak\(\) \{[\s\S]*?const next = breakLine\(\s*getRaw\(inputEl\),[\s\S]*?rerender\(next\.raw, next\.caret\);\s*revealCaret\(\);[\s\S]*?changed\(next\.raw\);\s*\}/,
		);
	});

	test("an IME's Enter is left to it, and the break comes before any menu takes the key", () => {
		const composing = keys.indexOf("if (e.isComposing) return;");
		const line = keys.indexOf('enterKey(e) === "break"');
		expect(composing).toBeGreaterThan(-1);
		expect(line).toBeGreaterThan(composing);
		for (const menu of ["commandSuggestions", "mentionSuggestions", "roomSuggestions", "suggestions"]) {
			expect(keys.indexOf(`if (${menu}.length > 0) {`)).toBeGreaterThan(line);
		}
	});

	test("Enter still sends", () => {
		expect(keys).toMatch(/if \(enterKey\(e\) === "send"\) \{\s*e\.preventDefault\(\);[\s\S]*?sendMessage\(\);/);
	});

	test("the box's text, its last line and its caret go through lib/message-box.ts", () => {
		expect(input).toMatch(/function getRaw\(el: HTMLElement\): string \{\s*return rawOf\(el\);/);
		expect(input).toContain("return richTextHtml(text");
		expect(input).toContain("const place = caretAt<Node>(inputEl, target);");
		expect(input).toContain("return rawOffsetOf(inputEl, container, offset);");
		// A line break alone is text: the placeholder goes, as for a space.
		expect(input).toContain('const hasNoText = (raw: string) => raw === "";');
	});
});

// #239: Arrow Up in the empty box started the edit of the user's last message, whose box put the caret at the message's
// end, and then the key's own move carried it to the start of the line (Chromium). What a browser checked against a
// running app, kept here.
test("the Arrow Up that starts an edit doesn't move the edit box's caret off the message's end", () => {
	expect(source("ChatInput.svelte")).toContain(
		'if (e.key === "ArrowUp" && isEmpty && !e.ctrlKey && onArrowUpWhenEmpty?.()) e.preventDefault();',
	);
	// Only an edit that starts takes the key: with nothing to edit, it's left as it is. A list that doesn't reach the
	// present (a jump's pages, or the window cut below its reader, #865) goes there first, and the edit starts there.
	const chat = source("Chat.svelte");
	expect(chat).toMatch(
		/if \(hasMoreMessagesBelow && onJumpToPresent\) \{[^]*?tryEditAtIndex\(0\);[^]*?return true;\s*\}\s*return tryEditAtIndex\(0\);/,
	);
});

// A conversation takes no link to a GIF (PLAN-E2E-CLIENTES.md, Ruling 12): its pick goes to the chat, which sends the
// GIF itself, sealed.
test("a GIF picked in a conversation goes as a sealed file", () => {
	const input = readFileSync(join(import.meta.dir, "ChatInput.svelte"), "utf8").replace(/\r\n/g, "\n");
	expect(input).toMatch(
		/function handleGifPick\(url: string\) \{\s*showPicker = false;\s*if \(onGif\) return onGif\(url\);\s*onSubmit\(url\);/,
	);
	const chat = readFileSync(join(import.meta.dir, "Chat.svelte"), "utf8");
	expect(chat).toContain(
		'onGif={gifFile ? (url) => void pickGif(url, (file) => handleSendMessage("", [file])) : undefined}',
	);
	// What a conversation's message holds is counted as it goes up, sealed.
	expect(input).toContain("messageTooLarge(raw, pendingFiles, sealed, fileLimit)");
});

// #731: Ctrl+B drew the web view's own bold in a message's edit box, a <b> its saved text never had, and the message
// box had no formatting key. Both write Markdown's marks around the selection (lib/message-box.ts), and neither lets
// the web view's own formatting in.
describe("a formatting key", () => {
	const boxes = ["ChatInput.svelte", "InlineMessageEditor.svelte"].map(source);

	test("writes its Markdown in the message box and in a message's edit box", () => {
		for (const box of boxes) {
			expect(box).toMatch(
				/const format = formatKey\(e(?:vent)?, mac\);\s*if \(format\) \{\s*e(?:vent)?\.preventDefault\(\);\s*applyFormat\(format\);/,
			);
			expect(box).toMatch(/const next = toggleFormat\(/);
		}
	});

	test("keeps the web view's own formatting out of both, and leaves it the text's direction", () => {
		for (const box of boxes) {
			expect(box).toMatch(/onbeforeinput=\{(?:handleBeforeInput|onBeforeInput)\}/);
			expect(box).toMatch(
				/inputType\.startsWith\("format"\) \|\| e(?:vent)?\.inputType\.includes\("TextDirection"\)\) return;\s*e(?:vent)?\.preventDefault\(\);/,
			);
		}
	});

	// In a message's edit box, Ctrl+Z after a formatting key left the marks: the box is drawn again from its raw text,
	// which the web view's history doesn't keep, and that history is the page's, so Ctrl+Z undid the message box's
	// newest edit and took the caret there. The edit box undoes and redoes from its own history (lib/edit-history.ts),
	// as the message box does from its own, and the web view's never gets the keys or its menus' Undo and Redo.
	test("in a message's edit box, undoes and redoes from the box's own history, which a formatting key is a step of", () => {
		const edit = source("InlineMessageEditor.svelte");
		expect(edit).toMatch(
			/const direction = historyKey\(event, mac\);\s*if \(direction\) \{\s*event\.preventDefault\(\);\s*travel\(direction\);\s*return;\s*\}/,
		);
		expect(edit).toMatch(
			/const direction = historyInput\(event\.inputType\);\s*if \(direction\) \{\s*event\.preventDefault\(\);\s*travel\(direction\);/,
		);
		// The key is read before anything else takes it: a formatting key, a suggestion's, Enter.
		expect(edit.indexOf("historyKey(event, mac)")).toBeLessThan(edit.indexOf("formatKey(event, mac)"));
		// A formatting key and a suggestion picked are steps of their own, from what the box held right before them;
		// typing is one too, and an undo or a redo draws the box as it was at its step, its selection with it.
		expect(edit).toContain("edits.changed({ raw, start, end }, next);");
		expect(edit).toContain(
			"edits.changed({ raw, start: offset, end: offset }, { raw: next, start: caret, end: caret });",
		);
		expect(edit).toContain("edits.typed({ raw: box.text, start: caret, end: caret }, Date.now());");
		expect(edit).toMatch(
			/const step = direction === "undo" \? edits\.undo\(\) : edits\.redo\(\);\s*if \(!step\) return;\s*box\.type\(step\.raw\);\s*editor\.innerHTML = html\(step\.raw\);\s*setSelection\(step\.start, step\.end\);/,
		);
	});
});

// #803: the message box's field was a card (its fill, the well's shadow and a line round it, a border since #800) on the
// composer bar. It is flush with the bar now, and with no edge the room round its text shows as the field's own: a
// press there goes into the text, where a press anywhere on that room focused nothing.
describe("the field, flush with the bar", () => {
	const input = source("ChatInput.svelte");
	const chat = source("Chat.svelte");
	const field = /<!-- The field\.[\s\S]*?-->\s*<div\s+class="([^"]*)"\s+onmousedown=\{\(e\) => \{([^}]*)\}\}/.exec(
		input,
	);

	test("has no card: no fill, shadow, line or corners of its own, and keeps its 48 px", () => {
		const names = field?.[1]?.split(/\s+/) ?? [];
		expect(names).toContain("min-h-12");
		expect(names.filter((name) => /^(?:-m-px|bg-|shadow|border|rounded|ring|inset-ring)/.test(name))).toEqual([]);
		// Nor has the command's row in its place.
		const command = /role="group"[\s\S]*?class="([^"]*)"/.exec(source("CommandOptions.svelte"))?.[1] ?? "";
		expect(command.split(/\s+/).filter((name) => /^(?:bg-|shadow|border|rounded|ring)/.test(name))).toEqual([]);
	});

	test("its own room by its buttons, the bar's padding round it and the strip under it take a press into the text", () => {
		// The field's own: a press on it, not on one of its buttons or its text.
		expect(field?.[2]).toContain("if (e.target === e.currentTarget) takePress(e);");
		// The bar's own padding, and the strip, whatever of it was pressed.
		expect(chat).toMatch(
			/bind:this=\{composerEl\}\s+class="[^"]*"\s+onmousedown=\{\(e\) => \{\s*if \(e\.target === e\.currentTarget \|\| \(e\.target as Element\)\.closest\("\[data-typing-strip\]"\)\)\s*chatInputRef\?\.takePress\(e\);/,
		);
		// A thread's box's padding.
		expect(chat).toMatch(
			/class="border-duvet-line relative flex shrink-0 flex-col border-t px-4 pt-2 pb-3"\s+onmousedown=\{\(e\) => \{\s*if \(e\.target === e\.currentTarget\) threadInputRef\?\.takePress\(e\);/,
		);
	});

	test("the text takes the press as one on itself: the focus, and the caret where it was pressed or at the end", () => {
		const take = /export function takePress\(e: MouseEvent\) \{[\s\S]*?\n\t\}\n/.exec(input)?.[0] ?? "";
		// The main button's press, where there's a text box (not during a recording), once.
		expect(take).toContain("if (e.button !== 0 || e.defaultPrevented || !inputEl) return;");
		// Neither the web view's focus nor its selection go to the room: both go to the box.
		expect(take).toMatch(/e\.preventDefault\(\);\s*inputEl\.focus\(\);/);
		// The point of the text nearest the press (lib/message-box.ts's pressedPoint, tested there), whose place the
		// web view finds, else the text's end: a press under the box is past it.
		expect(take).toContain("pressedPoint(e.clientX, e.clientY, inputEl.getBoundingClientRect(), {");
		expect(take).toContain("setOffset((point && placeAt(point.x, point.y)) ?? getRaw(inputEl).length);");
		const place = /function placeAt\(x: number, y: number\): number \| null \{[\s\S]*?\n\t\}\n/.exec(input)?.[0] ?? "";
		expect(place).toContain("document.caretPositionFromPoint(x, y)");
		expect(place).toContain("document.caretRangeFromPoint(x, y)");
		expect(place).toContain("if (!node || !inputEl.contains(node)) return null;");
		// Beside a chip the caret can't enter, never in it.
		expect(place).toContain(".closest('[contenteditable=\"false\"]')");
		expect(place).toContain("return measureRawOffset(node, offset);");
	});
});

// #901: the bars drew one short wave four times over, as their nine delays came again every nine bars.
test("a recording's bars are one wave from end to end: they share out one turn of theirs", () => {
	// A bar's turn, up and back.
	expect(source("../../app.css")).toContain("--animate-rec-bar: rec-bar 0.7s ease-in-out infinite alternate;");
	expect(source("ChatInput.svelte")).toMatch(
		/\{#each \{ length: 36 \} as _, i\}\s*<span\s+class="[^"]*animate-rec-bar[^"]*"\s+style="animation-delay: \{\(i \/ 36\) \* -1400\}ms"/,
	);
});
