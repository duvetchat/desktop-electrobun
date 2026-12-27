/* oxlint-disable typescript/no-unsafe-type-assertion -- the fakes have the browser's parts the action uses alone. */
import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { mixOf, playPerson, type PersonAudio } from "./person-audio";

const AS_SENT = { volume: 100, muted: false };
const LOUD = { volume: 200, muted: false };

describe("how one person plays", () => {
	test("their volume goes over the output volume, by the element alone up to full volume", () => {
		expect(mixOf(AS_SENT, 1, false)).toEqual({ muted: false, volume: 1, amplify: null });
		expect(mixOf(AS_SENT, 0.4, false)).toEqual({ muted: false, volume: 0.4, amplify: null });
		expect(mixOf({ volume: 50, muted: false }, 0.5, false)).toEqual({ muted: false, volume: 0.25, amplify: null });
		expect(mixOf({ volume: 0, muted: false }, 1, false)).toEqual({ muted: false, volume: 0, amplify: null });
		// Twice as loud over half the output volume is what they send.
		expect(mixOf(LOUD, 0.5, false)).toEqual({ muted: false, volume: 1, amplify: null });
	});

	test("past full volume it's amplified, and the element's own volume stays one it takes", () => {
		expect(mixOf(LOUD, 1, false)).toEqual({ muted: false, volume: 1, amplify: 2 });
		expect(mixOf({ volume: 150, muted: false }, 0.8, false).amplify).toBeCloseTo(1.2);
	});

	test("deafened, or muted by the user, they're silent, and nothing is amplified", () => {
		expect(mixOf(LOUD, 1, true)).toEqual({ muted: true, volume: 1, amplify: null });
		expect(mixOf({ volume: 200, muted: true }, 1, false)).toEqual({ muted: true, volume: 1, amplify: null });
		expect(mixOf({ volume: 30, muted: true }, 1, false)).toEqual({ muted: true, volume: 0.3, amplify: null });
	});
});

// The browser's parts the action uses, as a stream, an element and a context that note what they're given.
type Track = { kind: "audio"; id: string };
class FakeStream extends EventTarget {
	tracks: Track[];
	constructor(tracks: Track[]) {
		super();
		this.tracks = [...tracks];
	}
	getAudioTracks = () => this.tracks;
	add(track: Track) {
		this.tracks = [...this.tracks, track];
		this.dispatchEvent(new Event("addtrack"));
	}
	remove(track: Track) {
		this.tracks = this.tracks.filter((t) => t !== track);
		this.dispatchEvent(new Event("removetrack"));
	}
}
const param = (value = 0) => ({
	value,
	setTargetAtTime(next: number) {
		this.value = next;
	},
});
class FakeNode {
	to = new Set<FakeNode>();
	gain = param(1);
	threshold = param();
	knee = param();
	ratio = param();
	attack = param();
	release = param();
	constructor(readonly track: Track | null = null) {}
	connect(node: FakeNode) {
		this.to.add(node);
	}
	disconnect() {
		this.to.clear();
	}
}
class FakeContext extends EventTarget {
	state: AudioContextState | "interrupted" = "running";
	currentTime = 0;
	destination = new FakeNode();
	nodes: FakeNode[] = [];
	sources: FakeNode[] = [];
	resumed = 0;
	refuses = false;
	#made(node: FakeNode) {
		this.nodes.push(node);
		return node;
	}
	createGain = () => this.#made(new FakeNode());
	createDynamicsCompressor = () => this.#made(new FakeNode());
	createMediaStreamSource = (stream: FakeStream) => {
		if (this.refuses) throw new DOMException("no", "NotSupportedError");
		const [track] = stream.getAudioTracks();
		const source = new FakeNode(track);
		this.sources.push(source);
		return source;
	};
	resume = () => {
		this.resumed++;
		return Promise.resolve();
	};
	become(state: FakeContext["state"]) {
		this.state = state;
		this.dispatchEvent(new Event("statechange"));
	}
	/** The tracks whose sound reaches the output, and how many times as loud it goes in. */
	get playing() {
		const reaches = (node: FakeNode): boolean =>
			node === this.destination || [...node.to].some((next) => reaches(next));
		return this.sources
			.filter(reaches)
			.map((source) => ({ id: source.track?.id, level: [...source.to][0]?.gain.value }));
	}
}

const voice: Track = { kind: "audio", id: "voice" };
const tab: Track = { kind: "audio", id: "tab" };
let context = new FakeContext();
const realMediaStream = globalThis.MediaStream;
let asked = 0;

beforeEach(() => {
	Object.assign(globalThis, { MediaStream: FakeStream });
	context = new FakeContext();
	asked = 0;
});
afterEach(() => {
	Object.assign(globalThis, { MediaStream: realMediaStream });
});

const audioOf = (stream: FakeStream, change: Partial<PersonAudio> = {}): PersonAudio => ({
	stream: stream as unknown as MediaStream,
	sound: AS_SENT,
	output: 1,
	deafened: false,
	context: () => {
		asked++;
		return context as unknown as AudioContext;
	},
	...change,
});
const element = () => ({ srcObject: null, muted: false, volume: 1 }) as unknown as HTMLAudioElement;

describe("the element and the graph", () => {
	test("up to full volume the element plays, at once as anything changes, and no context is asked for", () => {
		const stream = new FakeStream([voice]);
		const node = element();
		const action = playPerson(node, audioOf(stream, { output: 0.5 }));
		expect(node.srcObject as unknown).toBe(stream);
		expect([node.muted, node.volume]).toEqual([false, 0.5]);
		action.update(audioOf(stream, { output: 0.5, sound: { volume: 40, muted: false } }));
		expect([node.muted, node.volume]).toEqual([false, 0.2]);
		action.update(audioOf(stream, { sound: { volume: 40, muted: true } }));
		expect(node.muted).toBe(true);
		action.update(audioOf(stream, { deafened: true }));
		expect(node.muted).toBe(true);
		action.update(audioOf(stream));
		expect([node.muted, node.volume]).toEqual([false, 1]);
		expect(asked).toBe(0);
	});

	test("someone the user turned up before they joined plays amplified from the start, the element silent under it", () => {
		const node = element();
		playPerson(node, audioOf(new FakeStream([voice]), { sound: LOUD }));
		expect(context.playing).toEqual([{ id: "voice", level: 2 }]);
		// Never both: they'd play twice.
		expect(node.muted).toBe(true);
	});

	test("the voice and a shared screen's sound both play amplified, one that comes later too, and one that goes stops", () => {
		const stream = new FakeStream([voice]);
		playPerson(element(), audioOf(stream, { sound: LOUD }));
		stream.add(tab);
		expect(context.playing.map((track) => track.id)).toEqual(["voice", "tab"]);
		// A renegotiation that puts another track in the voice's place.
		const again: Track = { kind: "audio", id: "voice-2" };
		stream.remove(voice);
		stream.add(again);
		expect(context.playing).toEqual([
			{ id: "tab", level: 2 },
			{ id: "voice-2", level: 2 },
		]);
	});

	test("a new stream, a rejoin's, takes the place of the old one, whose tracks play no more", () => {
		const before = new FakeStream([voice]);
		const node = element();
		const action = playPerson(node, audioOf(before, { sound: LOUD }));
		const rejoined = new FakeStream([tab]);
		action.update(audioOf(rejoined, { sound: LOUD }));
		expect(node.srcObject as unknown).toBe(rejoined);
		expect(context.playing.map((track) => track.id)).toEqual(["tab"]);
		before.add({ kind: "audio", id: "late" });
		expect(context.playing.map((track) => track.id)).toEqual(["tab"]);
	});

	test("the level follows the volumes on the same graph, and goes back to the element at full volume and under", () => {
		const stream = new FakeStream([voice]);
		const node = element();
		const action = playPerson(node, audioOf(stream, { sound: LOUD }));
		action.update(audioOf(stream, { sound: LOUD, output: 0.75 }));
		expect(context.playing).toEqual([{ id: "voice", level: 1.5 }]);
		expect(context.sources).toHaveLength(1);
		action.update(audioOf(stream, { sound: LOUD, output: 0.25 }));
		expect(context.playing).toEqual([]);
		expect([node.muted, node.volume]).toEqual([false, 0.5]);
	});

	test("deafen and Mute for me silence the graph too, and it's back as they end", () => {
		const stream = new FakeStream([voice]);
		const node = element();
		const action = playPerson(node, audioOf(stream, { sound: LOUD }));
		for (const silent of [{ sound: LOUD, deafened: true }, { sound: { volume: 200, muted: true } }]) {
			action.update(audioOf(stream, silent));
			expect(context.playing).toEqual([]);
			expect(node.muted).toBe(true);
			action.update(audioOf(stream, { sound: LOUD }));
			expect(context.playing).toEqual([{ id: "voice", level: 2 }]);
		}
	});

	test("a limiter holds what's amplified under full scale, and gives back its own makeup gain", () => {
		playPerson(element(), audioOf(new FakeStream([voice]), { sound: LOUD }));
		const [gain, limiter, output] = context.nodes;
		expect([...gain!.to]).toEqual([limiter!]);
		expect([...limiter!.to]).toEqual([output!]);
		expect([...output!.to]).toEqual([context.destination]);
		expect(limiter!.threshold.value).toBeLessThan(0);
		expect(limiter!.ratio.value).toBe(20);
		// -1 dB at 20 to 1 takes 0.95 dB off a full-scale sound; the compressor gives 0.6 of that back.
		expect(output!.gain.value).toBeCloseTo(10 ** (-0.57 / 20), 5);
	});

	test("while the context doesn't run, the element plays at full volume; it's asked to run, and takes over once it does", () => {
		const node = element();
		context.state = "suspended";
		playPerson(node, audioOf(new FakeStream([voice]), { sound: LOUD }));
		expect([node.muted, node.volume]).toEqual([false, 1]);
		expect(context.resumed).toBe(1);
		context.become("running");
		expect(context.playing).toEqual([{ id: "voice", level: 2 }]);
		expect(node.muted).toBe(true);
		context.become("suspended");
		expect([node.muted, node.volume]).toEqual([false, 1]);
		expect(context.playing).toEqual([]);
	});

	test("a context voice closed isn't asked to run again", () => {
		const node = element();
		context.state = "closed";
		playPerson(node, audioOf(new FakeStream([voice]), { sound: LOUD }));
		expect(context.resumed).toBe(0);
		expect(node.muted).toBe(false);
	});

	test("a browser that can't take the track leaves them heard, at full volume, and says why", () => {
		const said = spyOn(console, "error").mockImplementation(() => {});
		try {
			const node = element();
			context.refuses = true;
			playPerson(node, audioOf(new FakeStream([voice]), { sound: LOUD }));
			expect([node.muted, node.volume]).toEqual([false, 1]);
			expect(context.playing).toEqual([]);
			expect(said).toHaveBeenCalledTimes(1);
		} finally {
			said.mockRestore();
		}
	});

	test("once they left, nothing of theirs plays, whatever comes to their stream or the context", () => {
		const stream = new FakeStream([voice]);
		const action = playPerson(element(), audioOf(stream, { sound: LOUD }));
		action.destroy();
		expect(context.playing).toEqual([]);
		stream.add(tab);
		context.become("running");
		expect(context.playing).toEqual([]);
	});
});
