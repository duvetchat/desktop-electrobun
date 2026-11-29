<script lang="ts">
	import { ChevronRight as ChevronRightIcon } from "@lucide/svelte";
	import { get } from "svelte/store";
	import { deleteAccountWith, type DeletionStop } from "$lib/account-deletion";
	import { deleteAccount, type OwnedPlace } from "$lib/api/user";
	import Button from "$lib/components/ui/Button.svelte";
	import Dialog from "$lib/components/ui/Dialog.svelte";
	import { refusalWords } from "$lib/e2e/member-changes";
	import { t } from "$lib/i18n";
	import { busyLabel, ERROR_NOTE, FIELD_LABEL, fieldClass, spinnerClass } from "$lib/overlay-forms";
	import { conversationTitle } from "$lib/pane";
	import { conversations, currentUser } from "$lib/stores.svelte";
	import type { DevicesEngine } from "./DevicesSettings.svelte";

	// Settings → My account's Delete account (#379): the person's password, then the deletion (lib/account-deletion.ts),
	// which has this device sign its leave statements only once the API asks for them. The Spaces and Teams they own are
	// listed, each opening where it's handed on or deleted; any other refusal is said under the field. Once the account
	// is gone, this device's data goes, and the app lands on signing in.
	let {
		open = $bindable(false),
		engine,
		onOpenSpace,
		onOpenTeam,
	}: {
		open?: boolean;
		engine: Pick<DevicesEngine, "leaveStatements" | "accountDeleted">;
		onOpenSpace: (spaceId: string) => void;
		onOpenTeam: (teamId: string) => void;
	} = $props();

	/** The API's name for a deleted account (serializers.DeletedUsername): what everyone sees, in every language. */
	const DELETED_NAME = "Deleted user";

	let password = $state("");
	let deleting = $state(false);
	let stop = $state.raw<DeletionStop | null>(null);
	let passwordEl = $state<HTMLInputElement | null>(null);

	// Closed, it keeps nothing: no password stays in memory, and the next opening starts over.
	$effect(() => {
		if (open) return;
		password = "";
		stop = null;
	});

	/** A group's name, as the chats list shows it. */
	function groupName(conversationId: string): string {
		const conv = get(conversations).find((one) => one.id === conversationId);
		return conv ? conversationTitle(conv, get(currentUser)?.id) : t("shell_chat_group_untitled");
	}

	// Called in the template, so it says it again in the language of the moment.
	function refusalOf(stopped: DeletionStop | null): string | null {
		if (stopped?.kind === "group")
			return t("settings_delete_account_group", { name: groupName(stopped.conversationId) });
		if (stopped?.kind === "refused") return refusalWords(stopped.error, t("settings_delete_account_failed"));
		return null;
	}

	async function confirm() {
		if (deleting || !password) return;
		deleting = true;
		stop = null;
		const given = password;
		const ended = await deleteAccountWith({
			send: (statements) => deleteAccount(given, statements),
			sign: (conversationIds) => engine.leaveStatements(conversationIds),
			gone: () => engine.accountDeleted(),
		}).catch((error: unknown): DeletionStop => ({ kind: "refused", error }));
		// Gone, the app is on its way to signing in: nothing is pressed again meanwhile.
		if (!ended) return;
		stop = ended;
		deleting = false;
	}

	/** A Space or a Team the person owns, opened where it's handed on or deleted: the dialog makes way for it. */
	function openPlace(opens: (id: string) => void, id: string) {
		open = false;
		opens(id);
	}
</script>

{#snippet owned(heading: string, places: OwnedPlace[], opens: (id: string) => void)}
	{#if places.length}
		<div class="flex flex-col gap-1">
			<p class={FIELD_LABEL}>{heading}</p>
			{#each places as place (place.id)}
				<button
					type="button"
					class="hover:bg-duvet-ink/10 rounded-row flex min-h-10 w-full items-center gap-2 px-3 py-2 text-left text-[14px] transition-colors motion-reduce:transition-none"
					onclick={() => openPlace(opens, place.id)}
				>
					<span class="min-w-0 flex-1 truncate font-medium">{place.name}</span>
					<ChevronRightIcon size={16} class="text-duvet-ink2 shrink-0" aria-hidden="true" />
				</button>
			{/each}
		</div>
	{/if}
{/snippet}

<!-- While the deletion is on its way it can't be dismissed: its answer closes it, or says why it didn't go. -->
<Dialog
	bind:open={
		() => open,
		(next) => {
			if (!deleting) open = next;
		}
	}
	title={t("settings_delete_account_question")}
	escapeKeydownBehavior={deleting ? "ignore" : "close"}
	onOpenAutoFocus={(e) => {
		e.preventDefault();
		passwordEl?.focus();
	}}
>
	{t("settings_delete_account_text", { name: DELETED_NAME })}
	{#snippet body()}
		<div class="flex flex-col gap-1.5">
			<label for="delete-account-password" class={FIELD_LABEL}>{t("auth_password_label")}</label>
			<input
				id="delete-account-password"
				bind:this={passwordEl}
				type="password"
				autocomplete="current-password"
				bind:value={password}
				disabled={deleting}
				class={fieldClass()}
				onkeydown={(e) => {
					if (e.key !== "Enter") return;
					e.preventDefault();
					void confirm();
				}}
			/>
		</div>
		{#if stop?.kind === "owned"}
			<div class="flex flex-col gap-2" role="alert">
				<p class="text-duvet-ink text-[13.5px] leading-[1.4]">{t("settings_delete_account_owned")}</p>
				{@render owned(t("shell_spaces"), stop.spaces, onOpenSpace)}
				{@render owned(t("settings_teams_title"), stop.teams, onOpenTeam)}
			</div>
		{:else if refusalOf(stop)}
			<p role="alert" class={ERROR_NOTE}>{refusalOf(stop)}</p>
		{/if}
	{/snippet}
	{#snippet actions()}
		<Button variant="quiet" disabled={deleting} onclick={() => (open = false)}>{t("settings_cancel")}</Button>
		<Button variant="danger" class="min-w-20" disabled={deleting || !password} onclick={confirm}>
			{#if deleting}
				<span class={spinnerClass()} aria-hidden="true"></span>
				{busyLabel(t("settings_delete_account"))}
			{:else}
				{t("settings_delete_account")}
			{/if}
		</Button>
	{/snippet}
</Dialog>
