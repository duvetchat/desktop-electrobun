import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import en from "../../../messages/en.json";

const source = (file: string) => readFileSync(join(import.meta.dir, file), "utf8").replaceAll("\r\n", "\n");
// What a send to a conversation asks and says, whether the view makes it or a forward does (#375).
const sending = source("../e2e/sending.ts");

// #368: a group's pane bar had two ⋯ side by side, the pane's More and the group's own. The group's Rename and Leave
// go to the pane's More (PaneView.test.ts), and only a view with no pane's bar keeps a menu of its own for them.
test("a group's bar offers what the user can do to it in the pane's one More, a DM's nothing", () => {
	const view = source("ConversationView.svelte");
	expect(view).toContain("const actionsOnGroup = $derived(groupActions(conversation, me?.id));");
	const groupMenu = view.slice(view.indexOf("{#snippet groupMenu()}"), view.indexOf("{#snippet actions()}"));
	expect(groupMenu).toMatch(/\{#if actionsOnGroup\.rename\}\s*<MenuItem icon=\{Pencil\} onSelect=\{renameGroup\}>/);
	expect(groupMenu).toContain(
		'<MenuItem icon={LogOut} danger onSelect={leaveGroup}>{t("people_group_leave_menu")}</MenuItem>',
	);
	// The bar gets them with the actions, a group's alone.
	expect(view).toContain("show(convId, actions, actionsOnGroup.leave ? groupMenu : null);");
	// The actions draw a ⋯ of their own only without a bar.
	const start = view.indexOf("{#snippet actions()}");
	const actions = view.slice(start, view.indexOf("\n{/snippet}", start));
	expect(actions.match(/<Ellipsis\b/g)).toHaveLength(1);
	expect(actions).toMatch(
		/\{#if actionsOnGroup\.leave && !onBarActions\}\s*<Menu align="end" label=\{t\("people_group_more"\)\}>[\s\S]*?\{@render groupMenu\(\)\}\s*<\/Menu>/,
	);
});

// #370: a DM's or a group's call button started a voice call only, and the camera could only be turned on in the call.
// Its chevron offers a voice call or a video call: one control, not a second button beside it.
test("the call button calls with one press, and its chevron offers a voice call or a video call", () => {
	const view = source("ConversationView.svelte");
	const start = view.indexOf("{#snippet actions()}");
	const actions = view.slice(start, view.indexOf("\n{/snippet}", start));
	// The phone itself places a voice call, as before; the chevron beside it opens the menu. Both wait while a call
	// shows, or the user's own rings from another device.
	expect(actions).toMatch(
		/onclick=\{startCall\}\s*disabled=\{!!\$activeCall \|\| joinWaits\}\s*title=\{t\("people_conversation_start_call"\)\}/,
	);
	expect(actions).toMatch(
		/<Menu align="end" label=\{t\("people_conversation_call_menu"\)\}>\s*\{#snippet trigger\(props\)\}\s*<button\s*\{\.\.\.props\}[^>]*disabled=\{!!\$activeCall \|\| joinWaits\}\s*title=\{t\("people_conversation_call_options"\)\}\s*aria-label=\{t\("people_conversation_call_options"\)\}\s*>\s*<ChevronDown/,
	);
	expect(actions).toContain(
		'<MenuItem icon={Phone} onSelect={startCall}>{t("people_conversation_voice_call")}</MenuItem>',
	);
	expect(actions).toContain(
		'<MenuItem icon={Video} onSelect={startVideoCall}>{t("people_conversation_video_call")}</MenuItem>',
	);
	expect(view).toMatch(
		/function startVideoCall\(\) \{\s*startConversationCall\(conversation, \{ video: true \}\);\s*\}/,
	);
	// No second button: the bar's one phone is the call's.
	expect(actions.match(/<Phone class=/g)).toHaveLength(1);
});

test("renaming starts from the name, asks nothing for the same one or none, and shows a refusal", () => {
	const view = source("ConversationView.svelte");
	// Its words said as the dialog draws, so a language switched while it's open reaches them.
	expect(view).toMatch(
		/await promptDialog\(\s*\(\) => t\("people_group_rename_prompt"\),\s*\(\) => t\("people_group_name_placeholder"\),\s*current,?\s*\);/,
	);
	expect(view).toContain("if (!name || name === current) return;");
	expect(view).toContain('toast(getApiError(err, t("people_group_rename_failed")), "error");');
});

test("leaving asks first, and what the API took goes here at once, a call there included", () => {
	const view = source("ConversationView.svelte");
	expect(view).toMatch(
		/confirmAction\(\s*t\("people_group_leave_confirm"\),\s*t\("people_group_leave_action"\),\s*async \(\) => \{\s*await leaveConversation\(convId\)\.catch\(\(err: unknown\) => \{\s*throw new Error\(refusalWords\(err, t\("e2e_leave_failed"\)\), \{ cause: err \}\);\s*\}\);\s*conversationLeft\(convId\);\s*\},\s*t\("people_group_leave_busy"\),\s*\)/,
	);
});

// Task 22's review, M3: what an addition, a removal, a leave or a restart refuses says it in the app's words.
test("a change of the members, a leave and a restart that didn't go say why in the app's words", () => {
	const view = source("ConversationView.svelte");
	expect(view).toContain('addMemberError = refusalWords(err, t("people_group_add_member_failed"));');
	expect(view).toContain('throw new Error(refusalWords(err, t("e2e_remove_failed")), { cause: err });');
	expect(view).toMatch(
		/return confirmRestart\(\{\s*restart: \(confirmed\) => restartGroup\(convId, confirmed\),\s*nameOf,\s*confirm: confirmAction,\s*refused: \(text\) => toast\(text, "error"\),\s*\}\);/,
	);
	expect(view).not.toContain("membersRefusal");
});

test("a conversation the user is no longer in acks nothing as its view goes, and leaves no unread dot to clear", () => {
	expect(source("ConversationView.svelte")).toMatch(
		/return \(\) => \{\s*\/\/ [^\n]*\n\s*if \(!get\(conversations\)\.some\(\(c\) => c\.id === convId\)\) return;\s*const msgs = get\(dmMessages\)\[convId\]/,
	);
});

// #890: an effect that read the conversation's ID off its object, another at each message, presence and profile, opened
// it again each time, and the engine asked the API for its members' identities twice an opening.
test("a conversation's group is opened once a view, and each conversation has a view of its own", () => {
	const view = source("ConversationView.svelte");
	expect(view).toMatch(/onMount\(\(\) => \{\s*openConversation\(conversation\.id\)/);
	expect(view.match(/\bopenConversation\(/g)).toHaveLength(1);
	expect(source("PaneView.svelte")).toMatch(/\{#key activeConversation\.id\}\s*<ConversationView/);
	expect(source("FriendsView.svelte")).toMatch(/\{#key activeConversationId\}\s*<ConversationView/);
});

test("a conversation shown again shows the list a view of this gateway session left, as it is, with no page asked for", () => {
	const view = source("ConversationView.svelte");
	expect(view).toContain("const session = listSession();");
	expect(view).toMatch(/const kept = takeJump\(convId, list\);\s*const keptList = takeList\(convId, list\);/);
	expect(view).toMatch(/\} else if \(keptList\) \{\s*hasMore = keptList\.hasMore;\s*\}/);
	expect(view).toMatch(/if \(kept \|\| keptList\) \{[^}]*isLoading = false;\s*\} else \{\s*loadFirstPage\(\);\s*\}/);
	expect(view).toMatch(
		/const stillIn = get\(conversations\)\.some\(\(c\) => c\.id === convId\);[\s\S]*?\s*keepList\(\s*convId,\s*listFetched && !hasMoreBelow && stillIn \? \(get\(dmMessages\)\[convId\] \?\? null\) : null,\s*hasMore,\s*session,\s*\);/,
	);
});

// #575 (N-M4): every page the view takes in drops the API's rows neither numbered nor notices as it comes, as the live
// event does: an older page, a jump's, a newer page and the newest.
test("every page the view takes in goes through pageRows", () => {
	const view = source("ConversationView.svelte");
	expect(view.match(/pageRows\(fetched\)\.filter\(\(m\) => !existingIds\.has\(m\.id\)\)/g)).toHaveLength(2);
	expect(view).toContain("for (const m of pageRows([...rawAbove, anchor, ...rawBelow])) {");
	expect(view).toContain("withPresent(all[convId] ?? [], pageRows(fetched))");
	// Five fetches, a jump's two among them, into four merges, each through it.
	expect(view.match(/getDirectMessages(After)?\(convId/g)).toHaveLength(5);
	expect(view.match(/pageRows\(/g)).toHaveLength(4);
});

test("only pages a view fetched make its list worth keeping: the newest page, a jump's, the present's", () => {
	const view = source("ConversationView.svelte");
	expect(view).toContain("if (!before) listFetched = true;");
	expect(view).toMatch(/\[convId\]: combined \}\)\);\s*listFetched = true;/);
	expect(view).toMatch(/withPresent\(all\[convId\] \?\? \[\], pageRows\(fetched\)\) \}\)\);\s*listFetched = true;/);
});

test("the new group dialog goes by what's picked: one friend's DM, or a group", () => {
	const friends = source("FriendsView.svelte");
	expect(friends).toContain("const plan = newConversation(selectedFriendIds, groupName, newChatKind);");
	expect(friends).toContain(
		'plan.kind === "dm" ? await createDM(plan.userId) : await createGroup(plan.name, plan.userIds)',
	);
	// The name is a group's alone: out of sight and out of reach until two friends are picked (its place is kept).
	expect(friends).toMatch(
		/<div class="[^"]*\{selectedFriendIds\.size > 1 \? '' : 'invisible'\}">\s*<label for="group-name"/,
	);
	expect(friends).toContain("disabled={selectedFriendIds.size <= 1}");
	// One friend picked, or the dialog opened for a chat (#771, lib/groups.ts: startsDirectMessage), starts a chat.
	expect(friends).toContain('startsChat ? t("people_new_chat_start") : t("people_new_group_create")');
	// What it refused is about the picks before this one.
	expect(friends).toMatch(/selectedFriendIds = pickFriend\(selectedFriendIds, uid, newChatKind\);\s*groupError = "";/);
});

test("the prompt is ready to type, and Enter doesn't go on to press what opened it", () => {
	const prompt = source("PromptDialog.svelte");
	expect(prompt).toMatch(
		/onOpenAutoFocus=\{\(e\) => \{\s*e\.preventDefault\(\);\s*inputEl\?\.focus\(\);\s*inputEl\?\.select\(\);\s*\}\}/,
	);
	expect(prompt).toMatch(/if \(e\.key !== "Enter"\) return;\s*\/\/ [^\n]*\n\s*e\.preventDefault\(\);\s*submit\(\);/);
});

// #326: as a room's (PaneView.test.ts), a conversation's list only grew, and its view shown again mounted all of it.
test("a conversation's list goes back to its newest page as its view leaves it at the present, and at its bottom", () => {
	const view = source("ConversationView.svelte");
	// Before it's kept for the next view, which then has older messages to load again; not as a READY takes it down.
	expect(view).toMatch(
		/if \(!hasMoreBelow && get\(friendsReady\)\) dmMessages\.trim\(convId, MESSAGE_PAGE\);\s*keepList\(/,
	);
	// A list cut back has older messages to load again, one cut below its reader newer ones (#865), and the device's rows
	// it no longer lists go from memory (M1).
	expect(view).toMatch(
		/const unhear = dmMessages\.onTrim\(\(chat, cut\) => \{\s*if \(chat !== convId\) return;\s*if \(cut\.older\) hasMore = true;\s*if \(cut\.newestKept\) \{\s*hasMoreBelow = true;\s*loadedBelowTo = cut\.newestKept;\s*\}\s*letGo\(convId, /,
	);
	expect(view).toMatch(/release\(\);\s*unhear\(\);/);
	expect(view).toContain("if (!convId || !isAtBottom || hasMoreBelow) return;");
	expect(view).toContain("if (($dmMessages[convId]?.length ?? 0) > LIST_ON_SCREEN_MAX) {");
	expect(view).toContain("void tick().then(() => dmMessages.trim(convId, LIST_ON_SCREEN_MAX));");
	// An older page that comes once its cursor was cut away is dropped.
	expect(view).toContain("if (before && !get(dmMessages)[convId]?.some((m) => m.id === before)) return true;");
});

// The re-review of task 16 (I4): rows from before the user joined, which the device doesn't hold, end the pages only
// where the device holds nothing older than the oldest row loaded.
test("the pages go on past rows from before joining while the device holds older ones", () => {
	const view = source("ConversationView.svelte");
	expect(view).toContain("hasMoreMessages={hasMore && (!beforeJoining || olderHeld)}");
	expect(view).toMatch(/if \(!beforeJoining \|\| oldest === null\) \{\s*olderHeld = false;\s*return;\s*\}/);
	expect(view).toContain("heldBeforeEncrypted(convId, oldest)");
});

// M3: a message the conversation's queue settles at its Dismiss went after all: the API's copy shows, as an answer's.
test("a Dismiss whose message went shows the API's copy", () => {
	const view = source("ConversationView.svelte");
	expect(view).toContain("const went = await discardEncrypted(convId, nonce);");
	expect(view).toContain("const real = await getDirectMessageById(convId, went);");
});

// A conversation's files (PLAN-E2E-CLIENTES.md, «Adjuntos»): a message's files, a voice note and a GIF go through the
// encryption engine, sealed; a Cancel of their upload lets the message go from the device too.
test("a conversation's files, voice notes and GIFs are sent sealed, through the engine", () => {
	const view = source("ConversationView.svelte");
	expect(view).not.toContain("if (saved?.files?.length) throw");
	expect(view).toMatch(/saved\.outgoing = await outgoingFiles\(saved\.files\)/);
	expect(view).toMatch(/const facts = await voiceNoteFacts\(blob\)/);
	expect(view).toMatch(/const picked = await gifFile\(url, gifBytes\)/);
	expect(view).toContain("gifFile={dmGif}");
});

test("a cancelled upload discards its message", () => {
	const view = source("ConversationView.svelte");
	expect(view).toMatch(/if \(real === CANCELLED\) return dmCancelled\(convId, nonce, fromDraft, saved\?\.draft\);/);
	expect(view).toMatch(/async function dmCancelled[\s\S]*?const went = await discardEncrypted\(convId, nonce\)/);
});

// Task 18's review, M5 and M8.
test("a waiting message whose files went with the app says so at once, with Dismiss alone", () => {
	const view = source("ConversationView.svelte");
	const list = source("MessageList.svelte");
	expect(view).toMatch(
		/if \(row\.files_gone\) rows\.push\(\{ \.\.\.waitingRow, attachments: null, unsent_note: t\("e2e_files_gone"\) \}\);/,
	);
	// Under the message, why; and its bar offers no Retry, which could only say it again.
	expect(list).toMatch(/\{#if isFailed && message\.unsent_note\}\s*\{@render unsentLine\(message\)\}/);
	expect(list).toMatch(
		/\{#if !message\.unsent_note\}\s*<button[^>]*onclick=\{\(\) => onRetry\(message\)\}\s*>\{t\("chat_message_retry"\)\}<\/button\s*>\s*\{\/if\}/,
	);
});

test("a send with files offers its Cancel from the start, while its thumbnails are made", () => {
	const view = source("ConversationView.svelte");
	// The upload is followed first, and the thumbnails made inside it: a Cancel meanwhile stops it before it goes.
	expect(view).toMatch(
		/sendFollowed\(nonce, saved\?\.files, async \(upload\) => \{[\s\S]*?outgoingFiles\(saved\.files\);\s*upload\?\.signal\?\.throwIfAborted\(\);/,
	);
	expect(view.indexOf("outgoingFiles(saved.files)")).toBeGreaterThan(view.indexOf("real = await sendFollowed("));
});

// T-M3: a send held behind a message that waits for the tab it was written in says so, and what to do about it.
test("a send held behind another tab's waiting message says so", () => {
	expect(sending).toContain('if (err instanceof CoreError && err.code === "other_tab") return t("e2e_other_tab");');
	expect(source("ConversationView.svelte")).toContain("unsentWords(err, conversation)");
	expect(en.e2e_other_tab).toBe("An earlier message here waits for its tab to send it. Retry or dismiss it first.");
});

test("a send refused as not ready, or past the cap, says so in the table's words (#508)", () => {
	expect(sending).toContain('if (err instanceof CoreError && err.code === "not_ready") return t("e2e_not_ready");');
	expect(sending).toContain(
		'if (err instanceof CoreError && err.code === "too_many_waiting") return t("e2e_too_many_waiting");',
	);
});

// Task 28 (decision 25): a contact's changed key shows over the message box of each conversation with them, until it's
// closed; a verified contact's makes what goes there next wait for the person's yes, asked before it goes: a message
// typed (Chat's beforeSend), a Retry, a voice note and an edit alike. One the engine held says why, by name.
test("a changed key's notice shows in each conversation with that person, and a verified one's asks before what goes", () => {
	const view = source("ConversationView.svelte");
	// The engine's answer for the conversation (review, I1): its group's users here, with those the API lists.
	expect(view).toMatch(
		/keyChangesIn\(convId\)\.then\(\(changes\) => \{\s*if \(conversation\.id === convId\) changesHere = changes;/,
	);
	expect(view).toMatch(
		/\{#each changedIn\(changesHere, Object\.keys\(changesHere\)\) as user \(user\)\}\s*<KeyChangeNotice\b/,
	);
	// A close and a yes name the change shown (review, Minor 6).
	expect(view).toContain('onClose={() => void closeKeyChange(user, changesHere[user]?.change ?? "")}');
	expect(view).toContain("onVerify={() => safetyNumberRequest.set({ id: user, name: memberName(user) })}");
	expect(view).toContain("const askBeforeSend = () => askBeforeSending(conversation);");
	expect(sending).toMatch(
		/const changes = await keyChangesIn\(conversation\.id\);\s*const waiting = waitingForYes\(changes, Object\.keys\(changes\)\);/,
	);
	expect(sending).toContain(
		'await confirmKeyChanges(waiting.map((user) => ({ user, change: changes[user]?.change ?? "" })));',
	);
	expect(view).toContain("beforeSend={askBeforeSend}");
	expect(view).toMatch(/function dmRetry\(message: Message\) \{[^]*?if \(!\(await askBeforeSend\(\)\)\)/);
	expect(view).toMatch(/async function dmVoiceNote\(blob: Blob\) \{[^]*?if \(!\(await askBeforeSend\(\)\)\)/);
	// A no keeps the edit box and its text (review, Minor 8): Chat's saveEdit closes it only on a yes.
	expect(view).toMatch(
		/async function dmSaveEdit\(messageId: string, content: string\): Promise<boolean \| string> \{\s*if \(!\(await askBeforeSend\(\)\)\) return false;/,
	);
	expect(sending).toContain(
		'if (err instanceof CoreError && err.code === "key_changed") return heldFor(conversation, err.users ?? []);',
	);
});

// A verified contact's mark in their DM, among the conversation's actions (in the pane's bar, or the view's own
// header), as the core holds them now: the engine observes the members as the view opens the conversation
// (contacts.test.ts).
test("a DM with a verified contact wears its mark", () => {
	const view = source("ConversationView.svelte");
	expect(view).toMatch(/\{#if dmPartner && encryption\.contacts\.verified\[dmPartner\]\}\s*<VerifiedMark\b/);
	expect(view).toMatch(/openConversation\(conversation\.id\)/);
});

// T-M1: an edit the engine refuses (its group holds someone the conversation doesn't show, or it can't be made now) is
// said at its message, and its box keeps what was typed, as nothing was made of it. The view waits for the engine to
// take or refuse it, never for the API's answer, which the engine waits for on its own.
test("a refused edit is said at its message, its box keeping what was typed", () => {
	const view = source("ConversationView.svelte");
	expect(view).toMatch(
		/async function dmSaveEdit\(messageId: string, content: string\): Promise<boolean \| string> \{[^]*?try \{\s*await editEncrypted\(conversation\.id, messageId, content\);\s*return true;\s*\} catch \(error\) \{[^]*?return editRefusal\(error\);/,
	);
	expect(sending).toContain(
		'if (err instanceof CoreError && err.code === "other_members") return t("e2e_members_changed");',
	);
	expect(view).toMatch(/function editRefusal\(err: unknown\): string \{[^]*?return t\("e2e_edit_failed"\);\s*\}/);
	expect(en.e2e_edit_failed).toBe("Couldn't save your edit");
});

// #865: as a room's (PaneView.test.ts), a conversation's list keeps only the window its reader rests on.
test("a conversation's list keeps the window its reader rests on, which another view goes on from", () => {
	const view = source("ConversationView.svelte");
	expect(view).toContain("onWindow={windowConversation}");
	expect(view).toMatch(
		/function windowConversation\(from: string \| null, to: string \| null\) \{\s*const convId = conversation\?\.id;\s*if \(!convId \|\| !dmMessages\.cut\(convId, from, to\) \|\| !hasMoreBelow\) return;\s*keepJump\(convId, \{ hasMore, loadedBelowTo \}\);/,
	);
	// A jump's pages, the present, or the pages below reaching it take what it left away.
	expect(view.match(/callOffBelow\(\);\s*(\/\/[^\n]*\n\s*)?keepJump\(convId, null\);/g)).toHaveLength(2);
	expect(view).toMatch(/hasMoreBelow = fetched\.length >= 100;\s*if \(!hasMoreBelow\) keepJump\(convId, null\);/);
});
