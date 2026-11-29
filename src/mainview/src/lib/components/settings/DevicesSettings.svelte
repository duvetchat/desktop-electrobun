<script module lang="ts">
	import { FetchError, getApiError } from "$lib/api/api";
	import type { Device } from "$lib/api/e2e";
	import type { LeaveStatement } from "$lib/api/user";
	import { CoreError } from "$lib/e2e/errors";
	import { onlyDevice, type Drops } from "$lib/e2e/engine/devices";
	import type { BackupShown, EngineState } from "$lib/e2e/engine/engine";
	import type { HostOpened } from "$lib/e2e/host";
	import { t } from "$lib/i18n";
	import { formatDate, formatList, formatNumber } from "$lib/i18n/format";
	import { confirmAction } from "$lib/stores/confirm.svelte";

	/**
	 * What Settings takes of the page's encryption engine (lib/e2e/engine.svelte.ts), which only the app's own page has:
	 * the page that mounts Settings as a sheet hands it in, and a window of its own has none (nor its devices).
	 */
	export interface DevicesEngine {
		readonly encryption: {
			readonly state: EngineState;
			readonly backup: BackupShown;
			/** Where the core keeps the database's key, as its open said. */
			readonly keyStorage: HostOpened["keyStorage"] | null;
		};
		/** `named`: what the list leaves out beside the device that the person was shown, which alone goes (#575). */
		removeDevice(deviceId: string, changeKeys: boolean, named: string[]): Promise<void>;
		changeKeys(named?: string[]): Promise<void>;
		/** A change of keys that can't finish, gone on with without the devices another device took off. */
		finishKeysWithout(): Promise<void>;
		/** What the next list or change of keys leaves out beside what's asked (M3, #575). */
		alsoRemoved(): Promise<Drops>;
		removeThisDevice(): Promise<void>;
		/** This device's leave statement of each of these groups, which the account's deletion carries (api#315). */
		leaveStatements(conversationIds: string[]): Promise<LeaveStatement[]>;
		/** The account was deleted: this device's data goes, and the person is signed out. */
		accountDeleted(): Promise<void>;
	}

	/** A device by its name, its client and when it was added. */
	function knownWords({ name, client, created_at }: { name: string; client: string; created_at: string }): string {
		return t("e2e_device_known", { name, client, date: formatDate(Date.parse(created_at), { dateStyle: "medium" }) });
	}

	/**
	 * A device a list leaves out, by what's known of it (#575, N-M7): its name, its client and when it was added, as
	 * listed now or as this device last saw it, and as it first saw it too when the API named it otherwise since (R-M3:
	 * the last name is the API's word); by the start of its ID only when nothing else is.
	 */
	function deviceWords(id: string, devices: readonly Device[] | null, known: Drops["known"]): string {
		const seen = devices?.find((device) => device.id === id) ?? known?.[id];
		if (!seen) return t("e2e_device_by_id", { id: id.slice(0, 8) });
		const first = known?.[id]?.first;
		return first ? t("e2e_device_renamed", { first: knownWords(first), last: knownWords(seen) }) : knownWords(seen);
	}

	/**
	 * The sentences naming what a list leaves out beside what's asked, or none: the devices an earlier removal takes along
	 * (M3), and each the API no longer lists (#575), which GET …/devices leaves out, with the person's way out: never the
	 * server's story in the app's voice (N-M7).
	 */
	function dropLines({ along, away, known }: Drops, devices: readonly Device[] | null): string[] {
		return [
			...(along.length
				? [t("e2e_device_remove_along", { names: formatList(along.map((id) => deviceWords(id, devices, known))) })]
				: []),
			...away.map((id) => t("e2e_device_remove_away", { device: deviceWords(id, devices, known) })),
		];
	}

	/** Every device a list leaves out beside what's asked: what the person is shown, and what alone may go (#575). */
	export const dropped = ({ along, away }: Drops, asked?: string) =>
		[...new Set([...along, ...away])].filter((id) => id !== asked);

	/**
	 * What the removal of a device says beside its question: the start of its ID, as Bun's own box names it in full
	 * (M7), and what the list leaves out beside it (M3, #575).
	 */
	export function removalNotes(device: Device, drops: Drops, devices: readonly Device[] | null): string[] {
		const beside = {
			along: drops.along.filter((id) => id !== device.id),
			away: drops.away.filter((id) => id !== device.id),
			...(drops.known ? { known: drops.known } : {}),
		};
		return [t("e2e_device_id_start", { id: device.id.slice(0, 8) }), ...dropLines(beside, devices)];
	}

	/**
	 * What a removal or a change of keys that failed says: while a device this one approved sets up, why it waits; the
	 * API's refusal of a list naming a device this one approved that never finished (task 26's I1), and the core's of a
	 * change of keys keeping such a device, which no certificate the API serves leaves out (task 27's review, M4), in
	 * words; anything else, the API's.
	 */
	export function removalProblem(error: unknown): string {
		if (error instanceof CoreError && error.code === "approval_waits") return t("e2e_approval_waits");
		if (error instanceof CoreError && error.code === "devices_changed") return t("e2e_device_remove_changed");
		if (error instanceof CoreError && error.code === "bad_command" && error.field === "certificates") {
			return t("e2e_device_unfinished");
		}
		const refusal: unknown = error instanceof FetchError ? error.response?.data?.error : undefined;
		if (typeof refusal === "string" && /has no certificate of this identity/.test(refusal)) {
			return t("e2e_device_unfinished");
		}
		return getApiError(error, t("e2e_device_action_failed"));
	}

	/**
	 * Asks before changing the keys, naming what the new list leaves out (M3, #575), which alone goes on the yes; a
	 * failure in words.
	 */
	export function askToChangeKeys(
		devices: readonly Device[] | null,
		drops: Drops,
		run: (named: string[]) => Promise<void>,
	): Promise<void> {
		const message = [t("e2e_change_keys_confirm"), ...dropLines(drops, devices)].join(" ");
		return confirmAction(message, t("e2e_change_keys"), () =>
			run(dropped(drops)).catch((error: unknown) => {
				throw new Error(removalProblem(error), { cause: error });
			}),
		);
	}

	/**
	 * What Settings says of the encrypted backup (Task 32): how far a new device's restore went, a pause and why, that
	 * it's up to date, or else days going up.
	 */
	export function backupLine(backup: BackupShown): string {
		if (backup.state === "restoring") {
			return t("e2e_backup_restoring", { done: formatNumber(backup.done), total: formatNumber(backup.total) });
		}
		if (backup.state === "paused") return t(backup.reason === "full" ? "e2e_backup_paused" : "e2e_backup_too_large");
		return t(backup.state === "up_to_date" ? "e2e_backup_up_to_date" : "e2e_backup_uploading");
	}

	/**
	 * Asks before this device's data goes (decision 13), saying what's lost: on the user's only listed device, what only
	 * the recovery key brings back; on one listed beside others, that it stays on that list until another takes it off.
	 * Without the list, it asks the most careful way.
	 */
	export function askToDeleteThisDevice(devices: readonly Device[] | null, run: () => Promise<void>): Promise<void> {
		const own = devices?.find(({ current }) => current);
		const key =
			!devices || onlyDevice(devices)
				? "e2e_delete_only_device_confirm"
				: own?.listed
					? "e2e_delete_listed_device_confirm"
					: "e2e_delete_device_confirm";
		return confirmAction(t(key), t("e2e_delete_device"), run);
	}
</script>

<script lang="ts">
	import {
		ArchiveRestore as BackupIcon,
		KeyRound as KeyIcon,
		MonitorSmartphone as DeviceIcon,
		Trash2 as TrashIcon,
		TriangleAlert as WarningIcon,
	} from "@lucide/svelte";
	import Button from "$lib/components/ui/Button.svelte";
	import Dialog from "$lib/components/ui/Dialog.svelte";
	import { stuckText } from "$lib/components/e2e/EncryptionGate.svelte";
	import { hasDeviceData, inactiveDevice } from "$lib/e2e/engine/devices";
	import { calloutClass, CHECKBOX, NOTE, ROW_TILE, rowClass, TAG } from "./recipes";
	import SettingsGroup from "./SettingsGroup.svelte";
	import SettingsRow from "./SettingsRow.svelte";

	// Settings → Devices (PLAN-E2E-CLIENTES.md, Task 24; decisions 13 and 52): the user's devices, as the API lists them,
	// each one's client and when it was last seen, this one and those not seen in 45 days marked. On a device that's
	// ready, another one can be taken off the account, with new keys for one that was lost, and the keys changed; this
	// one's data can be deleted wherever it has some. Each act asks first; on the desktop, Bun asks again in its own box.
	// A ready device says how its encrypted backup is (Task 32): up to date, going up, restoring, or paused and why.
	let {
		devices,
		failed = false,
		encryption,
		backup = { state: "uploading" },
		web,
		storageKept = null,
		keyStorage = null,
		now = Date.now(),
		onReload,
		onRemove,
		onChangeKeys,
		onFinishWithout = async () => {},
		onAlsoRemoved = async () => ({ along: [], away: [] }),
		onRemoveThis,
	}: {
		/** The user's devices, null until they're read. */
		devices: Device[] | null;
		/** The list couldn't be read. */
		failed?: boolean;
		encryption: EngineState;
		/** What the encrypted backup shows: «Backing up…» until the engine says it's up to date. */
		backup?: BackupShown;
		/** The web app, whose browser may not keep this device's data. */
		web: boolean;
		/** Whether the browser agreed to keep this device's data (navigator.storage.persisted), null untold. */
		storageKept?: boolean | null;
		/**
		 * Where the core keeps the database's key, as its open said: a file where Linux has no Secret Service (decision 19),
		 * which the person is told (PLAN-E2E-PLATAFORMAS.md, Task 4).
		 */
		keyStorage?: HostOpened["keyStorage"] | null;
		now?: number;
		onReload: () => void;
		/** `named`: what the list leaves out beside the device that the person was shown (#575). */
		onRemove: (deviceId: string, changeKeys: boolean, named: string[]) => Promise<void>;
		/** Also Finish, for a change that waits; `named`, what the new list leaves out that the person was shown. */
		onChangeKeys: (named?: string[]) => Promise<void>;
		/** A change of keys that can't finish, gone on with without the devices another device took off. */
		onFinishWithout?: () => Promise<void>;
		/** What the next list or change of keys leaves out beside what's asked (M3, #575). */
		onAlsoRemoved?: () => Promise<Drops>;
		onRemoveThis: () => Promise<void>;
	} = $props();

	// A device this one approved, until its own list is up: a list or new keys meanwhile would leave it out (Task 26).
	const approving = $derived(encryption.name === "ready" && encryption.approval?.step === "confirmed");
	// A list, or new keys, only from a device with the user's identity, and not while new keys wait to be saved, nor
	// while a device it approved sets up.
	const ready = $derived(encryption.name === "ready" && !encryption.rotation && !approving);
	const hasData = $derived(hasDeviceData(encryption));

	// A change of keys that waits, with no key on screen (which is its dialog's): Finish, or why it can't (M1, I1).
	const waiting = $derived(
		encryption.name === "ready" && encryption.rotation && !encryption.rotation.recoveryKey ? encryption.rotation : null,
	);

	let removing = $state<Device | null>(null);
	let drops = $state<Drops>({ along: [], away: [] });
	let lost = $state(false);
	let busy = $state(false);
	let failure = $state<string | null>(null);

	/** What the next list leaves out beside what's asked, or none when it can't be told: then nothing more may go. */
	const readDrops = () =>
		onAlsoRemoved().catch((error: unknown): Drops => {
			console.error("[e2e] What the next list leaves out wasn't read:", error);
			return { along: [], away: [] };
		});

	function askToRemove(device: Device) {
		removing = device;
		drops = { along: [], away: [] };
		lost = false;
		failure = null;
		void readDrops().then((read) => {
			if (removing === device) drops = read;
		});
	}

	async function askToChange() {
		await askToChangeKeys(devices, await readDrops(), (named) => onChangeKeys(named));
	}

	async function remove() {
		const device = removing;
		if (!device || busy) return;
		busy = true;
		failure = null;
		try {
			await onRemove(device.id, lost && device.listed, dropped(drops, device.id));
			removing = null;
		} catch (error) {
			failure = removalProblem(error);
			// What changed is read again, and named, for the person's next yes.
			if (error instanceof CoreError && error.code === "devices_changed") drops = await readDrops();
		} finally {
			busy = false;
		}
	}
</script>

{#if encryption.name === "unsupported"}
	<p class={calloutClass("info")}>{web ? t("e2e_unsupported_browser") : t("e2e_no_e2e_here")}</p>
{:else}
	<p class={NOTE}>{t("e2e_devices_lead")}</p>
	{#if keyStorage === "file"}
		<p class={calloutClass("info")}>{t("e2e_key_in_file")}</p>
	{/if}
	{#if web && storageKept === false}
		<div class="{calloutClass('warn')} items-center">
			<WarningIcon size={18} class="shrink-0" aria-hidden="true" />
			<p>{t("e2e_storage_not_kept")}</p>
		</div>
	{/if}

	<SettingsGroup title={t("e2e_devices")}>
		{#if devices}
			{#each devices as device (device.id)}
				<div class={rowClass()}>
					<span class={ROW_TILE} aria-hidden="true"><DeviceIcon size={18} /></span>
					<div class="min-w-0 flex-1">
						<p class="text-duvet-ink flex flex-wrap items-center gap-1.5 text-[14.5px] leading-[1.35] font-medium">
							<span class="min-w-0 truncate">{device.name}</span>
							{#if device.current}
								<span class="{TAG} bg-duvet-accent-tint text-duvet-ink">{t("e2e_this_device")}</span>
							{/if}
							{#if !device.listed}
								<span class="{TAG} bg-duvet-secondary-fill text-duvet-ink2">{t("e2e_device_not_set_up")}</span>
							{/if}
							{#if !device.current && inactiveDevice(device, now)}
								<span class="{TAG} bg-duvet-warn/10 text-duvet-warn">{t("e2e_inactive_device")}</span>
							{/if}
						</p>
						<p class="text-duvet-ink2 mt-1 text-[13px] leading-[1.45]">
							{t("e2e_device_seen", {
								client: device.client,
								date: formatDate(Date.parse(device.last_seen_at), { dateStyle: "medium" }),
							})}
						</p>
					</div>
					{#if ready && !device.current}
						<Button variant="secondary" size="sm" onclick={() => askToRemove(device)}>{t("e2e_device_remove")}</Button>
					{/if}
				</div>
			{/each}
		{:else if failed}
			<div class={rowClass()}>
				<p class="text-duvet-ink2 min-w-0 flex-1 text-[13.5px]" role="alert">{t("e2e_devices_failed")}</p>
				<Button variant="secondary" size="sm" onclick={onReload}>{t("e2e_try_again")}</Button>
			</div>
		{:else}
			<div class={rowClass()}>
				<p class="text-duvet-ink2 text-[13.5px]">{t("e2e_devices_loading")}</p>
			</div>
		{/if}
	</SettingsGroup>

	{#if approving}
		<p class={NOTE} role="status">{t("e2e_approval_waits")}</p>
	{/if}

	{#if encryption.name === "ready"}
		<SettingsGroup>
			<SettingsRow label={t("e2e_backup")} line={backupLine(backup)} icon={BackupIcon} />
		</SettingsGroup>
	{/if}

	{#if ready || hasData || waiting}
		<SettingsGroup>
			{#if waiting?.stuck}
				<SettingsRow label={t("e2e_change_keys")} line={stuckText(waiting)} icon={KeyIcon}>
					{#if waiting.gone?.length && !waiting.relisted}
						<Button size="sm" onclick={() => void onFinishWithout()}>{t("e2e_finish_without")}</Button>
					{/if}
				</SettingsRow>
			{:else if waiting}
				<SettingsRow label={t("e2e_finish_keys")} icon={KeyIcon}>
					<Button size="sm" onclick={() => void onChangeKeys()}>{t("e2e_finish")}</Button>
				</SettingsRow>
			{/if}
			{#if ready}
				<SettingsRow
					label={t("e2e_change_keys")}
					line={encryption.name === "ready" && encryption.keysAgain ? t("e2e_keys_again") : t("e2e_change_keys_line")}
					icon={KeyIcon}
				>
					<Button variant="secondary" size="sm" onclick={() => void askToChange()}>
						{t("e2e_change_keys")}
					</Button>
				</SettingsRow>
			{/if}
			{#if hasData}
				<SettingsRow label={t("e2e_delete_device")} line={t("e2e_delete_device_line")} icon={TrashIcon}>
					<Button variant="danger" size="sm" onclick={() => askToDeleteThisDevice(devices, onRemoveThis)}>
						{t("e2e_delete_device")}
					</Button>
				</SettingsRow>
			{/if}
		</SettingsGroup>
	{/if}
{/if}

<Dialog
	open={removing !== null}
	onOpenChange={(open) => {
		if (!open && !busy) removing = null;
	}}
	title={removing ? t("e2e_device_remove_title", { name: removing.name }) : ""}
	escapeKeydownBehavior={busy ? "ignore" : "close"}
>
	{t("e2e_device_remove_text")}
	{#snippet body()}
		{#if removing}
			{#each removalNotes(removing, drops, devices) as note (note)}
				<p class="text-duvet-ink2 font-content text-[13.5px] leading-[1.4]">{note}</p>
			{/each}
		{/if}
		{#if removing?.listed}
			<label class="text-duvet-ink flex items-start gap-2.5 text-[13.5px] leading-[1.45]">
				<input type="checkbox" bind:checked={lost} disabled={busy} class="{CHECKBOX} mt-0.5" />
				<span>
					{t("e2e_device_lost")}
					<span class="text-duvet-ink2 block">{t("e2e_device_lost_note")}</span>
				</span>
			</label>
		{/if}
		{#if failure}
			<p class="text-duvet-danger text-[13px]" role="alert">{failure}</p>
		{/if}
	{/snippet}
	{#snippet actions()}
		<Button variant="quiet" disabled={busy} onclick={() => (removing = null)}>{t("e2e_cancel")}</Button>
		<Button variant="danger" disabled={busy} onclick={() => void remove()}>{t("e2e_device_remove")}</Button>
	{/snippet}
</Dialog>
