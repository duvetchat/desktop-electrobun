// The code blocks of the texts renderMarkdown draws, highlighted off the page's thread (code-worker.ts). A block shows
// plain at once, and what drew it draws it again once its colours are in. One the worker couldn't read in its time stays
// plain, and isn't asked for again.
import { createSubscriber } from "svelte/reactivity";
import { CodeWorker, type HighlightEnd } from "$lib/code-worker";
import type { CodeLine, Grammars } from "$lib/code-tokens";
import type { CodeLang } from "$lib/markdown";

/** How many blocks of a language may be given up before the language shows plain, until the app starts again. */
const GIVEN_UP_MOST = 3;
/** Blocks highlighted this close together are drawn together, as a message, which can hold hundreds, is drawn whole. */
const DRAW_MS = 50;
/** With nothing to highlight for this long, the worker goes, with its memory; the next block starts another. */
const IDLE_MS = 60_000;
/** The most kept of the blocks highlighted, in characters of their code and HTML: past it, the ones drawn longest ago go. */
const KEPT_CHARS = 8_000_000;

interface Block {
	key: string;
	lang: CodeLang;
	/** Its lines, as they're drawn. */
	lines: string[];
	/** Each line's HTML once it's highlighted: null while it's plain, for now or for good. */
	html: string[] | null;
	size: number;
	/** Whether it's to be highlighted yet. */
	waiting: boolean;
	/** Has what draws it now draw it again once it's highlighted (redraw). */
	watch: () => void;
	redraw?: () => void;
}

export class CodeBlocks {
	readonly #worker = new CodeWorker();
	// The blocks drawn, the last drawn last, and those of them to highlight.
	readonly #blocks = new Map<string, Block>();
	readonly #queue: Block[] = [];
	// Those highlighted since the last draw.
	readonly #read = new Set<Block>();
	readonly #givenUp = new Map<CodeLang, number>();
	#kept = 0;
	#reading = false;
	#idle: ReturnType<typeof setTimeout> | undefined;
	// Whether a worker can't start here: every block stays plain.
	#off = false;
	// Counts the themes, as a block read in the one before is read again.
	#theme = 0;

	/** With what loads a language's grammars and the themes, and what draws a stretch of code in its style, as HTML. */
	constructor(
		readonly grammarsOf: (langs: CodeLang[]) => Promise<Grammars>,
		readonly draw: (text: string, style: string) => string,
	) {}

	/** Each line's HTML of a block highlighted, or null while it shows plain: what asked draws again once it's highlighted. */
	html(lang: CodeLang, lines: string[]): string[] | null {
		const key = `${lang}\n${lines.join("\n")}`;
		const block = this.#blocks.get(key) ?? this.#ask(key, lang, lines);
		if (!block) return null;
		this.#blocks.delete(key);
		this.#blocks.set(key, block);
		if (!block.html) block.watch();
		return block.html;
	}

	/** Code is drawn in another theme from now on: what was highlighted goes. */
	themeChanged() {
		this.#theme++;
		for (const [key, block] of this.#blocks) if (block.html) this.#blocks.delete(key);
		this.#kept = 0;
	}

	#ask(key: string, lang: CodeLang, lines: string[]): Block | null {
		if (this.#off || this.#plain(lang)) return null;
		const block: Block = {
			...{ key, lang, lines, html: null, size: key.length, waiting: false },
			watch: createSubscriber((update) => {
				block.redraw = update;
				return () => {
					block.redraw = undefined;
					// Nothing draws it any more, and it's still waiting: it's asked for when it's drawn again.
					if (block.waiting) this.#drop(block);
				};
			}),
		};
		this.#wait(block);
		void this.#readAll();
		return block;
	}

	#wait(block: Block) {
		block.waiting = true;
		this.#queue.push(block);
	}

	#drop(block: Block) {
		block.waiting = false;
		this.#blocks.delete(block.key);
	}

	// Whether a language shows plain by now.
	#plain(lang: CodeLang): boolean {
		return (this.#givenUp.get(lang) ?? 0) >= GIVEN_UP_MOST;
	}

	// One block after another, the last asked for first, as a list opens at its end.
	async #readAll() {
		if (this.#reading) return;
		this.#reading = true;
		clearTimeout(this.#idle);
		// Once everything drawn with the first one has asked for its own.
		await Promise.resolve();
		for (let block = this.#queue.pop(); block; block = this.#queue.pop()) {
			if (!block.waiting) continue;
			if (this.#off || this.#plain(block.lang)) {
				this.#drop(block);
				continue;
			}
			block.waiting = false;
			await this.#highlight(block);
		}
		this.#reading = false;
		this.#idle = setTimeout(() => this.#worker.end(), IDLE_MS);
	}

	async #highlight(block: Block) {
		const theme = this.#theme;
		const { lang, lines } = block;
		let html: string[] | null = null;
		let end: HighlightEnd = "stopped";
		try {
			const grammars = await this.grammarsOf([lang]);
			end = await this.#worker.read({ grammars, blocks: [{ lang, parts: [lines] }] }, (read) => {
				html = lines.map((text, i) => this.#lineHtml(text, read.lines[i]));
			});
		} catch (err) {
			console.error(`[Shiki] Couldn't highlight ${lang}:`, err);
		}
		if (end === "no-worker") this.#off = true;
		else if (end !== "done" || !html) this.#givenUp.set(lang, (this.#givenUp.get(lang) ?? 0) + 1);
		else if (theme !== this.#theme) this.#wait(block);
		else this.#keep(block, html);
	}

	// The same text as the plain line's, or the plain line, so that its colours never change a block's size.
	#lineHtml(text: string, line: CodeLine = []): string {
		if (line.map(([stretch]) => stretch).join("") !== text) return this.draw(text, "");
		return line.map(([stretch, style]) => this.draw(stretch, style)).join("");
	}

	#keep(block: Block, html: string[]) {
		block.html = html;
		for (const line of html) block.size += line.length;
		this.#kept += block.size;
		for (const [key, old] of this.#blocks) {
			if (this.#kept <= KEPT_CHARS) break;
			if (!old.html || old === block) continue;
			this.#blocks.delete(key);
			this.#kept -= old.size;
		}
		if (this.#read.size === 0) setTimeout(() => this.#drawAll(), DRAW_MS);
		this.#read.add(block);
	}

	#drawAll() {
		for (const block of this.#read) block.redraw?.();
		this.#read.clear();
	}
}
