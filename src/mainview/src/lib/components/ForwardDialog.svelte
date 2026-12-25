<script lang="ts">
	import { Check, Hash as HashIcon, Lock as LockIcon, X as XIcon } from "@lucide/svelte";
	import { getAvatarURL } from "$lib/common/common";
	import GroupMark from "$lib/components/GroupMark.svelte";
	import Rich from "$lib/components/Rich.svelte";
	import UserAvatar from "$lib/components/UserAvatar.svelte";
	import Button from "$lib/components/ui/Button.svelte";
	import Sheet from "$lib/components/ui/Sheet.svelte";
	import { buttonClass, FOCUS_RING_INSET } from "$lib/components/ui/recipes";
	import { listStep } from "$lib/focus-wrap";
	import {
		deliverAll,
		deliveryTo,
		forwardRequest,
		forwardTargets,
		refusedPlaces,
		searchTargets,
		type Delivery,
		type ForwardRequest,
		type ForwardSender,
		type ForwardTarget,
	} from "$lib/forward";
	import { forwardSender, letGoOfForwards } from "$lib/forward-send";
	import { t } from "$lib/i18n";
	import { ERROR_NOTE, FIELD_LABEL, fieldClass, spinnerClass } from "$lib/overlay-forms";
	import { otherMember } from "$lib/pane";
	import { conversations, currentUser, gatewaySpaces } from "$lib/stores.svelte";
	import { toast } from "$lib/stores/toast.svelte";
	import { sentBeforeCancel } from "$lib/uploads";

	// Forward (forwardRequest, #375), one for the app: the chats to forward a message to, the latest first, searched by
	// name, several at once, and a note that goes after it. Once sent, each chat's row says how it went: one that failed
	// says why, and Try again sends only what's missing.

	/** The API's most characters in a message. */
	const NOTE_MAX = 5000;

	let open = $state(false);
	let request = $state.raw<ForwardRequest | null>(null);
	// As they were when it opened, so that no row moves under the pointer as messages come.
	let targets = $state.raw<ForwardTarget[]>([]);
	let picked = $state.raw<ForwardTarget[]>([]);
	let query = $state("");
	let note = $state("");
	// The forwards on their way, or how they went; none while the chats are picked.
	let deliveries = $state<Delivery[]>([]);
	let sender: ForwardSender | null = null;
	// What Cancel stops, while they're on their way.
	let sending = $state.raw<AbortController | null>(null);
	let searchEl = $state<HTMLInputElement | null>(null);
	let listEl = $state<HTMLElement | null>(null);
	let dismissEl = $state<HTMLElement | null>(null);

	const refused = $derived(request && refusedPlaces(request));
	const shown = $derived(searchTargets(targets, query));
	const failed = $derived(deliveries.filter((delivery) => delivery.status === "failed").length);

	$effect(() => {
		const asked = $forwardRequest;
		if (!asked) return;
		forwardRequest.set(null);
		request = asked;
		targets = forwardTargets(asked, $gatewaySpaces, $conversations, $currentUser?.id);
		picked = [];
		query = "";
		note = "";
		deliveries = [];
		open = true;
	});

	const isPicked = (target: ForwardTarget) => picked.some(({ id }) => id === target.id);
	function toggle(target: ForwardTarget) {
		picked = isPicked(target) ? picked.filter(({ id }) => id !== target.id) : [...picked, target];
	}

	function searchKey(e: KeyboardEvent) {
		if (e.isComposing) return;
		if (e.key === "ArrowDown") {
			e.preventDefault();
			listEl?.querySelector("button")?.focus();
		} else if (e.key === "Enter" && query.trim() && shown[0]) {
			// The best match, as the quick switcher's Enter takes it.
			e.preventDefault();
			toggle(shown[0]);
		}
	}

	function listKey(e: KeyboardEvent) {
		const rows = [...(listEl?.querySelectorAll("button") ?? [])];
		const at = rows.findIndex((row) => row === document.activeElement);
		if (e.key === "ArrowUp" && at === 0) {
			e.preventDefault();
			searchEl?.focus();
			return;
		}
		const to = listStep(rows.length, at, e.key);
		if (to === null) return;
		e.preventDefault();
		rows[to]?.focus();
	}

	function start() {
		if (!request || picked.length === 0 || sending) return;
		sender = forwardSender(request, note);
		deliveries = picked.map(deliveryTo);
		void send();
	}

	// Every chat it hasn't gone to yet: all of them at first, then those that failed.
	async function send() {
		if (!sender || sending) return;
		const stop = new AbortController();
		sending = stop;
		// The button that was pressed goes: the one beside it stays, and stops them.
		dismissEl?.focus();
		await deliverAll(deliveries, sender, stop.signal);
		sending = null;
		if (failed === 0) toast(t("chat_forward_done"), "success");
		// One that went nowhere, stopped by the user, has nothing to say.
		if (failed === 0 || (stop.signal.aborted && !deliveries.some((delivery) => delivery.forwarded))) close();
	}

	function close() {
		if (sending) return;
		open = false;
		// What didn't reach a conversation isn't sent later, on its own.
		void letGoOfForwards($state.snapshot(deliveries) as Delivery[]).then((went) => {
			if (went > 0) toast(sentBeforeCancel(), "info");
		});
	}
</script>

{#snippet muted(text: string)}<span class="font-normal">{text}</span>{/snippet}

{#snippet face(target: ForwardTarget)}
	{#if target.kind === "room"}
		<span class="bg-duvet-secondary-fill rounded-chip text-duvet-ink2 grid size-6 shrink-0 place-items-center">
			<HashIcon size={15} />
		</span>
	{:else}
		{@const other = otherMember(target.conversation, $currentUser?.id)}
		{#if other}
			<UserAvatar src={getAvatarURL(other.user_id, other.user?.avatar)} name={target.name} size={24} />
		{:else}
			<GroupMark size={24} />
		{/if}
	{/if}
{/snippet}

<!-- A chat's name, and what tells it from another of that name: its Space, or what kind of chat it is. -->
{#snippet named(target: ForwardTarget)}
	<span class="max-w-[60%] min-w-0 truncate text-[13.5px] font-medium">{target.name}</span>
	<span class="text-duvet-ink2 min-w-0 flex-1 truncate text-xs">
		{#if target.kind === "room"}
			{target.spaceName}
		{:else if target.conversation.type === 2}
			{t("shell_group_members", { count: target.conversation.members.length })}
		{:else}
			{t("shell_chat_kind_dm")}
		{/if}
	</span>
{/snippet}

<!-- While they're on their way it doesn't close: each one's row says how it went. -->
<Sheet
	bind:open={
		() => open,
		(next) => {
			if (!next) close();
		}
	}
	title={t("chat_forward_title")}
	class="max-w-[440px]"
	interactOutsideBehavior={sending || deliveries.length > 0 || note.trim() ? "ignore" : "close"}
	escapeKeydownBehavior={sending ? "ignore" : "close"}
	onOpenAutoFocus={(e) => {
		e.preventDefault();
		searchEl?.focus();
	}}
>
	{#if deliveries.length > 0}
		<ul class="bg-duvet-card shadow-duvet-well max-h-80 overflow-y-auto rounded-[11px] p-1">
			{#each deliveries as delivery (delivery.target.id)}
				<li class="px-2 py-1.5">
					<div class="flex items-center gap-2.5">
						<span class="contents" aria-hidden="true">{@render face(delivery.target)}</span>
						{@render named(delivery.target)}
						{#if delivery.status === "sent"}
							<span class="text-duvet-ink2 flex shrink-0 items-center gap-1 text-xs">
								<Check class="text-duvet-accent-text size-4" aria-hidden="true" />
								{t("chat_forward_sent")}
							</span>
						{:else if delivery.status !== "failed"}
							<span class="text-duvet-ink2 {spinnerClass()}" role="img" aria-label={t("chat_forward_sending")}></span>
						{/if}
					</div>
					{#if delivery.status === "failed"}
						<p class="text-duvet-danger pl-[34px] text-xs leading-[1.35] break-words">{delivery.error}</p>
					{/if}
				</li>
			{/each}
		</ul>
		<div role="alert">
			{#if !sending && failed > 0}
				<p class={ERROR_NOTE}>{t("chat_forward_failed", { count: failed })}</p>
			{/if}
		</div>
	{:else}
		<div class="flex min-h-0 flex-col gap-1.5">
			<label for="forward-search" class={FIELD_LABEL}>
				{t("chat_forward_to")}
				{#if picked.length > 0}
					<span class="text-duvet-accent-text ml-1">{t("people_new_chat_chosen", { count: picked.length })}</span>
				{/if}
			</label>
			<input
				id="forward-search"
				bind:this={searchEl}
				bind:value={query}
				type="text"
				class="{fieldClass()} shrink-0"
				placeholder={t("chat_forward_search")}
				autocomplete="off"
				spellcheck="false"
				onkeydown={searchKey}
			/>
			{#if picked.length > 0}
				<ul class="flex max-h-[68px] shrink-0 flex-wrap gap-1 overflow-y-auto py-0.5" aria-label={t("chat_forward_to")}>
					{#each picked as target (target.id)}
						<li class="flex max-w-full min-w-0">
							<button
								type="button"
								class="bg-duvet-accent-tint text-duvet-ink hover:bg-duvet-hover-strong rounded-chip flex h-7 min-w-0 items-center gap-1 px-2 text-xs font-medium transition-colors motion-reduce:transition-none {FOCUS_RING_INSET}"
								aria-label={t("chat_file_remove", { name: target.name })}
								onclick={() => {
									toggle(target);
									searchEl?.focus();
								}}
							>
								<span class="max-w-44 truncate">{target.name}</span>
								<XIcon size={13} class="text-duvet-ink2 shrink-0" />
							</button>
						</li>
					{/each}
				</ul>
			{/if}
			<!-- The arrows move along the chats, each a button of its own. -->
			<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
			<div
				bind:this={listEl}
				role="group"
				aria-label={t("chat_forward_to")}
				class="bg-duvet-card shadow-duvet-well max-h-60 min-h-24 overflow-y-auto rounded-[11px] p-1"
				onkeydown={listKey}
			>
				{#each shown as target (target.id)}
					{@const chosen = isPicked(target)}
					<button
						type="button"
						aria-pressed={chosen}
						class="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors motion-reduce:transition-none {FOCUS_RING_INSET} {chosen
							? 'bg-duvet-accent-tint'
							: 'hover:bg-duvet-hover'}"
						onclick={() => toggle(target)}
					>
						<span class="contents" aria-hidden="true">{@render face(target)}</span>
						{@render named(target)}
						{#if chosen}
							<Check class="text-duvet-accent-text size-4 shrink-0" />
						{/if}
					</button>
				{:else}
					<p class="text-duvet-ink2 p-4 text-center text-[13px] break-words">
						{query.trim() ? t("shell_switcher_no_match", { query: query.trim() }) : t("chat_forward_nowhere")}
					</p>
				{/each}
			</div>
			{#if refused}
				<p class="text-duvet-ink2 flex gap-1.5 text-xs leading-[1.35]">
					{#if refused === "rooms"}<LockIcon size={13} class="mt-px shrink-0" />{/if}
					{refused === "rooms" ? t("chat_forward_not_to_rooms") : t("chat_forward_not_to_chats")}
				</p>
			{/if}
		</div>
		<div class="flex flex-col gap-1.5">
			<label for="forward-note" class={FIELD_LABEL}><Rich key="chat_forward_note_label" tags={{ muted }} /></label>
			<textarea
				id="forward-note"
				bind:value={note}
				rows="2"
				maxlength={NOTE_MAX}
				placeholder={t("chat_forward_note_placeholder")}
				class={fieldClass("area")}
				onkeydown={(e) => {
					if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
						e.preventDefault();
						start();
					}
				}}
			></textarea>
		</div>
	{/if}
	{#snippet foot()}
		<span></span>
		<button
			bind:this={dismissEl}
			type="button"
			class={buttonClass("quiet")}
			onclick={() => (sending ? sending.abort() : close())}
			>{deliveries.length > 0 && !sending ? t("shell_close") : t("dialog_cancel")}</button
		>
		{#if deliveries.length === 0}
			<Button class="min-w-20" disabled={picked.length === 0} onclick={start}>{t("chat_forward")}</Button>
		{:else}
			<Button class="min-w-20" disabled={!!sending} onclick={() => void send()}>
				{#if sending}
					<span class={spinnerClass()} aria-hidden="true"></span>
					{t("chat_forward_sending")}
				{:else}
					{t("dialog_try_again")}
				{/if}
			</Button>
		{/if}
	{/snippet}
</Sheet>
