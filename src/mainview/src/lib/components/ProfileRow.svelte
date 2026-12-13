<script lang="ts">
	import { ChevronsUpDown as ChevronsUpDownIcon } from "@lucide/svelte";
	import { speakingUsers, currentUser } from "$lib/stores.svelte";
	import { getAvatarURL } from "$lib/common/common";
	import UserAvatar from "$lib/components/UserAvatar.svelte";
	import StatusEmoji from "$lib/components/StatusEmoji.svelte";
	import ProfileControls from "$lib/components/ProfileControls.svelte";
	import StatusMenu from "$lib/components/StatusMenu.svelte";
	import CustomStatus from "$lib/components/CustomStatus.svelte";
	import Avatar from "$lib/components/ui/Avatar.svelte";
	import { ownMobileOnly } from "$lib/api/ws/connection";
	import { t } from "$lib/i18n";
	import { STATUS_CHOICES, chosenStatus } from "$lib/status";
	import { userStatusToString } from "$lib/types";

	// The profile row at the sidebar's foot (#357, S-07): who the user is (their avatar with its status, their name
	// and their custom status, or the status they chose without one), which opens the status menu, with mute, deafen
	// and Settings at its end (ProfileControls.svelte). It was UserStatusBar until the redesign split it.

	// The status the user chose, which everyone sees while they're connected.
	const myChoice = $derived(chosenStatus($currentUser?.status));
	const myStatus = $derived(userStatusToString(myChoice));
	const myStatusLabel = $derived.by(() => {
		const label = STATUS_CHOICES.find((c) => c.status === myChoice)?.label;
		return label ? t(label) : "";
	});
</script>

<!-- The profile row: the avatar, the name and the chosen status open the status menu; the user's controls sit at its
     end, in the same row. It is 48 px tall, as the message box's field it stands beside (ChatInput.svelte). -->
{#if $currentUser}
	<div class="flex w-full min-w-0 shrink-0 items-center gap-0.5">
		<StatusMenu
			class="group hover:bg-duvet-sb-hover focus-visible:outline-duvet-accent flex h-12 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-xl px-1.5 text-left transition-colors duration-[120ms] focus-visible:outline-2 motion-reduce:transition-none"
		>
			<span
				class="shrink-0 rounded-full transition-shadow duration-200 motion-reduce:transition-none {$speakingUsers.has(
					$currentUser.id,
				)
					? 'ring-duvet-alive ring-2'
					: ''}"
			>
				<Avatar size={36} status={myStatus} mobileOnly={$ownMobileOnly} ring="var(--duvet-sb-ring)">
					<UserAvatar
						src={getAvatarURL($currentUser.id, $currentUser.avatar)}
						name={$currentUser.alias || $currentUser.username}
						size={36}
					/>
				</Avatar>
			</span>
			<span class="flex min-w-0 flex-1 flex-col">
				<span class="flex min-w-0 items-center gap-1 text-[14.5px] leading-tight">
					<span class="text-duvet-ink truncate font-semibold">{$currentUser.alias || $currentUser.username}</span>
					<StatusEmoji status={$currentUser} afterName />
				</span>
				<!-- The custom status's words, else the status they chose: its emoji is after their name (#845), so a status that
				     is an emoji alone leaves the line. Do not disturb doesn't take the words' place: the avatar's dot says it, as
				     it says Online (#774). -->
				{#if $currentUser.status_text}
					<CustomStatus text={$currentUser.status_text} class="text-duvet-ink2 truncate text-[12px] leading-[1.3]" />
				{:else}
					<span class="text-duvet-ink2 truncate text-[12px] leading-[1.3]">{myStatusLabel}</span>
				{/if}
			</span>
			<ChevronsUpDownIcon class="text-duvet-ink2 size-3.5 shrink-0" aria-hidden="true" />
		</StatusMenu>
		<ProfileControls />
	</div>
{/if}
