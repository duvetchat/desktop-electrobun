// Highlights a file's code off the page's thread, for its preview alone, which ends it as it closes (code-highlight.ts):
// one regular expression of a grammar can take minutes over a line written for it, and nothing stops one but its thread's
// end. It says so once it can start, then answers each part as it's read.
import { codeReader, loadGrammars, type CodeLine, type Grammars } from "./code-tokens";
import type { CodeLang } from "./markdown";

/** What the page asks for: the code of each block, in parts of whole lines. */
export interface HighlightRequest {
	grammars: Grammars;
	blocks: { lang: CodeLang; parts: string[][] }[];
}

/** What the worker answers: that it starts or couldn't, then each part of a block, its lines highlighted. */
export type HighlightAnswer = "ready" | "failed" | { block: number; part: number; lines: CodeLine[] };

const answer = (message: HighlightAnswer) => self.postMessage(message);

self.addEventListener("message", async ({ data: { grammars, blocks } }: MessageEvent<HighlightRequest>) => {
	try {
		const h = await loadGrammars(grammars);
		answer("ready");
		for (const [block, { lang, parts }] of blocks.entries()) {
			const read = codeReader(h, grammars, lang);
			for (const [part, lines] of parts.entries()) answer({ block, part, lines: read(lines) });
		}
	} catch (err) {
		console.error("[Shiki] Couldn't highlight a file:", err);
		answer("failed");
	}
	self.close();
});
