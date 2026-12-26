<script lang="ts">
	import type { Snippet } from "svelte";
	import {
		UserPlus,
		UserCheck,
		Loader2,
		RotateCcw,
		UserMinus,
		Ban,
		MessageCircle,
		ShieldCheck,
		Pencil,
	} from "@lucide/svelte";
	import { Popover } from "bits-ui";
	import { scale } from "svelte/transition";
	import { cubicIn } from "svelte/easing";
	import { motionMs } from "$lib/motion";
	import {
		userStatusToString,
		type ChosenStatus,
		type GatewaySpace,
		type MemberOnSidebar,
		type Role,
	} from "$lib/types";
	import {
		conversations,
		currentUser,
		everyEmoji,
		friends,
		pendingFriendRequests,
		sentFriendRequests,
		userActivities,
	} from "$lib/stores.svelte";
	import { BADGES } from "$lib/badges";
	import { assignRoleToMember, removeRoleFromMember } from "$lib/api/roles";
	import { sendFriendRequest, getSentRequests, acceptFriendRequest } from "$lib/api/friends";
	import { rememberFriendStatuses } from "$lib/api/ws/connection";
	import { Permission, canManageRoleAt, hasSpacePermission } from "$lib/permissions";
	import { banRequest, kickFromSpace, moderationOf } from "$lib/moderation";
	import { chatWith } from "$lib/member-actions";
	import { canChatWith, canVerify, tiesOf } from "$lib/member-menu";
	import { chooseMyStatus } from "$lib/my-status";
	import { settingsRequest } from "$lib/settings-sections";
	import { STATUS_CHOICES, chosenStatus } from "$lib/status";
	import { contactOf } from "$lib/e2e/engine.svelte";
	import { encryption, safetyNumberRequest } from "$lib/e2e/encryption.svelte";
	import { t } from "$lib/i18n";
	import VerifiedMark from "$lib/components/e2e/VerifiedMark.svelte";
	import UserAvatar from "$lib/components/UserAvatar.svelte";
	import { presenceCut } from "$lib/components/ui/cut-outs";
	import ActivityList from "$lib/components/ActivityList.svelte";
	import ProfileBio from "$lib/components/ProfileBio.svelte";
	import CustomStatus from "$lib/components/CustomStatus.svelte";
	import { customStatusLabel, customStatusRequest } from "$lib/custom-status";
	import StatusDot from "$lib/components/StatusDot.svelte";
	import OverlayLayer from "$lib/components/OverlayLayer.svelte";
	import Tooltip from "$lib/components/ui/Tooltip.svelte";
	import { FLOATING_CARD, menuItemClass } from "$lib/components/ui/recipes";

	let {
		member,
		spaceId = null,
		space = null,
		side = "left",
		open = false,
		onOpenChange = () => {},
		triggerClass = "",
		onRemoveMember = undefined,
		anchor = null,
		children,
	}: {
		member: MemberOnSidebar;
		spaceId?: string | null;
		space?: GatewaySpace | null;
		side?: "left" | "right" | "top" | "bottom";
		open?: boolean;
		onOpenChange?: (open: boolean) => void;
		triggerClass?: string;
		onRemoveMember?: (userId: string) => void;
		/** What it opens beside, for one that opens by other means than a click on its children, and then has none. */
		anchor?: HTMLElement | null;
		children?: Snippet;
	} = $props();

	// Whether it's open, as its owner says (open) or as its trigger opens and closes it: its portal mounts only then, and
	// while its card leaves (#822), as bits-ui's Portal mounts what it holds as it's created, open or not, under every
	// author and member row (#319). bits-ui takes the card away once its exit has ended.
	let shown = $derived(open);
	let card = $state<HTMLElement | null>(null);
	let friendRequestState = $state<Record<string, "idle" | "loading" | "sent" | "error">>({});
	let togglingRoles = $state<Record<string, boolean>>({});

	// The user's own profile (#818): it has Edit profile where another's has its actions, and its status dot picks the
	// status the user shows, in a pill over the dot while the rest of the card dims (elisiei's design, Frame 4).
	const own = $derived(!!$currentUser && member.id === $currentUser.id);
	let picking = $state(false);
	let saving = $state(false);
	let pill = $state<HTMLElement | null>(null);
	const chosen = $derived(chosenStatus($currentUser?.status));
	const dim = $derived(picking ? "opacity-30" : "");

	// A press anywhere but the pill puts it away; one outside the card closes the card too, as it always has.
	$effect(() => {
		if (!picking) return;
		const away = (event: PointerEvent) => {
			if (pill && event.target instanceof Node && !pill.contains(event.target)) picking = false;
		};
		window.addEventListener("pointerdown", away, true);
		return () => window.removeEventListener("pointerdown", away, true);
	});

	async function pick(status: ChosenStatus) {
		if (saving) return;
		if (status !== chosen) {
			saving = true;
			await chooseMyStatus(status);
			saving = false;
		}
		picking = false;
	}

	// The member's badges, after their name (#818): today the app has one, Silly.
	const badges = $derived(BADGES.filter((b) => member.badges & b.flag));

	// Kick and Ban, when the API would let the user act on this member (moderationOf): in a space only.
	const moderation = $derived(spaceId ? moderationOf(space, member) : null);

	// Message, where a member's menu offers it (canChatWith): to someone the user has a direct conversation with or is
	// friends with, as the API starts one between friends only.
	const canMessage = $derived(
		!!$currentUser &&
			canChatWith(
				$currentUser.id,
				{ id: member.id, isBot: member.is_bot },
				tiesOf(member.id, $currentUser.id, {
					friends: $friends,
					received: $pendingFriendRequests,
					sent: $sentFriendRequests,
					conversations: $conversations,
				}),
			),
	);

	// Verify security number (Task 28), for whom a member's menu offers it (canVerify: a friend, or someone the user
	// shares a conversation with, whose identity the API serves them), while this device's encrypted conversations are
	// ready.
	const canVerifyThem = $derived(
		encryption.state.name === "ready" &&
			!!$currentUser &&
			canVerify(
				$currentUser.id,
				{ id: member.id, isBot: member.is_bot },
				tiesOf(member.id, $currentUser.id, {
					friends: $friends,
					received: $pendingFriendRequests,
					sent: $sentFriendRequests,
					conversations: $conversations,
				}),
			),
	);
	// Whether they're verified is the core's, as they're seen now: looked at as it opens (a changed key leaves its
	// notice).
	$effect(() => {
		if (shown && canVerifyThem) void contactOf(member.id);
	});

	const assignableRoles = $derived(
		space ? [...space.roles].filter((r) => r.id !== spaceId).sort((a, b) => b.position - a.position) : [],
	);

	function intToHex(n: number | null | undefined): string {
		if (n == null) return "";
		return "#" + (n >>> 0).toString(16).padStart(6, "0");
	}

	function getMemberBannerStyle(m: MemberOnSidebar): string {
		const highest = [...m.roles]
			.filter((r) => r.color_from != null)
			.sort((a, b) => b.position - a.position)
			.at(0);
		if (!highest) return "background-color: color-mix(in oklab, var(--duvet-ink2) 50%, var(--duvet-card))";
		const from = intToHex(highest.color_from);
		if (highest.color_to == null) return `background-color: ${from}`;
		const to = intToHex(highest.color_to);
		const via = highest.color_via != null ? `, ${intToHex(highest.color_via)}` : "";
		return `background: linear-gradient(90deg, ${from}${via}, ${to})`;
	}

	function roleBadgeStyle(role: Role): string {
		if (role.color_from == null) return "background-color: var(--duvet-ink2)";
		const from = intToHex(role.color_from);
		if (role.color_to == null) return `background-color: ${from}`;
		const to = intToHex(role.color_to);
		const via = role.color_via != null ? `, ${intToHex(role.color_via)}` : "";
		return `background: linear-gradient(90deg, ${from}${via}, ${to})`;
	}

	// As the API checks it: the owner and Administrators pass, ManageRoles or not. Each role then takes being below the
	// user's highest one (canManageRoleAt), which Administrator doesn't pass.
	function currentUserCanManageRoles(): boolean {
		return !!space && hasSpacePermission(space, Permission.ManageRoles);
	}

	function isFriend(userId: string): boolean {
		const me = $currentUser;
		if (!me) return false;
		return $friends.some(
			(f) =>
				(f.sender_id === me.id && f.recipient_id === userId) || (f.sender_id === userId && f.recipient_id === me.id),
		);
	}

	function hasPendingRequest(userId: string): boolean {
		const me = $currentUser;
		if (!me) return false;
		return $pendingFriendRequests.some((r) => r.sender_id === userId && r.recipient_id === me.id);
	}

	async function handleSendFriendRequest(userId: string) {
		if (member.is_bot) return;
		friendRequestState[userId] = "loading";
		try {
			await sendFriendRequest(userId);
			friendRequestState[userId] = "sent";
			const sent = await getSentRequests();
			sentFriendRequests.set(sent);
		} catch {
			friendRequestState[userId] = "error";
		}
	}

	// Their request is accepted, as the Friends view does it: the API refuses one sent back while theirs waits.
	async function handleAcceptFriendRequest(userId: string) {
		const me = $currentUser;
		const request = $pendingFriendRequests.find((r) => r.sender_id === userId && r.recipient_id === me?.id);
		if (!request) return;
		friendRequestState[userId] = "loading";
		try {
			const friend = await acceptFriendRequest(request.id);
			pendingFriendRequests.update((reqs) => reqs.filter((r) => r.id !== request.id));
			rememberFriendStatuses([friend]);
			friends.update((list) => (list.some((f) => f.id === friend.id) ? list : [...list, friend]));
			friendRequestState[userId] = "idle";
		} catch {
			friendRequestState[userId] = "error";
		}
	}

	async function toggleMemberRole(m: MemberOnSidebar, roleId: string) {
		if (!spaceId) return;
		const key = `${m.id}-${roleId}`;
		const memberHasRole = m.roles.some((r) => r.id === roleId);
		togglingRoles[key] = true;
		try {
			if (memberHasRole) {
				await removeRoleFromMember(spaceId, roleId, m.member_id);
			} else {
				await assignRoleToMember(spaceId, roleId, m.member_id);
			}
		} catch (err) {
			console.error("Failed to toggle role:", err);
		} finally {
			togglingRoles[key] = false;
		}
	}

	// The round buttons over the banner's top right: the user's Edit profile, another's friend request, Message and
	// Verify security number.
	const ROUND =
		"bg-duvet-seg-thumb text-duvet-ink2 hover:text-duvet-ink grid size-8 place-items-center rounded-full transition-colors disabled:cursor-default motion-reduce:transition-none";
	const DONE = "bg-duvet-seg-thumb text-duvet-alive-text grid size-8 cursor-default place-items-center rounded-full";
	// A section of the card: About me, an activity, the roles. Raised over the card as the design's boxes are, under a
	// heading of the design's 12 px.
	const BOX = "bg-duvet-ink/7 rounded-lg p-2.5";
	const HEADING = "text-duvet-ink2 mb-1.5 text-left text-[12px] leading-[1.21] font-bold uppercase";
	// A custom status's thought bubble, as the design draws it (#818): one line, 33 px tall and 145 at most, its text as
	// far from its edges as the design's. Under it, each where the design puts it from the bubble's top: its lobe, hanging
	// from its foot's left end 1 px over the border it hides there, then a trail of circles toward the avatar.
	const BUBBLE =
		"bg-duvet-pill border-duvet-line flex h-[33px] max-w-[145px] items-center rounded-[12px] border pr-[10px] pl-[11px] text-left";
	const THOUGHT = [
		"top-[32px] left-[11px] h-[8.5px] w-[15px] rounded-b-full border-t-0",
		"top-[38px] left-[26px] size-[3px] rounded-full",
		"top-[41px] left-[17px] size-2.5 rounded-full",
		"top-[42px] left-[11px] size-1 rounded-full",
		"top-[48px] left-[10px] size-[7px] rounded-full",
	];
</script>

<Popover.Root
	{open}
	onOpenChange={(o) => {
		shown = o;
		onOpenChange(o);
	}}
	onOpenChangeComplete={(o) => {
		// Once its card has gone, not as it leaves: the card keeps its look to the end.
		if (!o) picking = false;
	}}
>
	<!-- A trigger says whose row it is, which a list's one right-click menu reads (MemberList, #423). -->
	{#if children}
		<Popover.Trigger class={triggerClass} data-member-id={member.id}>
			{@render children()}
		</Popover.Trigger>
	{/if}
	{#if shown || card}
		<Popover.Portal>
			<!-- Beside an anchor the focus isn't handed back as it closes: a press on a mention's chip focused the text around it,
			     a whole message or search result, and a focus there would scroll it into view, ring it, and have Enter edit it. -->
			<!-- In front of what it opened from, the members popover too (lib/overlay-layers.ts). Leaving, it takes no
			     presses: the page under it has them at once (#822). -->
			<OverlayLayer inert={!shown}>
				{#snippet children()}
					<Popover.Content
						bind:ref={card}
						customAnchor={anchor}
						onCloseAutoFocus={(e) => {
							if (anchor) e.preventDefault();
						}}
						onEscapeKeydown={(e) => {
							// Esc puts the status pill away first, and closes the card only after.
							if (!picking) return;
							e.preventDefault();
							picking = false;
						}}
						{side}
						align="start"
						sideOffset={10}
						collisionPadding={10}
						role="dialog"
						aria-label={t("people_profile_label", { name: member.username })}
						class="{FLOATING_CARD} animate-float-in data-[state=closed]:animate-float-out text-duvet-ink relative z-[1001] w-[352px] origin-(--bits-floating-transform-origin) rounded-[20px] outline-none"
					>
						{@const visibleRoles = member.roles.filter((role) => role.id !== spaceId)}
						<!-- The banner, fading into the card at its foot (#818). It covers the card's edge, 1 px out on three sides. A
						     picture rather than a background, so that one that moves keeps still with reduced motion
						     (lib/still-images.ts). -->
						<div
							class="peer/banner -mx-px -mt-px h-[132px] overflow-hidden rounded-t-[19px] [mask-image:linear-gradient(to_bottom,black_45%,transparent)] transition-[opacity,scale] duration-150 motion-safe:hover:scale-105 motion-reduce:transition-none {dim}"
							style={member.banner_url ? undefined : getMemberBannerStyle(member)}
						>
							{#if member.banner_url}
								<img src={member.banner_url} alt="" class="size-full object-cover" draggable="false" />
							{/if}
						</div>

						<div
							class="absolute top-[5px] right-[5px] z-20 flex gap-1.5 transition-opacity duration-150 motion-reduce:transition-none {dim}"
						>
							{#if own}
								<button
									class={ROUND}
									title={t("people_profile_edit")}
									aria-label={t("people_profile_edit")}
									onclick={() => {
										onOpenChange(false);
										settingsRequest.set({ section: "account", at: Date.now() });
									}}
								>
									<Pencil class="size-4" />
								</button>
							{:else}
								<!-- Their security number, to compare and verify (Task 28). -->
								{#if canVerifyThem}
									<button
										class={ROUND}
										title={t("e2e_verify_number")}
										aria-label={t("e2e_verify_number")}
										onclick={() => {
											// Whose it is, read before the card closes and lets go of them, as Message does.
											const { id, username } = member;
											onOpenChange(false);
											safetyNumberRequest.set({ id, name: username });
										}}
									>
										<ShieldCheck class="size-4" />
									</button>
								{/if}
								{#if $currentUser && !member.is_bot}
									{@const reqState = friendRequestState[member.id] ?? "idle"}
									{#if isFriend(member.id)}
										<button class={DONE} title={t("people_profile_friends")} disabled>
											<UserCheck class="size-4" />
										</button>
									{:else if hasPendingRequest(member.id)}
										<button
											class={ROUND}
											title={t("people_profile_accept")}
											onclick={() => handleAcceptFriendRequest(member.id)}
											disabled={reqState === "loading" || reqState === "sent"}
										>
											<UserPlus class="size-4" />
										</button>
									{:else if reqState === "sent"}
										<button class={DONE} title={t("people_profile_request_sent")} disabled>
											<UserCheck class="size-4" />
										</button>
									{:else}
										<button
											class={ROUND}
											title={reqState === "error" ? t("people_profile_retry") : t("people_profile_add_friend")}
											onclick={() => handleSendFriendRequest(member.id)}
											disabled={reqState === "loading"}
										>
											{#if reqState === "loading"}
												<Loader2 class="size-4 animate-spin" />
											{:else if reqState === "error"}
												<RotateCcw class="size-4" />
											{:else}
												<UserPlus class="size-4" />
											{/if}
										</button>
									{/if}
								{/if}
								<!-- Their direct conversation, opened as their menu's Message opens it (the app's page): the one there is,
								     or a new one. Whose it is, read before the card closes: what opens it for one person (a message's
								     author, a mention, someone in a voice room) lets go of them as it closes, and member went with them. -->
								{#if canMessage}
									<button
										class={ROUND}
										title={t("people_profile_message")}
										aria-label={t("people_profile_message")}
										onclick={() => {
											const { id } = member;
											onOpenChange(false);
											chatWith(id);
										}}
									>
										<MessageCircle class="size-4" />
									</button>
								{/if}
							{/if}
						</div>

						<div class="relative px-[26px] pb-[26px]">
							<!-- The avatar, 100 px in a ring of the card's colour, over the banner's foot, with its status dot: the user's
							     own picks their status. -->
							<div
								class="border-duvet-pop-ring bg-duvet-pop-ring absolute -top-[55px] left-[21px] rounded-full border-[5px] transition-opacity duration-150 in-peer-hover/banner:opacity-0 motion-reduce:transition-none {dim}"
							>
								<UserAvatar
									src={member.avatar_url}
									name={member.username}
									size={100}
									cut={presenceCut(100, { right: -4, bottom: 7 }, member.mobile_only)}
								/>
								{#if own}
									<button
										class="absolute right-1 -bottom-[7px] rounded-full"
										title={t("people_profile_status")}
										aria-label={t("people_profile_status")}
										aria-expanded={picking}
										onclick={() => (picking = !picking)}
									>
										<StatusDot status={member.status} mobileOnly={member.mobile_only} avatar={100} />
									</button>
								{:else}
									<!-- Coloured as every status dot (statusDotClass, lib/status.ts); the gap round it, cut out of the
									     avatar, is the card's colour, as the ring round the avatar is (#773). -->
									<StatusDot
										status={member.status}
										mobileOnly={member.mobile_only}
										avatar={100}
										class="absolute right-1 -bottom-[7px]"
									/>
								{/if}
							</div>

							<!-- Their custom status, a thought over the avatar's top right (#818), whole in its tooltip as a long one is
							     cut. The user's own opens what edits it, as the status menu's Edit custom status does. -->
							{#if member.status_text || member.status_emoji}
								{@const label = customStatusLabel(member, $everyEmoji)}
								<div
									class="{own
										? 'group/thought'
										: ''} absolute -top-[66px] left-[124px] z-10 transition-opacity duration-150 motion-reduce:transition-none {dim}"
								>
									{#snippet said()}
										<CustomStatus
											text={member.status_text}
											emoji={member.status_emoji}
											class="text-duvet-ink/90 block min-w-0 truncate text-[10px] leading-[1.21] font-medium select-text"
										/>
									{/snippet}
									{#if own}
										<button
											class="{BUBBLE} group-hover/thought:bg-duvet-seg-thumb transition-colors motion-reduce:transition-none"
											title={label}
											aria-label={t("status_custom_menu", { state: "set" })}
											onclick={() => {
												onOpenChange(false);
												customStatusRequest.set(true);
											}}
										>
											{@render said()}
										</button>
									{:else}
										<div class={BUBBLE} title={label}>{@render said()}</div>
									{/if}
									{#each THOUGHT as piece}
										<span
											class="bg-duvet-pill border-duvet-line group-hover/thought:bg-duvet-seg-thumb pointer-events-none absolute border transition-colors motion-reduce:transition-none {piece}"
										></span>
									{/each}
								</div>
							{/if}

							{#if picking}
								<!-- The statuses the user can choose, the first over the dot: four of them, 145 px across, as the frame. -->
								<div
									bind:this={pill}
									role="radiogroup"
									aria-label={t("people_profile_status")}
									out:scale={{ start: 0.97, duration: motionMs(140), easing: cubicIn }}
									class="bg-duvet-pill border-duvet-line shadow-duvet-float animate-float-in absolute top-[19px] left-[86px] z-30 flex h-[41px] items-center gap-1.5 rounded-full border pr-[10px] pl-[7px]"
								>
									{#each STATUS_CHOICES as choice (choice.status)}
										<Tooltip text={t(choice.label)} side="top">
											{#snippet trigger(props)}
												<button
													{...props}
													role="radio"
													aria-checked={choice.status === chosen}
													aria-label={t(choice.label)}
													class="grid size-[27px] place-items-center rounded-full"
													disabled={saving}
													onclick={() => pick(choice.status)}
												>
													<StatusDot status={userStatusToString(choice.status)} alone="pick" />
												</button>
											{/snippet}
										</Tooltip>
									{/each}
								</div>
							{/if}

							<div class="pt-[63px] transition-opacity duration-150 motion-reduce:transition-none {dim}">
								<div class="flex items-center gap-1.5">
									<h2
										class="text-duvet-ink min-w-0 text-[24px] leading-[1.2] font-semibold tracking-[-0.012em] break-words select-text"
									>
										{member.username}
										{#if encryption.contacts.verified[member.id]}
											<VerifiedMark class="ml-0.5 align-[-3px]" />
										{/if}
									</h2>
									{#if badges.length}
										<div class="flex shrink-0 gap-1">
											{#each badges as badge (badge.flag)}
												<img src={badge.icon} alt={badge.name} title={badge.name} class="size-6 rounded-md" />
											{/each}
										</div>
									{/if}
								</div>
								<p class="text-duvet-ink2 mt-0.5 text-[15px] leading-[1.21] font-medium select-text">
									@{member.raw_username}
								</p>
							</div>

							<!-- What's under the name stays in the window: its sections scroll in what the window leaves, less the
							     banner, the name and Kick and Ban. -->
							<div
								class="mt-[22px] flex max-h-[max(160px,calc(100vh-400px))] flex-col gap-3.5 overflow-y-auto transition-opacity duration-150 motion-reduce:transition-none {dim}"
							>
								{#if member.bio}
									<section class={BOX}>
										<h3 class={HEADING}>
											{t("people_profile_about")}
										</h3>
										<ProfileBio bio={member.bio} textSize="text-[11px] leading-[1.21]" />
									</section>
								{/if}

								<ActivityList activities={$userActivities[member.id]} />

								{#if visibleRoles.length > 0}
									<section class={BOX}>
										<h3 class={HEADING}>
											{t("people_profile_roles")}
										</h3>
										<div class="flex flex-wrap gap-1">
											{#each visibleRoles as role (role.id)}
												<div class="bg-duvet-secondary-fill rounded-chip flex h-[22px] w-max items-center gap-1.5 px-2">
													<div class="size-[9px] rounded-full" style={roleBadgeStyle(role)}></div>
													<span class="text-duvet-ink text-[11.5px] font-medium">{role.name}</span>
												</div>
											{/each}
										</div>
									</section>
								{/if}

								{#if currentUserCanManageRoles() && space && assignableRoles.length > 0}
									<section class={BOX}>
										<h3 class={HEADING}>
											{t("people_profile_assign_roles")}
										</h3>
										<div class="flex max-h-32 flex-wrap gap-1 overflow-y-auto">
											{#each assignableRoles as role (role.id)}
												{@const memberHasRole = member.roles.some((mr) => mr.id === role.id)}
												{@const toggleKey = `${member.id}-${role.id}`}
												{@const manageable = canManageRoleAt(space, role.position)}
												<button
													class="rounded-chip flex h-[22px] w-fit items-center px-2 text-[11.5px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none {memberHasRole
														? 'bg-duvet-chosen text-duvet-chosen-ink'
														: 'bg-duvet-secondary-fill text-duvet-ink hover:bg-duvet-hover-strong'}"
													onclick={() => toggleMemberRole(member, role.id)}
													disabled={togglingRoles[toggleKey] || !manageable}
													title={manageable ? undefined : t("people_profile_role_locked")}
												>
													<div class="flex items-center gap-1.5">
														<div class="size-[9px] rounded-full" style={roleBadgeStyle(role)}></div>
														<span class="flex-1 text-left">{role.name}</span>
														{#if memberHasRole}
															<span class="text-xxs">✓</span>
														{/if}
													</div>
												</button>
											{/each}
										</div>
									</section>
								{/if}
							</div>

							{#if moderation}
								<div
									class="border-duvet-line mt-3 flex flex-col gap-0.5 border-t pt-2 transition-opacity duration-150 motion-reduce:transition-none {dim}"
								>
									{#if moderation.kick}
										<button
											class="{menuItemClass(true)} hover:bg-duvet-accent-tint"
											onclick={() => {
												const { target } = moderation;
												onOpenChange(false);
												void kickFromSpace(target);
											}}
										>
											<UserMinus size={16} class="shrink-0" />
											<span class="truncate">{t("people_kick_member", { name: member.username })}</span>
										</button>
									{/if}
									{#if moderation.ban}
										<button
											class="{menuItemClass(true)} hover:bg-duvet-accent-tint"
											onclick={() => {
												banRequest.set(moderation.target);
												onOpenChange(false);
											}}
										>
											<Ban size={16} class="shrink-0" />
											<span class="truncate">{t("people_ban_member", { name: member.username })}</span>
										</button>
									{/if}
								</div>
							{/if}

							{#if onRemoveMember && $currentUser && member.id !== $currentUser.id}
								<div class="border-duvet-line mt-3 border-t pt-2">
									<button
										class="{menuItemClass(true)} hover:bg-duvet-accent-tint"
										onclick={() => {
											onRemoveMember!(member.id);
											onOpenChange(false);
										}}
									>
										{t("people_remove_from_group")}
									</button>
								</div>
							{/if}
						</div>
					</Popover.Content>
				{/snippet}
			</OverlayLayer>
		</Popover.Portal>
	{/if}
</Popover.Root>
