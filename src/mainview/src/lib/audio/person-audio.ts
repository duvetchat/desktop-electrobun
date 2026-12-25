import type { PersonSound } from "$lib/voice-volume";

// Plays someone in voice as loud as the user wants them (#696): VoiceChat's <audio> of their stream, which holds their
// voice and the sound of the screen they share, under the output volume, the user's volume for them and their mute for
// them, and deafen. An element plays at full volume at most, so past it the Web Audio graph plays their tracks instead,
// amplified. Their speaking ring and mouth go on whichever plays, and while they're muted: VoiceChat meters the tracks.
//
// Both the elements and the graph play on the system's output: the app has no choice of output device. One would have to
// be given to the AudioContext too (its own setSinkId), or whoever plays past full volume would stay on the old device.

/** What one person's audio element does. */
export interface PersonMix {
	muted: boolean;
	/** The element's volume, from 0 to 1. */
	volume: number;
	/** How many times as loud as they send it the graph plays them; null while the element can by itself. */
	amplify: number | null;
}

/** How one person plays: their own volume over the output volume (from 0 to 1), silent while the user is deafened or has
 * them muted. */
export function mixOf(sound: PersonSound, output: number, deafened: boolean): PersonMix {
	const level = (output * sound.volume) / 100;
	const muted = deafened || sound.muted;
	return { muted, volume: Math.min(1, level), amplify: level > 1 && !muted ? level : null };
}

/** The limiter's threshold, in dB under full scale, and its ratio. */
const LIMIT = -1;
const LIMIT_RATIO = 20;
/** A DynamicsCompressor also raises all it plays by a makeup gain, the 0.6th power of what it takes off a full-scale
 * sound (Web Audio's definition), which would make everyone past 100% louder than asked. */
const MAKEUP = 10 ** ((-LIMIT * (1 - 1 / LIMIT_RATIO) * 0.6) / 20);
/** How fast a change of the gain settles, in seconds: a jump clicks. */
const GAIN_SETTLES = 0.02;

/** A stream's audio tracks played amplified, on the context's output. What would pass full scale, a loud voice at 200%,
 * is held under it by a limiter: past it the output clips, which distorts. */
function createAmplifier(context: AudioContext, level: number) {
	const gain = context.createGain();
	gain.gain.value = level;
	const limiter = context.createDynamicsCompressor();
	limiter.threshold.value = LIMIT;
	limiter.knee.value = 0;
	limiter.ratio.value = LIMIT_RATIO;
	limiter.attack.value = 0.003;
	limiter.release.value = 0.25;
	const output = context.createGain();
	output.gain.value = 1 / MAKEUP;
	gain.connect(limiter);
	limiter.connect(output);
	output.connect(context.destination);

	const sources = new Map<MediaStreamTrack, MediaStreamAudioSourceNode>();
	return {
		setLevel(next: number) {
			gain.gain.setTargetAtTime(next, context.currentTime, GAIN_SETTLES);
		},
		/** Plays these tracks, and no other: a source per track, as one of a whole stream takes a single track of it. */
		play(tracks: MediaStreamTrack[]) {
			for (const [track, source] of sources) {
				if (tracks.includes(track)) continue;
				source.disconnect();
				sources.delete(track);
			}
			for (const track of tracks) {
				if (sources.has(track)) continue;
				const source = context.createMediaStreamSource(new MediaStream([track]));
				source.connect(gain);
				sources.set(track, source);
			}
		},
		stop() {
			for (const source of sources.values()) source.disconnect();
			sources.clear();
			output.disconnect();
		},
	};
}

export interface PersonAudio {
	stream: MediaStream;
	sound: PersonSound;
	/** The output volume, from 0 to 1. */
	output: number;
	deafened: boolean;
	/** Voice's AudioContext, asked for only once someone plays past full volume. */
	context: () => AudioContext;
}

/**
 * An action: plays a person's stream through their <audio>, or amplified through the graph, as `audio` says. It sets the
 * element's properties, as Svelte's muted={…} may only set the attribute, which an element already playing ignores.
 */
export function playPerson(node: HTMLAudioElement, audio: PersonAudio) {
	let playing: MediaStream | null = null;
	let context: AudioContext | null = null;
	let amplifier: ReturnType<typeof createAmplifier> | null = null;

	/** Whether the graph plays them, `level` times as loud: not while the context doesn't run (the browser waits for a
	 * press, or closed it), nor when it can't take a track. */
	function amplify(level: number): boolean {
		try {
			if (!context) {
				context = audio.context();
				context.addEventListener("statechange", apply);
			}
			if (context.state !== "running") {
				if (context.state !== "closed") {
					context.resume().catch((err) => console.error("[Voice] Couldn't start the audio context:", err));
				}
				return false;
			}
			if (amplifier) amplifier.setLevel(level);
			else amplifier = createAmplifier(context, level);
			amplifier.play(audio.stream.getAudioTracks());
			return true;
		} catch (err) {
			console.error("[Voice] Couldn't play someone past full volume:", err);
			return false;
		}
	}

	function stopAmplifier() {
		amplifier?.stop();
		amplifier = null;
	}

	function apply() {
		const mix = mixOf(audio.sound, audio.output, audio.deafened);
		const amplified = mix.amplify !== null && amplify(mix.amplify);
		if (!amplified) stopAmplifier();
		// The element goes on under the graph, silent: Chromium hands a remote track's sound to the graph only while an
		// element plays it.
		node.muted = mix.muted || amplified;
		node.volume = mix.volume;
	}

	// A track that comes or goes in the same stream (a screen's sound, or one a renegotiation put in another's place): the
	// element follows its stream by itself, and the graph through these.
	function take(stream: MediaStream) {
		if (stream === playing) return;
		dropListeners();
		playing = stream;
		node.srcObject = stream;
		stream.addEventListener("addtrack", apply);
		stream.addEventListener("removetrack", apply);
	}

	function dropListeners() {
		playing?.removeEventListener("addtrack", apply);
		playing?.removeEventListener("removetrack", apply);
	}

	take(audio.stream);
	apply();
	return {
		update(next: PersonAudio) {
			audio = next;
			take(audio.stream);
			apply();
		},
		destroy() {
			dropListeners();
			context?.removeEventListener("statechange", apply);
			stopAmplifier();
		},
	};
}
