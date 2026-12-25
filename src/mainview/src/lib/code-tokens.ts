// How a file's code is highlighted (#695), in the worker of code-highlight.ts: Shiki's core with the grammars and the
// themes it's handed, so the worker's bundle has none of its own. What comes back is each line's text and colours, never
// HTML, so nothing a file holds is read as any.
import { createHighlighterCore, type GrammarState, type HighlighterCore, type ThemedToken } from "shiki/core";
import { createOnigurumaEngine } from "shiki/engine/oniguruma";
import type { CodeLang, grammarsOf } from "$lib/markdown";

/** The grammars of the languages a file's code is in, and the themes it's drawn in. */
export type Grammars = Awaited<ReturnType<typeof grammarsOf>>;

/** A line as it's drawn: each stretch of its text, with its colours in both themes as a style ("" for none). */
export type CodeLine = [text: string, style: string][];

/** Past this many characters a line shows plain: a minified file's one line would be tens of thousands of stretches. */
export const LINE_LIMIT = 5_000;

export const loadGrammars = ({ langs, dark, light }: Grammars): Promise<HighlighterCore> =>
	createHighlighterCore({ langs, themes: [dark, light], engine: createOnigurumaEngine(import("shiki/wasm")) });

const styleOf = ({ htmlStyle }: ThemedToken): string =>
	Object.entries(htmlStyle ?? {})
		.map(([name, value]) => `${name}:${value}`)
		.join(";");

/** Highlights a code's lines a part after another: each part is read on from where the one before it ended (inside a
 * comment, say), so the parts read as the whole does. */
export function codeReader(
	h: HighlighterCore,
	{ dark, light }: Grammars,
	lang: CodeLang,
	lineLimit = LINE_LIMIT,
): (part: string[]) => CodeLine[] {
	let grammarState: GrammarState | undefined;
	return (part) => {
		const read = h.codeToTokens(part.join("\n"), {
			lang,
			themes: { dark: dark.name, light: light.name },
			defaultColor: false,
			tokenizeMaxLineLength: lineLimit,
			grammarState,
		});
		grammarState = read.grammarState;
		return read.tokens.map((line) => line.map((token): CodeLine[number] => [token.content, styleOf(token)]));
	};
}
