<script lang="ts">
	import { Popover } from "bits-ui";
	import { X as XIcon } from "@lucide/svelte";
	import SmilePlusIcon from "$lib/components/ui/icons/SmilePlus.svelte";
	import { getApiError } from "$lib/api/api";
	import { updateUser } from "$lib/api/user";
	import { STATUS_TEXT_MAX_LENGTH, customStatusRequest, hasCustomStatus, pickedStatusEmoji } from "$lib/custom-status";
	import { t } from "$lib/i18n";
	import { navPrefs } from "$lib/nav-prefs.svelte";
	import { claimLayer, layerStyle, releaseLayer } from "$lib/overlay-layers";
	import { applyOwnProfile } from "$lib/own-profile";
	import { pickerGroups } from "$lib/space-emojis";
	import { currentUser, gatewaySpaces, spaceEmojis } from "$lib/stores.svelte";
	import CustomStatus from "$lib/components/CustomStatus.svelte";
	import EmojiPicker from "$lib/components/EmojiPicker.svelte";
	import Button from "$lib/components/ui/Button.svelte";
	import Sheet from "$lib/components/ui/Sheet.svelte";
	import { busyLabel, FIELD_ERROR, FIELD_LABEL, fieldClass, spinnerClass } from "$lib/overlay-forms";

	// The user's custom status, as the status menu's item asks it (customStatusRequest), one for the app: an emoji from
	// the picker (the Unicode ones and those of the user's Spaces) and a line of text, STATUS_TEXT_MAX_LENGTH characters
	// at most as the API counts them (trimmed, each code point one). Save sends both, an empty one clearing it; Clear
	// takes the status away. A refusal shows the API's reason under the field, and the dialog stays with what was given.
	let open = $state(false);
	let text = $state("");
	let emoji = $state<string | null>(null);
	let saving = $state<"save" | "clear" | null>(null);
	let refused = $state<string | null>(null);
	let picking = $state(false);
	let textEl = $state<HTMLInputElement | null>(null);

	const length = $derived([...text.trim()].length);
	const tooLong = $derived(length > STATUS_TEXT_MAX_LENGTH);
	const emojiGroups = $derived(pickerGroups($spaceEmojis, $gatewaySpaces, navPrefs.pinned, null));

	$effect(() => {
		if (!$customStatusRequest) return;
		customStatusRequest.set(false);
		text = $currentUser?.status_text ?? "";
		emoji = $currentUser?.status_emoji ?? null;
		refused = null;
		open = true;
	});

	// The picker is in front of the dialog, as what opens last is (lib/overlay-layers.ts).
	const pickerLayer = $derived(picking ? claimLayer() : 0);
	$effect(() => {
		const mine = pickerLayer;
		if (mine) return () => releaseLayer(mine);
	});

	function pick(picked: string) {
		emoji = pickedStatusEmoji(picked);
		picking = false;
		requestAnimationFrame(() => textEl?.focus());
	}

	// Saves the status given, and shows it at once wherever the user shows (lib/own-profile.ts): every session hears
	// of it too (USER_UPDATE).
	async function save(how: "save" | "clear") {
		if (saving || (how === "save" && tooLong)) return;
		saving = how;
		refused = null;
		try {
			const body =
				how === "save" ? { status_text: text.trim(), status_emoji: emoji } : { status_text: null, status_emoji: null };
			applyOwnProfile(await updateUser(body));
			open = false;
		} catch (err) {
			refused = getApiError(err, t("status_custom_failed"));
		} finally {
			saving = null;
		}
	}
</script>

<!-- While the status is on its way it doesn't close: its answer says how it went. -->
<Sheet
	bind:open={
		() => open,
		(next) => {
			if (!saving) open = next;
		}
	}
	title={t("status_custom_title")}
	closeLabel={t("dialog_cancel")}
	class="max-w-[440px]"
	interactOutsideBehavior={saving ? "ignore" : "close"}
	escapeKeydownBehavior={saving ? "ignore" : "close"}
	onOpenAutoFocus={(e) => {
		e.preventDefault();
		textEl?.focus();
	}}
>
	<div class="flex flex-col gap-1.5">
		<label for="custom-status-text" class="{FIELD_LABEL} flex items-baseline justify-between gap-2">
			<span>{t("status_custom_text_label")}</span>
			<span class="tabular-nums {tooLong ? 'text-duvet-danger' : ''}"
				>{t("status_custom_text_count", { count: length, max: STATUS_TEXT_MAX_LENGTH })}</span
			>
		</label>
		<div class="flex items-center gap-2">
			<!-- The emoji: the picker opens from it, and its × takes it away. -->
			<div class="relative shrink-0">
				<Popover.Root bind:open={picking}>
					<Popover.Trigger
						class="bg-duvet-sunk shadow-duvet-press text-duvet-ink2 hover:text-duvet-ink data-[state=open]:text-duvet-accent-text grid size-[38px] place-items-center rounded-xl text-[17px] transition-colors motion-reduce:transition-none"
						title={t("status_custom_emoji_pick")}
						aria-label={t("status_custom_emoji_pick")}
						disabled={!!saving}
					>
						{#if emoji}
							<CustomStatus {emoji} class="leading-none [&_:is(img,canvas)]:mr-0" />
						{:else}
							<SmilePlusIcon size={18} aria-hidden="true" />
						{/if}
					</Popover.Trigger>
					<Popover.Portal>
						<!-- Beside the dialog, where it moves up or down to fit: above or below it, in the window's middle, the
						     picker's 440 px don't fit. -->
						<div class="fixed top-0 left-0" style={layerStyle(pickerLayer)}>
							<Popover.Content
								side="left"
								align="start"
								sideOffset={8}
								collisionPadding={10}
								class="outline-none"
								role="dialog"
								aria-label={t("status_custom_emoji_pick")}
							>
								<EmojiPicker onSelect={pick} groups={emojiGroups} />
							</Popover.Content>
						</div>
					</Popover.Portal>
				</Popover.Root>
				{#if emoji}
					<button
						type="button"
						class="bg-duvet-card text-duvet-ink2 hover:text-duvet-ink shadow-duvet-raised absolute -top-1.5 -right-1.5 grid size-[18px] place-items-center rounded-full"
						title={t("status_custom_emoji_remove")}
						aria-label={t("status_custom_emoji_remove")}
						disabled={!!saving}
						onclick={() => {
							emoji = null;
							textEl?.focus();
						}}
					>
						<XIcon size={11} aria-hidden="true" />
					</button>
				{/if}
			</div>
			<input
				id="custom-status-text"
				type="text"
				bind:this={textEl}
				bind:value={text}
				disabled={!!saving}
				placeholder={t("status_custom_text_placeholder")}
				autocomplete="off"
				class="{fieldClass()} min-w-0 flex-1"
				onkeydown={(e) => {
					if (e.key === "Enter" && !e.isComposing) {
						e.preventDefault();
						void save("save");
					}
				}}
			/>
		</div>
		{#if tooLong}
			<p class={FIELD_ERROR}>{t("dialog_field_too_long", { max: STATUS_TEXT_MAX_LENGTH })}</p>
		{:else if refused}
			<p class={FIELD_ERROR} role="alert">{refused}</p>
		{/if}
	</div>
	{#snippet foot()}
		{#if hasCustomStatus($currentUser)}
			<Button variant="quiet" disabled={!!saving} onclick={() => save("clear")}>
				{#if saving === "clear"}
					<span class={spinnerClass()} aria-hidden="true"></span>
					{busyLabel(t("status_custom_clear"))}
				{:else}
					{t("status_custom_clear")}
				{/if}
			</Button>
		{:else}
			<span></span>
		{/if}
		<Button variant="quiet" disabled={!!saving} onclick={() => (open = false)}>{t("dialog_cancel")}</Button>
		<Button class="min-w-20" disabled={!!saving || tooLong} onclick={() => save("save")}>
			{#if saving === "save"}
				<span class={spinnerClass()} aria-hidden="true"></span>
				{t("dialog_saving")}
			{:else}
				{t("dialog_save")}
			{/if}
		</Button>
	{/snippet}
</Sheet>
