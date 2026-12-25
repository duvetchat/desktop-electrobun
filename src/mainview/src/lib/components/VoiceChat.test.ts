import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const voiceChat = readFileSync(join(import.meta.dir, "VoiceChat.svelte"), "utf8");

// How voice's failures reach the user. VoiceChat carries the connection, mounted hidden: without one of these, it fails or
// leaves with nothing on screen.
// #207: it joined with the user unmuted, so the others saw an unmuted member who sent nothing, and the controls offered
// Mute; unmuting never asked for the microphone again.
test("a microphone that can't open says so, and voice joins to listen, muted: unmuting asks for it again", () => {
	expect(voiceChat).toMatch(
		/await acquireMic\(\);\s*\} catch \(e\) \{[^}]*if \(!isDestroyed\) \{\s*isMuted\.set\(true\);\s*askForMicWith\(askForMicAgain\);\s*toast\(t\("call_mic_listening_only"\), "error"\);\s*\}/,
	);
	// One that fails once SpeakInVoice comes is asked for again too.
	expect(voiceChat).toMatch(
		/toast\(t\("call_mic_failed"\), "error"\);\s*if \(!isDestroyed\) askForMicWith\(askForMicAgain\);/,
	);
	// Asked for again and open, it's metered, and sent once the unmute takes the mute off; voice left, nothing asks.
	expect(voiceChat).toMatch(
		/async function askForMicAgain\(\): Promise<boolean> \{\s*if \(localAudioStream\) return true;\s*try \{\s*await acquireMic\(\);\s*\} catch \(err\) \{[^}]*return false;\s*\}\s*if \(isDestroyed \|\| !localAudioStream\) return false;\s*askForMicWith\(null\);\s*startLocalLevelMeter\(\);\s*return true;\s*\}/,
	);
	expect(voiceChat).toMatch(/isDestroyed = true;\s*askForMicWith\(null\);/);
	expect(voiceChat).toMatch(/const shouldSend = !\$isMuted && !\$isDeafened;\s*if \(audioSender\) \{/);
	// One that's still asked for when the user left says nothing.
	expect(voiceChat).toMatch(
		/if \(isDestroyed\) return;\s*activeVoiceRoomId\.set\(channelId\);\s*joining = true;\s*joinVoice\(\);/,
	);
});

// #370: a call placed as a video call turns the camera on as its voice joins, as the camera button does: a camera that
// can't open (refused, missing, busy) says why, and the call goes on without it.
// A moderator's move (VOICE_MOVE, #672) brings the camera along the same way.
test("a video call's voice, or a moved one with the camera on, turns it on as it joins, through the camera's own start", () => {
	expect(voiceChat).toMatch(
		/joining = true;\s*joinVoice\(\);\s*(?:\/\/[^\n]*\n\s*)*if \(takeVideoCall\(channelId\) \|\| cameraBack\) queueCamera\(startCamera\);/,
	);
	expect(voiceChat).toMatch(
		/stream = await openCamera\(\$selectedCameraId\);\s*\} catch \(err\) \{\s*console\.error\("\[Voice\] Couldn't open the camera:", err\);\s*toast\(cameraErrorMessage\(err\), "error"\);\s*return;\s*\}/,
	);
});

// #672's review: a VoiceChat destroyed while its mic opens (a Leave, a move back) never joins, so the camera a move
// brought it is taken as it mounts, before the mic's wait, or a later join of that room with the camera off turned it on.
test("a moved voice's camera is taken as the voice mounts, before the mic's wait, and used once it joins", () => {
	const mount = voiceChat.slice(voiceChat.indexOf("onMount(async () => {"), voiceChat.indexOf("onDestroy(() => {"));
	const taken = mount.indexOf("const cameraBack = takeCameraAfterMove(ownRoomId);");
	expect(taken).toBeGreaterThan(-1);
	expect(taken).toBeLessThan(mount.indexOf("await "));
	expect(mount.match(/takeCameraAfterMove\(/g)).toHaveLength(1);
	expect(mount).toMatch(
		/if \(isDestroyed\) return;[\s\S]*if \(takeVideoCall\(channelId\) \|\| cameraBack\) queueCamera/,
	);
});

// #672: nobody hears the user while a moderator holds their mute, so their own ring and face stay still, as while they're
// muted themselves.
test("the user's own meter stays still while they're muted, by themselves or by a moderator", () => {
	expect(voiceChat).toContain("showLevel(myUserId, $isMuted || $serverVoice.muted ? 0 : averageLevel(dataArray));");
});

test("a connection that fails with the gateway up says so, and leaves", () => {
	expect(voiceChat).toMatch(
		/if \(gatewayConnection\(\) !== null\) \{\s*toast\(t\("call_connection_lost"\), "error"\);\s*leaveVoice\(\);\s*\} else wantFreshSession\(\);/,
	);
});

test("voice left because the gateway was silent for long says so", () => {
	expect(voiceChat).toMatch(
		/data\.silent_ms > REJOIN_WINDOW_MS\) \{\s*toast\(t\("call_left_voice_silent"\), "error"\);\s*leaveVoice\(\);/,
	);
});

test("a join that can't start says so, and leaves: not one a newer join replaced", () => {
	expect(voiceChat).toMatch(
		/const attempt = connectWebRTC\(\);\s*const generation = webrtcGeneration;\s*attempt\.catch\(\(err\) => \{[^}]*if \(generation !== webrtcGeneration \|\| isDestroyed\) return;\s*toast\(t\("call_connect_failed"\), "error"\);\s*leaveVoice\(\);/,
	);
	expect(voiceChat.match(/connectWebRTC\(\)/g)).toHaveLength(2);
});

test("the notices that were there stay: a join unanswered, and a mic that fails once SpeakInVoice comes", () => {
	expect(voiceChat).toMatch(/toast\(t\("call_connect_failed"\), "error"\);\s*leaveVoice\(\);\s*\}, JOIN_TIMEOUT_MS\)/);
	expect(voiceChat).toContain(`toast(t("call_mic_failed"), "error");`);
});

// #324: every frame in voice, each user's level made a new set of who speaks and a new amplitudes object, even when
// nothing they show changed (a user who doesn't speak).
test("a user's level changes the stores only when what they show changes", () => {
	const showLevel = voiceChat.slice(
		voiceChat.indexOf("function showLevel"),
		voiceChat.indexOf("function averageLevel"),
	);
	expect(showLevel).toMatch(/if \(get\(speakingUsers\)\.has\(userId\) !== speaking\)/);
	expect(showLevel).toMatch(/if \(get\(userAmplitudes\)\[userId\] !== amplitude\)/);
});

// #696: a volume and a mute of the user's own for each person, over the output volume and deafen (lib/audio/person-audio.ts
// has how). Their ring and face go on while they're muted for the user, as the meter reads their track, not the player.
test("each person plays by the user's sound for them, the output volume and deafen, and is metered from their track", () => {
	const player = /\{#each Object\.entries\(remoteAudioStreams\)[\s\S]*?\{\/each\}/.exec(voiceChat)?.[0] ?? "";
	expect(player).toMatch(
		/<audio\s+use:playPerson=\{\{\s*stream,\s*sound: personSound\(\$personSounds, id\),\s*output: \$voiceOutputVolume,\s*deafened: \$isDeafened,\s*context: ensureAudioContext,\s*\}\}\s+autoplay/,
	);
	// Nothing else sets what the element plays at: the action would undo it, or it the action's.
	expect(player.match(/use:/g)).toHaveLength(1);
	expect(player).not.toMatch(/\b(muted|volume)=/);
	expect(voiceChat).toContain("ctx.createMediaStreamSource(new MediaStream([track]))");
});
