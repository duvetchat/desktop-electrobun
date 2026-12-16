import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { richParts } from "$lib/i18n";

const friendsView = readFileSync(join(import.meta.dir, "FriendsView.svelte"), "utf8");

const sheet = readFileSync(join(import.meta.dir, "ui/Sheet.svelte"), "utf8");

// #206: New group, under Direct messages, sets showGroupModal, whose dialog was FriendsView's own markup: hidden with the
// friends list while a chat shows, it opened where nobody saw it. What a browser checked against a running app, kept
// here. Since #357 the dialog is the sheet primitive, which draws in a portal of its own.
test("the new group dialog goes to the page's body, so it shows over a chat too", () => {
	expect(friendsView).toMatch(/<Sheet\s*bind:open=\{\s*\(\) => showGroupModal,/);
	expect(sheet).toMatch(/<Dialog\.Portal>[\s\S]*?<Dialog\.Content[\s\S]*?<\/Dialog\.Portal>/);
});

// #771: the Create chooser's Chat and Group open this one dialog, for a direct message or for a group, as the page says
// each time it opens it. For a chat, a press picks one friend (lib/groups.ts: pickFriend), the dialog says New chat and
// Start chat throughout, and it has no name field, which only a group has.
test("the new group dialog opens for a chat or for a group", () => {
	expect(friendsView).toContain("selectedFriendIds = pickFriend(selectedFriendIds, uid, newChatKind);");
	expect(friendsView).toContain(
		"const startsChat = $derived(startsDirectMessage(newChatKind, selectedFriendIds.size));",
	);
	expect(friendsView).toContain('title={startsChat ? t("people_new_chat_title") : t("people_new_group_title")}');
	expect(friendsView).toContain('{startsChat ? t("people_new_chat_start") : t("people_new_group_create")}');
	expect(friendsView).toMatch(/\{#if newChatKind === "group"\}\s*<div class="[^"]*">\s*<label for="group-name"/);
	expect(friendsView).toContain("newConversation(selectedFriendIds, groupName, newChatKind)");
	const page = readFileSync(join(import.meta.dir, "../../routes/app/+page.svelte"), "utf8");
	expect(page).toMatch(
		/function openNewChat\(kind: NewChatKind\) \{\s*newChatKind = kind;\s*showGroupModal = true;\s*\}/,
	);
	expect(page).toContain('onNewChat={() => openNewChat("chat")}');
	expect(page.match(/onNewGroup=\{\(\) => openNewChat\("group"\)\}/g)).toHaveLength(1);
	expect(page).toMatch(/bind:showGroupModal\s+\{newChatKind\}/);
});

// Chat leaves the keys pressed in a dialog alone, and takes the others for its message box. The sheet is bits-ui's
// dialog, which moves the focus into itself as it opens, holds it there, and gives it back as it closes.
test("it takes the focus as it opens, so a key typed then doesn't go into a chat behind it", () => {
	expect(sheet).toContain('import { Dialog } from "bits-ui";');
	expect(sheet).not.toContain("trapFocus={false}");
	expect(friendsView).not.toMatch(/role="dialog"/);
});

// #464: a heading of the friends list is "Online 3", its number in even-width digits through the tag the list gives a
// snippet. A tag named like the number's placeholder took the number's place, and the headings read "Online ".
test("a heading of the friends list says how many friends are in it, in the tag drawn in even-width digits", () => {
	const tag = /key="people_friends_group_heading"[\s\S]*?tags=\{\{ (\w+): tabular \}\}/.exec(friendsView)?.[1];
	expect(tag).toBeString();
	expect(richParts("people_friends_group_heading", { group: "Online", count: 3 })).toEqual([
		"Online ",
		{ tag: tag!, text: "3" },
	]);
});

// A friend's Remove friend was a bare icon, shown only on hover; it takes a card of its own beside Message's.
test("a friend's Remove friend has the same card as Message", () => {
	expect(friendsView).toMatch(
		/class=\{cardIconButtonClass\(\)\}[\s\S]*?aria-label=\{t\("people_friends_message_label"/,
	);
	expect(friendsView).toMatch(
		/class=\{cardIconButtonClass\(true\)\}[\s\S]*?aria-label=\{t\("people_friends_remove_label"/,
	);
});

// Add a friend shows the user's own Duvet code ($lib/duvet-code): their ID as a QR a friend scans with Duvet on their
// phone, under its heading, with the ID itself to copy for a friend at a computer.
test("Add a friend shows the user's own Duvet code, with their ID to copy", () => {
	const add = friendsView.slice(friendsView.indexOf('{:else if activeTab === "add"}'));
	expect(add).toContain('{t("people_code_title")}</h3>');
	expect(add).toContain('{t("people_code_line")}');
	expect(add).toContain("onclick={() => void copyMyId(me.id)}");
	expect(friendsView).toContain("await navigator.clipboard.writeText(id);");
});

// A screen reader hears the heading, then what the image is: never "Your Duvet code" twice.
test("the code's image is named apart from the card's heading", () => {
	const add = friendsView.slice(friendsView.indexOf('{:else if activeTab === "add"}'));
	expect(add).toMatch(/<DuvetCode\s+id=\{me\.id\}[\s\S]*?label=\{t\("people_code_image"\)\}/);
	expect(richParts("people_code_image", {})).not.toEqual(richParts("people_code_title", {}));
});

// In a pane too narrow for the code and its words side by side, the card puts one over the other: by the card's own
// width (a container query), as a split pane is narrower than the window.
test("the code's card stacks in a narrow pane", () => {
	const card = /<section\s+class="([^"]*)"\s+aria-labelledby="friends-code-title"/.exec(friendsView)?.[1] ?? "";
	expect(card.split(" ")).toContain("@container");
	expect(friendsView).toContain('<div class="flex flex-col items-center gap-6 @md:flex-row">');
});

// Copied is said to a screen reader as well as shown on the button, and a copy that failed is said and shown, in one
// status that stays on the page so a change in it is read out.
test("copying the ID says what it came to, to a screen reader too", () => {
	expect(friendsView).toMatch(
		/<p\s+class=\{idCopy === "failed" \? "text-duvet-danger mt-2 text-xs" : "sr-only"\}\s+role="status"\s*>/,
	);
	expect(friendsView).toMatch(/\{#if idCopy === "copied"\}\s*\{t\("people_invite_copied"\)\}/);
	expect(friendsView).toMatch(/\{:else if idCopy === "failed"\}\s*\{t\("people_code_copy_failed"\)\}/);
	expect(friendsView).toMatch(/catch \(err\) \{[\s\S]*?idCopy = "failed";/);
});

// #845: a custom status's emoji follows each person's name on the Friends page, as in the members list: the friends'
// rows through PersonButton's statusEmoji, the requests' through the person snippet, from each request's user.
test("the Friends page puts a custom status's emoji after each person's name", () => {
	const friendRow = friendsView.slice(friendsView.indexOf("<PersonButton"), friendsView.indexOf("</PersonButton>"));
	expect(friendRow).toMatch(/\n\s*statusEmoji\n/);
	const person = friendsView.slice(
		friendsView.indexOf("{#snippet person("),
		friendsView.indexOf("{/snippet}", friendsView.indexOf("{#snippet person(")),
	);
	expect(person).toMatch(
		/<span class="text-duvet-ink truncate font-bold">\{name\}<\/span>\s*<StatusEmoji status=\{custom\} afterName \/>/,
	);
	// Both lists of requests, received and sent, hand the snippet their request's user.
	expect(friendsView.match(/\{@render person\([^)]*\breq\.user,?\s*\)\}/g)?.length).toBe(2);
});

// #906: the bar's title, its lists, the search and Add friend each took their own width, so in a narrow window Add
// friend went past its edge, and, with the tabs hidden, the window's own buttons after it. Between the window's corners,
// which keep their size, the bar is a container: its parts fold by the room it has, and the lists scroll past that.
test("in a narrow window the bar's parts fold between the window's corners, and the lists scroll", () => {
	const start = friendsView.indexOf("{@render title?.start?.()}");
	const bar = friendsView.slice(start, friendsView.indexOf("{@render title?.end?.()}", start));
	expect(bar).toMatch(/^\{@render title\?\.start\?\.\(\)\}\s*<div class="@container\/pane flex h-full min-w-0 flex-1 /);
	expect(bar).toMatch(/<div\s+class="[^"]*\bmin-w-0\b[^"]*\boverflow-x-auto\b[^"]*"\s+role="tablist"/);
	// Folded, the button is its icon, and its words stay its name.
	expect(bar).toContain("{focusRing} @max-2xl/pane:w-[34px] @max-2xl/pane:px-0");
	expect(bar).toContain('<span class="@max-2xl/pane:sr-only">{t("people_friends_add")}</span>');
});
