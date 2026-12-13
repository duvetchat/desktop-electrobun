import { getApiError } from "$lib/api/api";
import { setMyStatus } from "$lib/api/user";
import { t } from "$lib/i18n";
import { chosenStatus } from "$lib/status";
import { currentUser } from "$lib/stores.svelte";
import { toast } from "$lib/stores/toast.svelte";
import type { ChosenStatus } from "$lib/types";

/** Saves the status the user chose (the status menu, their own profile's dot), shown here at once: every session
 *  hears of it (USER_STATUS_UPDATE), this one too. A refusal is a toast with the API's words. */
export async function chooseMyStatus(status: ChosenStatus): Promise<void> {
	try {
		const saved = await setMyStatus(status);
		currentUser.update((u) => (u?.id === saved.id ? { ...u, status: chosenStatus(saved.status) } : u));
	} catch (err) {
		toast(getApiError(err, t("status_change_failed")), "error");
	}
}
