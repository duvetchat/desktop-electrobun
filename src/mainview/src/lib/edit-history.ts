/** What a message's edit box held at one step of its undo history: its raw text, and what was selected in it. */
export interface EditStep {
	raw: string;
	start: number;
	end: number;
}

/** Typing within this many ms of the typing before it is one step to undo, as the message box's is (ChatInput.svelte). */
export const TYPING_JOINS_MS = 400;

/**
 * A message's edit box's own undo history (InlineMessageEditor.svelte), as the message box keeps one: what the box held
 * after each change, the newest last. The web view's history is the whole page's, and a box drawn again from its raw
 * text (a formatting key, a suggestion picked) leaves it behind, so the web view's Ctrl+Z after one undid the newest
 * edit it had, often the message box's, and took the caret there. Typing joins the step before when that was typing
 * too, less than TYPING_JOINS_MS before; a change of the box's own is always a step of its own.
 */
export class EditHistory {
	#steps: EditStep[];
	#at = 0;
	// When the newest step's typing came, while it is typing that more typing joins.
	#typedAt = -Infinity;

	constructor(first: EditStep) {
		this.#steps = [first];
	}

	/** Typing (or anything the web view itself put in the box): the text it left and the caret. */
	typed(step: EditStep, now: number) {
		const current = this.#steps[this.#at];
		// The same text, as a key that changed nothing leaves it: only where the caret is.
		if (current?.raw === step.raw) {
			this.#steps[this.#at] = step;
			return;
		}
		if (this.#at === this.#steps.length - 1 && now - this.#typedAt < TYPING_JOINS_MS) this.#steps[this.#at] = step;
		else this.#push(step);
		this.#typedAt = now;
	}

	/** A change the box made itself, a step of its own: `before` is the box as it was right before it, what was
	 * selected included, which undoing it gives back. */
	changed(before: EditStep, after: EditStep) {
		this.#steps[this.#at] = before;
		this.#push(after);
		this.#typedAt = -Infinity;
	}

	/** The step before, to put back; null at the history's start. */
	undo(): EditStep | null {
		if (this.#at === 0) return null;
		this.#at--;
		this.#typedAt = -Infinity;
		return this.#steps[this.#at] ?? null;
	}

	/** The step an undo left, to put back again; null when nothing was undone since the last change. */
	redo(): EditStep | null {
		if (this.#at >= this.#steps.length - 1) return null;
		this.#at++;
		this.#typedAt = -Infinity;
		return this.#steps[this.#at] ?? null;
	}

	// A new step: what an undo left beyond the current one is gone, as in any editor.
	#push(step: EditStep) {
		this.#steps = [...this.#steps.slice(0, this.#at + 1), step];
		this.#at = this.#steps.length - 1;
	}
}
