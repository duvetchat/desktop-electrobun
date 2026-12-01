<script lang="ts">
	import { ChevronsUpDown as ChevronsUpDownIcon } from "@lucide/svelte";
	import { speakingUsers, currentUser } from "$lib/stores.svelte";
	import { getAvatarURL } from "$lib/common/common";
	import UserAvatar from "$lib/components/UserAvatar.svelte";
	import ProfileControls from "$lib/components/ProfileControls.svelte";
	import StatusMenu from "$lib/components/StatusMenu.svelte";
	import StatusDot from "$lib/components/StatusDot.svelte";
	import CustomStatus from "$lib/components/CustomStatus.svelte";
	import MediaControls from "$lib/components/MediaControls.svelte";
	import Avatar from "$lib/components/ui/Avatar.svelte";
	import { ownMobileOnly } from "$lib/api/ws/connection";
	import { t } from "$lib/i18n";
	import { STATUS_CHOICES, chosenStatus } from "$lib/status";
	import { userStatusToString } from "$lib/types";

	// The profile row at the sidebar's foot (#357, S-07): who the user is (their avatar with its status, their name
	// and the status they chose, or their custom status in place of Online), which opens the status menu, with the
	// voice's button and Settings at its end (ProfileControls.svelte). Folded (`collapsed`), it is the edge's narrow
	// column instead, which still stacks the media controls (with the voice the user is in and its Leave) and Settings
	// under the avatar: the edge has no room for them elsewhere. It was UserStatusBar until the redesign split it.
	let { collapsed = false }: { collapsed?: boolean } = $props();

	// The status the user chose, which everyone sees while they're connected.
	const myChoice = $derived(chosenStatus($currentUser?.status));
	const myStatus = $derived(userStatusToString(myChoice));
	const myStatusLabel = $derived.by(() => {
		const label = STATUS_CHOICES.find((c) => c.status === myChoice)?.label;
		return label ? t(label) : "";
	});
</script>

{#if collapsed && $currentUser}
	<div class="border-duvet-sb-edge flex shrink-0 flex-col items-center gap-1 border-t px-1 py-2">
		<StatusMenu class="relative cursor-pointer rounded-full">
			<UserAvatar
				src={getAvatarURL($currentUser.id, $currentUser.avatar)}
				name={$currentUser.alias || $currentUser.username}
				size={28}
				class="box-border transition-all duration-200 motion-reduce:transition-none {$speakingUsers.has($currentUser.id)
					? 'ring-duvet-alive ring-2'
					: ''}"
			/>
			<StatusDot
				status={myStatus}
				mobileOnly={$ownMobileOnly}
				class="text-duvet-sb-ring absolute -right-0.5 -bottom-0.5 w-3 border-2"
			/>
		</StatusMenu>
		<MediaControls collapsed />
		<ProfileControls collapsed />
	</div>
{/if}

<!-- The profile row: the avatar, the name and the chosen status open the status menu; the user's controls sit at its
     end, in the same row. It is 48 px tall, as the message box's field it stands beside (ChatInput.svelte), under the
     same line and over the same room (SpaceNav.svelte's foot). -->
{#if !collapsed && $currentUser}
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
				<!-- Their custom status's emoji stands at the right of their name, a step from it; its text is the line
				     under. Neither shows under Do not disturb. -->
				<span class="flex min-w-0 items-center gap-1.5">
					<span class="text-duvet-ink truncate text-[14.5px] leading-tight font-semibold"
						>{$currentUser.alias || $currentUser.username}</span
					>
					{#if myChoice !== 2}
						<CustomStatus part="emoji" emoji={$currentUser.status_emoji} class="shrink-0 text-[14.5px] leading-tight" />
					{/if}
				</span>
				<!-- Do not disturb, else the custom status they wrote, else Online. -->
				{#if myChoice !== 2 && $currentUser.status_text}
					<CustomStatus
						part="text"
						text={$currentUser.status_text}
						class="text-duvet-ink2 truncate text-[12px] leading-[1.3]"
					/>
				{:else}
					<span class="text-duvet-ink2 truncate text-[12px] leading-[1.3]">{myStatusLabel}</span>
				{/if}
			</span>
			<ChevronsUpDownIcon class="text-duvet-ink2 size-3.5 shrink-0" aria-hidden="true" />
		</StatusMenu>
		<ProfileControls />
	</div>
{/if}
