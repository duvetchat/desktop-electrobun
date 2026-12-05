<script lang="ts">
	import { claimLayer, layerStyle, releaseLayer } from "$lib/overlay-layers";
	import { held } from "$lib/motion";
	import { DropdownMenu } from "bits-ui";
	import type { Snippet } from "svelte";
	import { Check, Copy, Pencil, Plus, Settings as GearSixIcon } from "@lucide/svelte";
	import SmilePlusIcon from "$lib/components/ui/icons/SmilePlus.svelte";
	import { currentUser, everyEmoji } from "$lib/stores.svelte";
	import { setMyStatus } from "$lib/api/user";
	import { getApiError } from "$lib/api/api";
	import { SETTINGS_MENU_COMMAND } from "$lib/app-menu";
	import { t } from "$lib/i18n";
	import { changeDisplayName } from "$lib/member-actions";
	import { toast } from "$lib/stores/toast.svelte";
	import { STATUS_CHOICES, chosenStatus } from "$lib/status";
	import { customStatusLabel, customStatusRequest, hasCustomStatus } from "$lib/custom-status";
	import { userStatusToString, type ChosenStatus } from "$lib/types";
	import { answerWindowCommand } from "$lib/window-commands";
	import StatusDot from "$lib/components/StatusDot.svelte";
	import ContextMenu from "$lib/components/ui/ContextMenu.svelte";
	import MenuItem from "$lib/components/ui/MenuItem.svelte";
	import MenuSeparator from "$lib/components/ui/MenuSeparator.svelte";
	import { MENU_PANEL, menuItemClass } from "$lib/components/ui/recipes";
	import UserAvatar from "$lib/components/UserAvatar.svelte";
	import { accountSwitcher, rememberCurrent, switchToAccount, type StoredAccount } from "$lib/accounts";
	import { getAvatarURL } from "$lib/common/common";
	import { pageSettingsHost } from "$lib/settings-host";
	import { settingsRequest } from "$lib/settings-sections";

	// The user panel's status menu: its trigger is the children, and it lists the statuses the user can choose, then
	// what sets their custom status (CustomStatusDialog, which the app's page holds). A right-click on it has the user's
	// own menu (#753): the same statuses as a choice and the custom status, then Change display name, Copy user ID and
	// Settings.
	let { children, class: className = "" }: { children: Snippet; class?: string } = $props();

	const current = $derived(chosenStatus($currentUser?.status));
	const hasStatus = $derived(hasCustomStatus($currentUser));
	// The row shows the custom status in place of the status the user chose (ProfileRow), and its label reads it so,
	// after Do not disturb, which the row then shows only by the avatar's dot (#774).
	const customLabel = $derived($currentUser && hasStatus ? customStatusLabel($currentUser, $everyEmoji) : "");
	const statusCase = $derived(current === 2 ? "dnd" : "online");
	const name = $derived($currentUser?.alias || $currentUser?.username || "");
	let saving = $state(false);

	async function choose(status: ChosenStatus) {
		if (saving || status === current) return;
		saving = true;
		try {
			const saved = await setMyStatus(status);
			// Every session hears of it (USER_STATUS_UPDATE), this one too; the menu shows it at once.
			currentUser.update((u) => (u?.id === saved.id ? { ...u, status: chosenStatus(saved.status) } : u));
		} catch (err) {
			toast(getApiError(err, t("status_change_failed")), "error");
		} finally {
			saving = false;
		}
	}

	let open = $state(false);

	// The accounts saved on this device, as Settings lists them, read as the menu opens with the one in use saved first
	// as it is now (#809): the switcher below the statuses.
	let accounts = $state<StoredAccount[]>([]);
	const switcher = $derived(accountSwitcher(accounts, $currentUser?.id));
	function listAccounts(opening: boolean) {
		if (opening && $currentUser) accounts = rememberCurrent($currentUser);
	}

	// What opens last is in front, whatever opened it (lib/overlay-layers.ts), and it keeps its layer while its panel
	// leaves (#822): until `hold`, a mark that outlasts the panel's exit (lib/motion.ts), has gone.
	let hold = $state<HTMLElement | null>(null);
	const shown = $derived(open || hold !== null);
	const layer = $derived(shown ? claimLayer() : 0);
	$effect(() => {
		const mine = layer;
		if (mine) return () => releaseLayer(mine);
	});
</script>

<!-- The statuses, by their dot, the menu's (StatusDot alone: 14 px, #773), centred on the status's name and the line
     under it, do not disturb's bar in the menu's colour (--pop-ring): the chosen one carries the check. -->
{#snippet statusLine(choice: (typeof STATUS_CHOICES)[number], chosen: boolean)}
	<span class="grid w-[18px] shrink-0 place-items-center">
		<StatusDot status={userStatusToString(choice.status)} alone="menu" class="text-duvet-pop-ring" />
	</span>
	<span class="flex min-w-0 flex-1 flex-col gap-px">
		<span class="truncate">{t(choice.label)}</span>
		{#if choice.description}
			<span class="text-duvet-ink2 text-[11px] leading-[1.2] font-normal">{t(choice.description)}</span>
		{/if}
	</span>
	{#if chosen}
		<Check size={15} class="text-duvet-accent-text shrink-0" />
	{/if}
{/snippet}

<ContextMenu>
	{#snippet target(props)}
		<div {...props} class="contents">
			<DropdownMenu.Root bind:open onOpenChange={listAccounts}>
				<DropdownMenu.Trigger
					class={className}
					aria-label={customLabel
						? t("status_menu_label_custom", { name, custom: customLabel, status: statusCase })
						: t("status_menu_label", { name, status: statusCase })}
				>
					{@render children()}
				</DropdownMenu.Trigger>
				<DropdownMenu.Portal>
					{#if layer}
						<!-- The panel's positioner takes no layer of its own: this holds it, at the overlay's
						     (lib/overlay-layers.ts). Leaving, it takes no presses: the page under it has them at once (#822). -->
						<div class="fixed top-0 left-0" style={layerStyle(layer)} inert={!open}>
							<!-- Mounted while it's held (forceMount), not only while bits-ui would draw it: bits-ui then lifts its
							     lock on the page as the menu starts to close, not once its panel has gone. -->
							<DropdownMenu.Content
								forceMount
								class="{MENU_PANEL} focus-override w-72 origin-(--bits-floating-transform-origin)"
								side="top"
								align="start"
								sideOffset={6}
								collisionPadding={10}
							>
								{#each STATUS_CHOICES as choice (choice.status)}
									{@const chosen = current === choice.status}
									<!-- The chosen status carries the check; choosing it again does nothing. -->
									<DropdownMenu.Item
										class="{menuItemClass()} cursor-pointer data-disabled:cursor-default"
										disabled={saving}
										aria-current={chosen ? "true" : undefined}
										onSelect={() => choose(choice.status)}
									>
										{@render statusLine(choice, chosen)}
									</DropdownMenu.Item>
								{/each}
								<MenuSeparator />
								<DropdownMenu.Item
									class="{menuItemClass()} cursor-pointer"
									onSelect={() => customStatusRequest.set(true)}
								>
									<span class="grid w-[18px] shrink-0 place-items-center">
										<SmilePlusIcon size={15} class="text-duvet-ink2" aria-hidden="true" />
									</span>
									<span class="min-w-0 flex-1 truncate"
										>{t("status_custom_menu", { state: hasStatus ? "set" : "unset" })}</span
									>
								</DropdownMenu.Item>
								<!-- The accounts saved on this device (#809), the one in use with the check: a press on
								     another switches to it as Settings' list does. Then Add account, alone while there's
								     only the one, which opens Settings' own form for it. -->
								<MenuSeparator />
								{#each switcher as row (row.kind === "add" ? "add" : row.account.id)}
									{#if row.kind === "account"}
										<DropdownMenu.Item
											class="{menuItemClass()} cursor-pointer"
											aria-current={row.current ? "true" : undefined}
											onSelect={() =>
												switchToAccount(row.account, $currentUser, () => pageSettingsHost.switchAccount())}
										>
											<span class="grid w-[18px] shrink-0 place-items-center">
												<UserAvatar
													src={getAvatarURL(row.account.id, row.account.avatar)}
													name={row.account.name}
													size={18}
												/>
											</span>
											<span class="min-w-0 flex-1 truncate">{row.account.name}</span>
											{#if row.current}
												<Check size={15} class="text-duvet-accent-text shrink-0" />
											{/if}
										</DropdownMenu.Item>
									{:else}
										<DropdownMenu.Item
											class="{menuItemClass()} cursor-pointer"
											onSelect={() => settingsRequest.set({ section: "account", addAccount: true, at: Date.now() })}
										>
											<span class="grid w-[18px] shrink-0 place-items-center">
												<Plus size={15} class="text-duvet-ink2" aria-hidden="true" />
											</span>
											<span class="min-w-0 flex-1 truncate">{t("status_add_account")}</span>
										</DropdownMenu.Item>
									{/if}
								{/each}
							</DropdownMenu.Content>
							{#if open}
								<span hidden bind:this={hold} out:held></span>
							{/if}
						</div>
					{/if}
				</DropdownMenu.Portal>
			</DropdownMenu.Root>
		</div>
	{/snippet}
	<DropdownMenu.RadioGroup value={String(current)} onValueChange={(value) => choose(Number(value) as ChosenStatus)}>
		{#each STATUS_CHOICES as choice (choice.status)}
			<DropdownMenu.RadioItem
				value={String(choice.status)}
				disabled={saving}
				class="{menuItemClass()} cursor-pointer data-disabled:cursor-default"
			>
				{#snippet children({ checked })}
					{@render statusLine(choice, checked)}
				{/snippet}
			</DropdownMenu.RadioItem>
		{/each}
	</DropdownMenu.RadioGroup>
	<MenuItem icon={SmilePlusIcon} onSelect={() => customStatusRequest.set(true)}>
		{t("status_custom_menu", { state: hasStatus ? "set" : "unset" })}
	</MenuItem>
	<MenuSeparator />
	<MenuItem icon={Pencil} onSelect={() => void changeDisplayName()}>{t("people_menu_display_name")}</MenuItem>
	{#if $currentUser}
		{@const id = $currentUser.id}
		<MenuItem icon={Copy} onSelect={() => void navigator.clipboard.writeText(id).catch(console.error)}>
			{t("people_menu_copy_id")}
		</MenuItem>
	{/if}
	<MenuSeparator />
	<!-- As the menu bar's Settings… opens them: the user's own controls answer it (ProfileControls.svelte). -->
	<MenuItem icon={GearSixIcon} onSelect={() => void answerWindowCommand(SETTINGS_MENU_COMMAND)}>
		{t("shell_settings")}
	</MenuItem>
</ContextMenu>
