<script lang="ts">
	import { Star as StarIcon, StarOff as StarOffIcon } from "@lucide/svelte";
	import MenuItem from "$lib/components/ui/MenuItem.svelte";
	import { favouriteActionNow, setFavourite, type FavouriteRef } from "$lib/favourites";
	import { t } from "$lib/i18n";

	// Add to favourites, or Remove from favourites, in the menu of an emoji or a sticker (#749); nothing where neither can
	// be done (favouriteAction).
	let {
		favourite,
		usable,
	}: {
		favourite: FavouriteRef;
		/** Whether the user can use it, as the API adds nothing else to their favourites. */
		usable: boolean;
	} = $props();

	// As the menu opens: the item keeps its words while the menu it was picked in fades.
	const action = $derived(favouriteActionNow(favourite, usable));
</script>

{#if action}
	<MenuItem
		icon={action === "add" ? StarIcon : StarOffIcon}
		onSelect={() => void setFavourite(favourite, action === "add")}
	>
		{action === "add" ? t("media_favourite_add") : t("media_favourite_remove")}
	</MenuItem>
{/if}
