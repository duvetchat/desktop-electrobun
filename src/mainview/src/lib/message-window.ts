// What a chat's list keeps once its reader rests (#865): the messages in view, and WINDOW_MARGIN more out of view on the
// way the reader was going. The others go from the chat's list, and load again, with the list's loading row, as the
// reader comes back to them. One row past the view on the other way stays too: the loading row goes past it, out of
// view, where the next scroll doesn't ask for the page the window just let go of.

/** How many messages a list keeps out of view, on the way its reader goes. */
export const WINDOW_MARGIN = 25;
/** How long a list waits after its last scroll or change before it keeps only its window. */
export const WINDOW_REST_MS = 1_000;

/** The way a reader goes: toward older messages, up the list, or newer ones, down it. */
export type Heading = "up" | "down";

/** The way a key that scrolls the list, or moves along its rows, goes; null for any other key. */
export function keyHeading(key: string, shift: boolean): Heading | null {
	switch (key) {
		case "PageUp":
		case "ArrowUp":
		case "Home":
			return "up";
		case "PageDown":
		case "ArrowDown":
		case "End":
			return "down";
		case " ":
			return shift ? "up" : "down";
		default:
			return null;
	}
}

/**
 * The rows a list keeps of its `count` rows (indices, oldest first), its reader seeing those from `first` to `last`:
 * those, and `ahead` more above them while the reader goes up, or below them while they go down, and the one past
 * them the other way. At its bottom, a list keeps all of its bottom and goes up from there. A row that must stay (`stays`: a player playing, the keyboard's focus) keeps
 * itself and the rows between it and the window. Null when every row stays.
 */
export function windowRows(
	count: number,
	first: number,
	last: number,
	heading: Heading,
	atBottom: boolean,
	stays: (row: number) => boolean = () => false,
	ahead = WINDOW_MARGIN,
): { from: number; to: number } | null {
	if (first < 0 || last < first || last >= count) return null;
	const up = atBottom || heading === "up";
	let from = Math.max(0, first - (up ? ahead : 1));
	let to = atBottom ? count - 1 : Math.min(count - 1, last + (up ? 1 : ahead));
	for (let row = 0; row < from; row++)
		if (stays(row)) {
			from = row;
			break;
		}
	for (let row = count - 1; row > to; row--)
		if (stays(row)) {
			to = row;
			break;
		}
	return from === 0 && to === count - 1 ? null : { from, to };
}

/**
 * The window's ends as messages of the chat's list (`listed`: not one being sent, nor a bot's ephemeral message, which
 * no page brings), from the rows' IDs (oldest first): the oldest kept, null where nothing older goes, and the newest
 * kept, null where nothing newer goes. Null when nothing would go.
 */
export function windowEnds(
	ids: readonly string[],
	rows: { from: number; to: number },
	listed: (id: string) => boolean,
): { from: string | null; to: string | null } | null {
	let from: string | null = null;
	if (rows.from > 0)
		for (let row = rows.from; row <= rows.to && from === null; row++) if (listed(ids[row]!)) from = ids[row]!;
	let to: string | null = null;
	if (rows.to < ids.length - 1)
		for (let row = rows.to; row >= rows.from && to === null; row--) if (listed(ids[row]!)) to = ids[row]!;
	return from === null && to === null ? null : { from, to };
}
