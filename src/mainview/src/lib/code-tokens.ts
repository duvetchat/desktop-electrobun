// How code is highlighted, in the worker of code-worker.ts: Shiki's core with the grammars and the themes it's handed, so
// the worker's bundle has none of its own. What comes back is each line's text and colours, never HTML, so nothing a code
// holds is read as any.
import {
	createHighlighterCore,
	type GrammarState,
	type HighlighterCore,
	type LanguageRegistration,
	type ThemedToken,
	type ThemeRegistrationAny,
} from "shiki/core";
import { createOnigurumaEngine } from "shiki/engine/oniguruma";
import type { CodeLang } from "$lib/markdown";

/** The grammars of the languages a code is in, and the two themes it's drawn in, each with its name. */
export interface Grammars {
	langs: LanguageRegistration[];
	dark: ThemeRegistrationAny;
	light: ThemeRegistrationAny;
}

/** A line as it's drawn: each stretch of its text, with its colours in both themes as a style ("" for none). */
export type CodeLine = [text: string, style: string][];

/** Past this many characters a line shows plain: a minified file's one line would be tens of thousands of stretches. */
const LINE_LIMIT = 5_000;

/** A highlighter with no language and no theme yet. */
export const makeHighlighter = (): Promise<HighlighterCore> =>
	createHighlighterCore({ engine: createOnigurumaEngine(import("shiki/wasm")) });

const styleOf = ({ htmlStyle }: ThemedToken): string =>
	Object.entries(htmlStyle ?? {})
		.map(([name, value]) => `${name}:${value}`)
		.join(";");

/** Highlights a code's lines a part after another: each part is read on from where the one before it ended (inside a
 * comment, say), so the parts read as the whole does. */
export function codeReader(
	h: HighlighterCore,
	themes: { dark: string; light: string },
	lang: CodeLang,
): (part: string[]) => CodeLine[] {
	let grammarState: GrammarState | undefined;
	return (part) => {
		const read = h.codeToTokens(part.join("\n"), {
			lang,
			themes,
			defaultColor: false,
			tokenizeMaxLineLength: LINE_LIMIT,
			grammarState,
		});
		grammarState = read.grammarState;
		return read.tokens.map((line) => line.map((token): CodeLine[number] => [token.content, styleOf(token)]));
	};
}
