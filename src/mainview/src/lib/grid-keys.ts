/** The arrows in a grid of buttons (the emoji, sticker and GIF pickers): where the focus goes. */

/** The cell to focus from the cell at `at`, among `count` cells laid `columns` to a row; null for another key, and for
 * an arrow that would leave the grid (the key is then the browser's: Tab still leaves as it does). */
export function gridStep(count: number, at: number, columns: number, key: string): number | null {
	if (count === 0 || at < 0 || columns < 1) return null;
	const to =
		key === "ArrowRight"
			? at + 1
			: key === "ArrowLeft"
				? at - 1
				: key === "ArrowDown"
					? at + columns
					: key === "ArrowUp"
						? at - columns
						: key === "Home"
							? 0
							: key === "End"
								? count - 1
								: null;
	if (to === null || to === at) return null;
	// Down from the row before the last goes to the last cell when that row is short.
	if (key === "ArrowDown" && to >= count)
		return Math.floor(at / columns) < Math.floor((count - 1) / columns) ? count - 1 : null;
	return to < 0 || to >= count ? null : to;
}

/**
 * The cell above or below the cell at `at`, for cells whose rows needn't be as long as each other: one grid under
 * another in the same panel (the emoji picker's Recently used over the current Space's emojis), where counting a row's
 * cells from the first row's would land in the wrong column, or the same row. `tops` and `lefts` say where each cell
 * is laid. It is the cell of the next row nearest across, so a short row's last one; null for another key, and for
 * an arrow that would leave the cells.
 */
export function gridRowStep(tops: readonly number[], lefts: readonly number[], at: number, key: string): number | null {
	if (key !== "ArrowDown" && key !== "ArrowUp") return null;
	const top = tops[at];
	const left = lefts[at];
	if (top === undefined || left === undefined) return null;
	const down = key === "ArrowDown";
	let row: number | null = null;
	for (const each of tops) {
		if (down ? each <= top : each >= top) continue;
		if (row === null || (down ? each < row : each > row)) row = each;
	}
	if (row === null) return null;
	let to: number | null = null;
	for (let i = 0; i < tops.length; i++) {
		if (tops[i] !== row) continue;
		if (to === null || Math.abs(lefts[i]! - left) < Math.abs(lefts[to]! - left)) to = i;
	}
	return to;
}

/** A grid's key handler: put it on what holds the cells. The cells are its buttons; where each is laid says which is
 * above and below another, whether they make one grid or several, one under another. */
export function gridKeys(e: KeyboardEvent): void {
	const holder = e.currentTarget;
	const from = e.target;
	if (!(holder instanceof HTMLElement) || !(from instanceof HTMLElement) || from.tagName !== "BUTTON") return;
	const cells = [...holder.querySelectorAll<HTMLElement>("button:not([disabled])")];
	const at = cells.indexOf(from);
	let to: number | null;
	if (e.key === "ArrowDown" || e.key === "ArrowUp") {
		// Where each is laid (offsetTop, offsetLeft), which a cell grown under the pointer keeps: where it is drawn
		// then is a little over its row, and it read as a row of its own. The cells of a panel share what they're
		// laid from.
		to = gridRowStep(
			cells.map((cell) => cell.offsetTop),
			cells.map((cell) => cell.offsetLeft),
			at,
			e.key,
		);
	} else {
		// Left, right, Home and End go through the cells in their order, however many make a row.
		to = gridStep(cells.length, at, 1, e.key);
	}
	if (to === null) return;
	e.preventDefault();
	cells[to]?.focus();
}
