// Highlights code off the page's thread, for what asks through code-worker.ts, which ends it when a part takes longer than
// it may. It says so once it has a request's languages, then answers each part as it's read, and that it's done.
import { codeReader, makeHighlighter, type Grammars } from "./code-tokens";
import type { CodeToRead, PartRead } from "./code-worker";

/** What the page asks for: the code of each block, in parts of whole lines, its colours those of the themes named. */
export interface HighlightRequest {
	/** The grammars and the themes this worker wasn't handed before. */
	langs: Grammars["langs"];
	themes: Grammars["dark"][];
	dark: string;
	light: string;
	blocks: CodeToRead["blocks"];
}

/** What the worker answers: that it starts, each part of a block, then that it's done; or that it couldn't. */
export type HighlightAnswer = "ready" | "done" | "failed" | PartRead;

const answer = (message: HighlightAnswer) => self.postMessage(message);

let highlighter: ReturnType<typeof makeHighlighter> | null = null;

async function read({ langs, themes, dark, light, blocks }: HighlightRequest) {
	const h = await (highlighter ??= makeHighlighter());
	await Promise.all([h.loadTheme(...themes), h.loadLanguage(...langs)]);
	answer("ready");
	for (const [block, { lang, parts }] of blocks.entries()) {
		const next = codeReader(h, { dark, light }, lang);
		for (const [part, lines] of parts.entries()) answer({ block, part, lines: next(lines) });
	}
	answer("done");
}

self.addEventListener("message", ({ data }: MessageEvent<HighlightRequest>) => {
	read(data).catch((err) => {
		console.error("[Shiki] Couldn't highlight code:", err);
		answer("failed");
	});
});
