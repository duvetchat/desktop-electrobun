import api from "$lib/api/api";
import type { Favourite } from "$lib/types";
import { pathSegment } from "$lib/urls";

// A favourite's target is one segment of its path (pathSegment): the # of a keycap emoji and the / of a default
// sticker's ID stay in it.
const pathOf = ({ kind, target }: Pick<Favourite, "kind" | "target">) =>
	`/api/users/@me/favourites/${kind}/${pathSegment(target)}`;

/** The user's favourite emojis and stickers, in the order they added them. */
export async function getFavourites(): Promise<Favourite[]> {
	const response = await api.get<Favourite[]>("/api/users/@me/favourites");
	return response.data;
}

/** Adds a favourite, last, or gives the one there already is; every session of the user's hears of a new one as
 * FAVOURITE_ADD. */
export async function addFavourite(favourite: Pick<Favourite, "kind" | "target">): Promise<Favourite> {
	const response = await api.put<Favourite>(pathOf(favourite));
	return response.data;
}

/** Removes a favourite, if the user has it; every session of theirs hears of it as FAVOURITE_REMOVE. */
export async function removeFavourite(favourite: Pick<Favourite, "kind" | "target">): Promise<void> {
	await api.delete(pathOf(favourite));
}
