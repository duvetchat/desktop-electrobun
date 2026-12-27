// Code is highlighted off the page's thread: this asks the worker that does it (code-highlight-worker.ts), for the chat's
// code blocks (code-blocks.ts) and a text file's preview (code-highlight.ts), and ends one that takes longer than it may
// over a part of a code.
import type { HighlightAnswer, HighlightRequest } from "$lib/code-highlight-worker";
import type { CodeLine, Grammars } from "$lib/code-tokens";
import type { CodeLang } from "$lib/markdown";

/** How long the worker may take over a part, once it has the code's languages. */
const PART_MS = 3_000;
/** How much longer it's waited for then: an answer that came while the page was busy, or asleep, is taken first. */
const LAST_CALL_MS = 100;

/** How a request ended: every part was answered; the worker failed or took too long, and was ended; or none can start. */
export type HighlightEnd = "done" | "stopped" | "no-worker";

/** Blocks of code to highlight, each in parts of whole lines, with the grammars of their languages. */
export interface CodeToRead {
	grammars: Grammars;
	blocks: { lang: CodeLang; parts: string[][] }[];
}

/** The worker, started by the first request, and by the next one after it ended. It keeps the languages it was handed. */
export class CodeWorker {
	#worker: Worker | null = null;
	#handed = new Set<object>();
	// Whether it ever answered: one that can't start only fails.
	#answered = false;
	#timer: ReturnType<typeof setTimeout> | undefined;
	#settle: ((end: HighlightEnd) => void) | null = null;

	/** Highlights code, one request at a time, handing over each part as it's read. */
	read(
		{ grammars: { langs, dark, light }, blocks }: CodeToRead,
		draw: (answer: PartRead) => void,
	): Promise<HighlightEnd> {
		return new Promise((resolve) => {
			this.#settle = resolve;
			let worker: Worker;
			try {
				worker = this.#worker ??= new Worker(new URL("./code-highlight-worker.ts", import.meta.url), {
					type: "module",
				});
			} catch {
				this.end("no-worker");
				return;
			}
			worker.onerror = () => this.end(this.#answered ? "stopped" : "no-worker");
			worker.onmessage = ({ data }: MessageEvent<HighlightAnswer>) => {
				this.#answered = true;
				clearTimeout(this.#timer);
				if (data === "failed") return this.end();
				if (data === "done") return this.#ended("done");
				this.#timer = setTimeout(() => {
					this.#timer = setTimeout(() => this.end(), LAST_CALL_MS);
				}, PART_MS);
				if (data !== "ready") draw(data);
			};
			const unhanded = <T extends object>(all: T[]) => all.filter((one) => !this.#handed.has(one));
			const request: HighlightRequest = {
				...{ langs: unhanded(langs), themes: unhanded([dark, light]) },
				...{ dark: dark.name ?? "", light: light.name ?? "", blocks },
			};
			for (const one of [...langs, dark, light]) this.#handed.add(one);
			worker.postMessage(request);
		});
	}

	/** Ends the worker, and what it was asked for. */
	end(end: HighlightEnd = "stopped") {
		clearTimeout(this.#timer);
		this.#worker?.terminate();
		this.#worker = null;
		this.#handed.clear();
		this.#answered = false;
		this.#ended(end);
	}

	#ended(end: HighlightEnd) {
		this.#settle?.(end);
		this.#settle = null;
	}
}

/** A part of a block, its lines highlighted. */
export interface PartRead {
	block: number;
	part: number;
	lines: CodeLine[];
}
