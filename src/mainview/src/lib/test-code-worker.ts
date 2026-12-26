import type { HighlightAnswer, HighlightRequest } from "$lib/code-highlight-worker";

/** The page's Worker, for the tests of what code-worker.ts asks one: it keeps what it's asked, and answers what it's told. */
export class FakeWorker {
	/** Those started, in order. */
	static made: FakeWorker[] = [];
	asked: HighlightRequest[] = [];
	ended = false;
	onmessage: ((e: { data: HighlightAnswer }) => void) | null = null;
	onerror: (() => void) | null = null;

	constructor() {
		FakeWorker.made.push(this);
	}
	postMessage(request: HighlightRequest) {
		this.asked.push(request);
	}
	terminate() {
		this.ended = true;
	}
	/** One that was ended says nothing. */
	answer(...answers: HighlightAnswer[]) {
		for (const data of answers) if (!this.ended) this.onmessage?.({ data });
	}
}

/** Waits for what's on its way without a timer: grammars, a redraw. */
export async function settled() {
	for (let i = 0; i < 50; i++) await Promise.resolve();
}
