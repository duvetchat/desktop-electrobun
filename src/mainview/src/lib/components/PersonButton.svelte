<script lang="ts">
	import type { Snippet } from "svelte";
	import { Crown as CrownSimpleIcon, Mic as MicIcon } from "@lucide/svelte";
	import MemberBanner from "$lib/components/MemberBanner.svelte";
	import MemberProfilePopover from "$lib/components/MemberProfilePopover.svelte";
	import StatusDot from "$lib/components/StatusDot.svelte";
	import StatusEmoji from "$lib/components/StatusEmoji.svelte";
	import UserAvatar from "$lib/components/UserAvatar.svelte";
	import { cutOut, presenceCut } from "$lib/components/ui/cut-outs";
	import { t } from "$lib/i18n";
	import type { GatewaySpace, MemberOnSidebar } from "$lib/types";

	// A person's row, as the button that opens their profile (#357, S-34 members and S-38 friends): their avatar with
	// their presence (or their typing), their name with a Space's badges, and the line the caller gives under it. The
	// members column and the friends page share it; each says its size, its ground and what the line says.
	let {
		member,
		spaceId = null,
		space = null,
		side = "left",
		open = false,
		onOpenChange = () => {},
		onRemoveMember = undefined,
		triggerClass = "",
		size = "sm",
		banner = false,
		badges = false,
		statusEmoji = false,
		typing = false,
		recording = false,
		dimOffline = false,
		offlineDot = true,
		nameStyle = "",
		subtitle = undefined,
	}: {
		member: MemberOnSidebar;
		spaceId?: string | null;
		space?: GatewaySpace | null;
		side?: "left" | "right" | "top" | "bottom";
		open?: boolean;
		onOpenChange?: (open: boolean) => void;
		onRemoveMember?: (userId: string) => void;
		triggerClass?: string;
		/** The row's size: the members column's 35 px avatar (`sm`), or the friends page's 40 px one (`lg`). */
		size?: "sm" | "lg";
		/** The member's banner behind the row. */
		banner?: boolean;
		/** The BOT tag and the owner's crown, as a Space's members column shows them. */
		badges?: boolean;
		/** Their custom status's emoji after their name and tags, the whole status in its tooltip, as the members column
		 * shows it (#845). */
		statusEmoji?: boolean;
		/** The member is typing (or recording): the avatar says it in place of their presence. */
		typing?: boolean;
		recording?: boolean;
		/** An offline member's avatar and name dim, as the members column shows them. */
		dimOffline?: boolean;
		/** Whether an offline member's presence shows: the members column leaves it out, as its Offline heading already
		 * says so (#773). */
		offlineDot?: boolean;
		/** The name's colour, from the member's highest role. */
		nameStyle?: string;
		/** The line under the name: an activity, a handle. */
		subtitle?: Snippet;
	} = $props();

	const avatarSize = $derived(size === "lg" ? 40 : 35);
	const offline = $derived(member.status === "offline");
	// The presence, or the typing bubble, stands 2 px past the avatar's corner, with a gap round it cut out of the
	// avatar (#843): a row shows on its list's ground, hovered, picked and over a banner.
	const cut = $derived.by(() => {
		if (typing) {
			const [width, height] = [16, 12];
			const place = { x: avatarSize + 2 - width, y: avatarSize + 2 - height };
			return cutOut({ width: avatarSize, height: avatarSize }, [{ ...place, width, height, radius: height / 2 }]);
		}
		if (offline && !offlineDot) return undefined;
		return presenceCut(avatarSize, { right: 2, bottom: 2 }, member.mobile_only);
	});
</script>

<MemberProfilePopover {member} {spaceId} {space} {side} {open} {onOpenChange} {onRemoveMember} {triggerClass}>
	{#if banner}<MemberBanner src={member.banner_url} {offline} />{/if}

	<div class="relative flex min-w-0 flex-1 items-center gap-4">
		<div class="relative shrink-0 {dimOffline && offline ? 'opacity-60' : ''}">
			<UserAvatar src={member.avatar_url} name={member.username} size={avatarSize} {cut} />
			{#if typing}
				<span
					class="bg-duvet-secondary-fill absolute -right-0.5 -bottom-0.5 flex h-3 w-4 items-center justify-center gap-0.5 rounded-full border-2 border-transparent bg-clip-padding"
				>
					{#if recording}
						<MicIcon class="text-duvet-danger size-2 animate-pulse" />
					{:else}
						<span class="bg-duvet-ink2 animate-member-typing-bounce block size-0.5 rounded-full"></span>
						<span
							class="bg-duvet-ink2 animate-member-typing-bounce block size-0.5 rounded-full"
							style="animation-delay:0.2s"
						></span>
						<span
							class="bg-duvet-ink2 animate-member-typing-bounce block size-0.5 rounded-full"
							style="animation-delay:0.4s"
						></span>
					{/if}
				</span>
			{:else if offlineDot || !offline}
				<StatusDot
					status={member.status}
					mobileOnly={member.mobile_only}
					avatar={avatarSize}
					class="absolute -right-0.5 -bottom-0.5"
				/>
			{/if}
		</div>

		<div class="flex min-w-0 flex-1 flex-col {size === 'lg' ? 'leading-tight' : 'text-left'}">
			<span
				class="flex items-center gap-1 truncate {size === 'lg'
					? 'text-duvet-ink text-sm font-bold'
					: 'text-[13.5px] leading-5 font-semibold'}"
				style={nameStyle}
			>
				<span class="truncate">{member.username}</span>
				{#if badges && member.is_bot}
					<span
						class="bg-duvet-secondary-fill text-duvet-ink2 rounded-[5px] px-1 text-[9.5px] leading-[14px] font-bold tracking-[0.04em] [-webkit-text-fill-color:currentColor] {offline
							? 'opacity-60'
							: ''}">{t("people_tag_bot")}</span
					>
				{/if}
				{#if badges && member.is_owner}
					<CrownSimpleIcon class="text-duvet-crown size-[13px] shrink-0 {offline ? 'opacity-60' : ''}" />
				{/if}
				{#if statusEmoji}
					<StatusEmoji status={member} afterName class={offline ? "opacity-60" : ""} />
				{/if}
			</span>
			{#if subtitle}{@render subtitle()}{/if}
		</div>
	</div>
</MemberProfilePopover>
