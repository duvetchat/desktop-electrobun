<script lang="ts">
	import { SvelteMap, SvelteSet } from "svelte/reactivity";
	import {
		ArrowRightLeft,
		AtSign,
		BadgeCheck,
		Ban,
		Copy,
		Crown,
		HeadphoneOff,
		Headphones,
		History,
		MessageCircle,
		Mic,
		MicOff,
		PhoneOff,
		Volume2,
		VolumeX,
		Pencil,
		Phone,
		Shield,
		ShieldCheck,
		User,
		UserCheck,
		UserMinus,
		UserPlus,
		UserRoundMinus,
		UserX,
	} from "@lucide/svelte";
	import { getApiError } from "$lib/api/api";
	import { moderateVoice, type VoiceModeration } from "$lib/api/moderation";
	import { assignRoleToMember, removeRoleFromMember } from "$lib/api/roles";
	import { isStaff } from "$lib/badges";
	import { t } from "$lib/i18n";
	import { memberMenuItems, tiesOf, type MenuPerson } from "$lib/member-menu";
	import {
		acceptFriend,
		addFriend,
		changeDisplayName,
		chatWith,
		removeFriend,
		removeFromGroup,
		shareHistoryRequest,
	} from "$lib/member-actions";
	import { banRequest, kickFromSpace, transferSpace } from "$lib/moderation";
	import { encryption, safetyNumberRequest } from "$lib/e2e/encryption.svelte";
	import {
		activeCall,
		conversations,
		currentUser,
		friends,
		pendingFriendRequests,
		sentFriendRequests,
	} from "$lib/stores.svelte";
	import { toast } from "$lib/stores/toast.svelte";
	import { currentVoicePlace } from "$lib/voice-place";
	import {
		PERSON_VOLUME_MAX,
		PERSON_VOLUME_STEP,
		personSound,
		personSounds,
		setPersonMuted,
		setPersonVolume,
	} from "$lib/voice-volume";
	import type { GatewayRole, GatewaySpace } from "$lib/types";
	import MenuItem from "$lib/components/ui/MenuItem.svelte";
	import MenuSeparator from "$lib/components/ui/MenuSeparator.svelte";
	import MenuSlider from "$lib/components/ui/MenuSlider.svelte";
	import MenuSub from "$lib/components/ui/MenuSub.svelte";
	import { userFlagsRequest } from "$lib/components/UserFlagsSheet.svelte";

	// A member's menu (#423): the items of a person in any list of them, inside that list's menu (a ContextMenu on a
	// right-click, or a message menu's author submenu). What it offers is lib/member-menu.ts's call; what the list does
	// itself (a profile beside the row, a mention in its chat's box, Remove from group for a group's owner) comes as
	// callbacks, and without one the item isn't there.
	let {
		person,
		space = null,
		onProfile = undefined,
		onMention = undefined,
		onRemoveFromGroup = undefined,
		conversationId = null,
	}: {
		person: MenuPerson;
		/** The Space the list is of: its roles, Kick and Ban. A conversation's list has none. */
		space?: GatewaySpace | null;
		/** The conversation the list is of, whose history the user may share with its other members (Task 30). */
		conversationId?: string | null;
		/** Opens their profile beside them. */
		onProfile?: () => void;
		/** Mentions them in the list's chat's message box. */
		onMention?: (userId: string) => void;
		/** Takes them out of the list's group: for its owner. */
		onRemoveFromGroup?: (userId: string) => Promise<void>;
	} = $props();

	const STRANGER = { friend: false, askedMe: false, askedThem: false, dm: false, shared: false };

	const items = $derived(
		memberMenuItems({
			me: $currentUser ? { id: $currentUser.id, staff: isStaff($currentUser.flags ?? 0) } : null,
			person,
			space,
			ties: $currentUser
				? tiesOf(person.id, $currentUser.id, {
						friends: $friends,
						received: $pendingFriendRequests,
						sent: $sentFriendRequests,
						conversations: $conversations,
					})
				: STRANGER,
			busy: $activeCall !== null,
			inMyVoice: !!$currentVoicePlace?.states.some((state) => state.user_id === person.id),
			can: {
				...{ profile: !!onProfile, mention: !!onMention, removeFromGroup: !!onRemoveFromGroup },
				// Of a member of the conversation: whether this device can share now, the dialog says (Space settings'
				// window shows this menu, and never loads the engine).
				shareHistory:
					!!conversationId &&
					!!$conversations.find((c) => c.id === conversationId)?.members.some((m) => m.user_id === person.id),
			},
			encrypted: encryption.state.name === "ready",
		}),
	);

	// Its groups, in order, and whether each has an item: who they are to the user (a profile, a mention, a chat, a
	// call, their security number), the friendship, what's theirs in the Space or the user's own (roles, the display
	// name), how loud they play for the user in voice, what a moderator does to them there, the owner's and the
	// moderators' (handing the Space on, what removes them), their ID, and staff's editor. A line comes before each group
	// shown after another.
	const groups = $derived([
		items.profile || items.mention || items.message || items.call || items.shareHistory || items.verify,
		items.friend !== null,
		items.roles.length > 0 || items.displayName,
		items.sound,
		!!items.voice,
		items.transfer || !!items.moderation || items.removeFromGroup,
		true,
		items.staff,
	]);
	const lineBefore = (group: number) => groups[group] && groups.slice(0, group).some(Boolean);

	// What a role's tick was turned to, which it shows until the gateway's event brings it to the Space, or the API
	// refuses it: the menu stays open for the next one.
	const wanted = new SvelteMap<string, boolean>();
	const changing = new SvelteSet<string>();
	$effect(() => {
		for (const [roleId, on] of wanted) {
			if (!changing.has(roleId) && items.roles.find((r) => r.role.id === roleId)?.held === on) wanted.delete(roleId);
		}
	});

	async function setRole(role: GatewayRole, on: boolean) {
		const spaceId = space?.id;
		if (!spaceId || !person.memberId || changing.has(role.id)) return;
		wanted.set(role.id, on);
		changing.add(role.id);
		try {
			if (on) await assignRoleToMember(spaceId, role.id, person.memberId);
			else await removeRoleFromMember(spaceId, role.id, person.memberId);
		} catch (err) {
			wanted.delete(role.id);
			const fallback = on
				? t("people_role_give_failed", { name: person.name, role: role.name })
				: t("people_role_take_failed", { name: person.name, role: role.name });
			toast(getApiError(err, fallback), "error");
		} finally {
			changing.delete(role.id);
		}
	}

	// Their voice, as a moderator changes it (#672): the gateway's VOICE_STATE_UPDATE shows it, and a refusal the API's
	// reason.
	async function changeVoice(change: VoiceModeration) {
		if (!space || !person.memberId) return;
		try {
			await moderateVoice(space.id, person.memberId, change);
		} catch (err) {
			toast(getApiError(err, t("people_voice_failed", { name: person.name })), "error");
		}
	}

	// Once the menu has closed and handed the focus back: what this opens takes it then (a profile's popover).
	const afterClose = (run: () => void) => setTimeout(run, 0);
</script>

{#if items.profile}
	<MenuItem icon={User} onSelect={() => afterClose(() => onProfile?.())}>{t("people_menu_profile")}</MenuItem>
{/if}
{#if items.mention}
	<MenuItem icon={AtSign} onSelect={() => onMention?.(person.id)}>{t("people_menu_mention")}</MenuItem>
{/if}
{#if items.message}
	<MenuItem icon={MessageCircle} onSelect={() => chatWith(person.id)}>{t("people_menu_message")}</MenuItem>
{/if}
{#if items.call}
	<MenuItem icon={Phone} onSelect={() => chatWith(person.id, true)}>{t("people_menu_call")}</MenuItem>
{/if}
{#if items.shareHistory && conversationId}
	{@const shared = { conversationId, userId: person.id, name: person.name }}
	<MenuItem icon={History} onSelect={() => afterClose(() => shareHistoryRequest.set(shared))}>
		{t("e2e_share_history")}
	</MenuItem>
{/if}
{#if items.verify}
	<MenuItem
		icon={ShieldCheck}
		onSelect={() => afterClose(() => safetyNumberRequest.set({ id: person.id, name: person.name }))}
	>
		{t("e2e_verify_number")}
	</MenuItem>
{/if}

{#if lineBefore(1)}<MenuSeparator />{/if}
{#if items.friend === "add"}
	<MenuItem icon={UserPlus} onSelect={() => void addFriend(person.id)}>{t("people_menu_add_friend")}</MenuItem>
{:else if items.friend === "accept"}
	<MenuItem icon={UserCheck} onSelect={() => void acceptFriend(person.id)}>{t("people_menu_accept_friend")}</MenuItem>
{:else if items.friend === "remove"}
	<MenuItem icon={UserX} onSelect={() => void removeFriend(person.id, person.name)}
		>{t("people_menu_remove_friend")}</MenuItem
	>
{/if}

{#if lineBefore(2)}<MenuSeparator />{/if}
{#if items.roles.length > 0}
	<MenuSub label={t("people_menu_roles")} icon={Shield}>
		{#each items.roles as { role, held } (role.id)}
			{@const on = wanted.get(role.id) ?? held}
			<MenuItem checked={on} closeOnSelect={false} onSelect={() => void setRole(role, !on)}>{role.name}</MenuItem>
		{/each}
	</MenuSub>
{/if}
{#if items.displayName}
	<MenuItem icon={Pencil} onSelect={() => void changeDisplayName()}>{t("people_menu_display_name")}</MenuItem>
{/if}

{#if lineBefore(3)}<MenuSeparator />{/if}
{#if items.sound}
	{@const sound = personSound($personSounds, person.id)}
	<MenuSlider
		label={t("people_menu_volume")}
		value={sound.volume}
		max={PERSON_VOLUME_MAX}
		step={PERSON_VOLUME_STEP}
		onChange={(volume) => setPersonVolume(person.id, volume)}
	/>
	<MenuItem
		icon={VolumeX}
		checked={sound.muted}
		closeOnSelect={false}
		onSelect={() => setPersonMuted(person.id, !sound.muted)}
	>
		{t("people_menu_mute_for_me")}
	</MenuItem>
{/if}

{#if lineBefore(4)}<MenuSeparator />{/if}
{#if items.voice}
	{@const voice = items.voice}
	{#if voice.mute}
		<MenuItem icon={voice.muted ? Mic : MicOff} onSelect={() => void changeVoice({ muted: !voice.muted })}>
			{t("people_menu_voice_mute", { state: voice.muted ? "held" : "free" })}
		</MenuItem>
		<MenuItem
			icon={voice.deafened ? Headphones : HeadphoneOff}
			onSelect={() => void changeVoice({ deafened: !voice.deafened })}
		>
			{t("people_menu_voice_deafen", { state: voice.deafened ? "held" : "free" })}
		</MenuItem>
	{/if}
	{#if voice.moveTo.length > 0}
		<MenuSub label={t("people_menu_voice_move")} icon={ArrowRightLeft}>
			{#each voice.moveTo as room (room.id)}
				<MenuItem icon={Volume2} onSelect={() => void changeVoice({ room_id: room.id })}>{room.name}</MenuItem>
			{/each}
		</MenuSub>
	{/if}
	{#if voice.disconnect}
		<MenuItem icon={PhoneOff} danger onSelect={() => void changeVoice({ room_id: null })}>
			{t("people_menu_voice_disconnect")}
		</MenuItem>
	{/if}
{/if}

{#if lineBefore(5)}<MenuSeparator />{/if}
{#if items.transfer && space}
	{@const owned = space}
	<MenuItem icon={Crown} onSelect={() => void transferSpace(owned, person)}>{t("space_transfer")}</MenuItem>
{/if}
{#if items.moderation?.kick}
	{@const { target } = items.moderation}
	<MenuItem icon={UserMinus} danger onSelect={() => void kickFromSpace(target)}
		>{t("people_kick_member", { name: person.name })}</MenuItem
	>
{/if}
{#if items.moderation?.ban}
	{@const { target } = items.moderation}
	<MenuItem icon={Ban} danger onSelect={() => banRequest.set(target)}
		>{t("people_ban_member", { name: person.name })}</MenuItem
	>
{/if}
{#if items.removeFromGroup}
	<MenuItem
		icon={UserRoundMinus}
		danger
		onSelect={() => void removeFromGroup(person.name, () => onRemoveFromGroup?.(person.id) ?? Promise.resolve())}
	>
		{t("people_remove_from_group")}
	</MenuItem>
{/if}

{#if lineBefore(6)}<MenuSeparator />{/if}
<MenuItem icon={Copy} onSelect={() => void navigator.clipboard.writeText(person.id).catch(console.error)}>
	{t("people_menu_copy_id")}
</MenuItem>

{#if lineBefore(7) && person.flags}
	{@const { flags, badges } = person.flags}
	<MenuSeparator />
	<MenuItem icon={BadgeCheck} onSelect={() => userFlagsRequest.set({ id: person.id, flags, badges })}>
		{t("people_menu_edit_flags")}
	</MenuItem>
{/if}
