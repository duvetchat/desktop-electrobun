/** The layout of the app's shell, saved on this device. The panels' visibility has been saved here since before the
 * spaces column; the column's and the open chats' modes, keyboard navigation and the members column were added to the
 * same value, which older builds ignore. A value saved before the redesign (#357) holds the members column as one
 * mode for every room (membersColumn: auto, shown or hidden; showMembersSidebar before it), and one saved with #366's
 * pin holds the members popover kept open (membersKeptOpen). The column is open or closed per kind of chat since
 * #409: both are read past, and no longer saved. So is the spaces column's mode (spacesColumn: fixed, or auto-hide,
 * folded to an edge it showed from over the chat on hover), whose auto-hide is gone: the column is there, or hidden
 * by the sidebar's toggle. */
export const LAYOUT_PREFS_KEY = "duvet.layout.panels.v1";

/** Tabs: the focused pane's tabs are in the title line. Vertical: they're listed in the spaces column. Hidden: they're
 * in neither (#777), and the panes, the quick switcher and the tab keys (⌘1–9, ⌘W, ⌃Tab) still work. */
export type OpenChatsMode = "tabs" | "vertical" | "hidden";
/** The kinds of chat with a members column beside them: a Space's text room, and a group. */
export type MembersKind = "rooms" | "groups";

export type LayoutPrefs = {
	showChannelsSidebar: boolean;
	openChats: OpenChatsMode;
	/** Single keys move around once the message box is left (Esc): see keyboard.ts. Off, only the shortcuts with a
	 * modifier work. */
	keyboardNavigation: boolean;
	/** Whether the members column is open beside every chat of a kind, in a pane with room for it (#409): the pane bar's
	 * members button opens and closes it (MembersButton). */
	membersColumn: Record<MembersKind, boolean>;
};

export const defaultLayoutPrefs: LayoutPrefs = {
	showChannelsSidebar: true,
	openChats: "tabs",
	keyboardNavigation: false,
	membersColumn: { rooms: true, groups: true },
};

/** The prefs a saved value holds, each one it lacks (or holds something else in) at its default. What it holds
 * besides (the members column's mode from before the redesign, the members popover's pin, the spaces column's mode)
 * is left out. */
export function parseLayoutPrefs(raw: string | null): LayoutPrefs {
	const prefs = { ...defaultLayoutPrefs, membersColumn: { ...defaultLayoutPrefs.membersColumn } };
	if (!raw) return prefs;
	let saved: unknown;
	try {
		saved = JSON.parse(raw);
	} catch {
		return prefs;
	}
	if (!isRecord(saved)) return prefs;
	if (typeof saved.showChannelsSidebar === "boolean") prefs.showChannelsSidebar = saved.showChannelsSidebar;
	if (saved.openChats === "tabs" || saved.openChats === "vertical" || saved.openChats === "hidden") {
		prefs.openChats = saved.openChats;
	}
	if (typeof saved.keyboardNavigation === "boolean") prefs.keyboardNavigation = saved.keyboardNavigation;
	// The mode from before the redesign is a string, which this passes over.
	const column = saved.membersColumn;
	if (isRecord(column)) {
		for (const kind of ["rooms", "groups"] as const) {
			if (typeof column[kind] === "boolean") prefs.membersColumn[kind] = column[kind];
		}
	}
	return prefs;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === "object" && !Array.isArray(value);
}
