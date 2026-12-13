<script lang="ts">
	import { claimLayer, layerStyle, releaseLayer } from "$lib/overlay-layers";
	import { onMount } from "svelte";
	import { Users } from "@lucide/svelte";
	import { Popover } from "bits-ui";
	import type { GatewaySpace, MemberOnSidebar } from "$lib/types";
	import type { MembersKind } from "$lib/layout-prefs";
	import { layoutPrefs } from "$lib/layout-prefs.svelte";
	import { membersLabel, onlineCount } from "$lib/members";
	import { onOpenElsewhere } from "$lib/stores.svelte";
	import { ensureMembers } from "$lib/stores/member-pages.svelte";
	import { spaceMembers } from "$lib/components/MemberList.svelte";
	import MembersPanel from "$lib/components/MembersPanel.svelte";
	import { FLOATING_CARD, iconButtonClass } from "$lib/components/ui/recipes";
	import { t } from "$lib/i18n";

	// The members of a room, or of a group, in a pane's bar: the members' icon alone, an icon button the size and look
	// of the pin's beside it. It had the word too, which made it too big a button for what it does (#776), and a few of
	// the members' faces before that, which read as people to press rather than as the list's button. Its name and its
	// tooltip say what it is. Beside a Space's text room or a group, in a pane with room for it, it opens and closes the
	// members column at the pane's right (#409); anywhere else (a voice room, a DM, a narrow pane) it opens the member
	// list in a popover. Either way the button loads the Space's first page of members as soon as it shows, for the
	// count its name says and the list it opens.
	let {
		space = null,
		channelId,
		members: given = undefined,
		title = undefined,
		onRemoveMember = undefined,
		onMention = undefined,
		column = undefined,
		open = $bindable(false),
	}: {
		/** The room's Space. A group passes its members instead. */
		space?: GatewaySpace | null;
		/** The room or the conversation whose typing the rows show. */
		channelId: string;
		/** A group's members: they are all there, so nothing is paged. */
		members?: MemberOnSidebar[];
		/** The popover's heading: a group's name; without one, Members. */
		title?: string;
		/** Removes a member from a group, for its owner. */
		onRemoveMember?: (userId: string) => Promise<void>;
		/** Mentions a member in the chat's message box. */
		onMention?: (userId: string) => void;
		/** The kind of chat whose members column it opens and closes, while its pane has room for one (membersColumnOf).
		 * Without one, it opens the popover. */
		column?: MembersKind;
		open?: boolean;
	} = $props();

	const members = $derived(given ?? spaceMembers(space));
	const online = $derived(onlineCount(members));
	const pagedSpaceId = $derived(given === undefined ? (space?.id ?? null) : null);
	const heading = $derived(title ?? t("people_members_title"));
	// Whether the column of its kind of chat is open, as the layout prefs keep it across chats and reloads.
	const columnOpen = $derived(column !== undefined && layoutPrefs.membersColumn[column]);

	$effect(() => {
		if (pagedSpaceId) void ensureMembers(pagedSpaceId);
	});

	function toggleColumn() {
		if (column) layoutPrefs.membersColumn[column] = !layoutPrefs.membersColumn[column];
	}

	// A pane that grows wide enough for the column takes the list there: an open popover closes, rather than open again
	// by itself once the pane narrows.
	$effect(() => {
		if (column) open = false;
	});

	// A member's menu in the popover opens their chat (Message, Call) elsewhere: the popover closes first, as the pins
	// list does. Their Mention puts the focus in the message box, which the popover would keep: it closes first too.
	onMount(() => onOpenElsewhere(() => (open = false)));
	const mention = $derived(
		onMention
			? (userId: string) => {
					open = false;
					onMention(userId);
				}
			: undefined,
	);

	// What opens last is in front, whatever opened it (lib/overlay-layers.ts), and it keeps its layer while its panel
	// leaves (#822): bits-ui takes the panel away once its exit has ended.
	let panel = $state<HTMLElement | null>(null);
	const shown = $derived(open || panel !== null);
	const layer = $derived(shown ? claimLayer() : 0);
	$effect(() => {
		const mine = layer;
		if (mine) return () => releaseLayer(mine);
	});
</script>

{#if column}
	<!-- Pressed while the column is open, with the look its popover gives it while open. Its tooltip says what a press
	     does: shows the members, or hides them. -->
	<button
		type="button"
		class={iconButtonClass("md", columnOpen)}
		aria-label={membersLabel(online)}
		aria-pressed={columnOpen}
		title={columnOpen ? t("people_members_hide") : t("people_members_show")}
		onclick={toggleColumn}
	>
		<Users size={16} />
	</button>
{:else}
	<Popover.Root bind:open>
		<!-- Its tooltip is its name, as the pin's is: with no word beside the icon, it says what the button is. -->
		<Popover.Trigger class={iconButtonClass("md", open)} aria-label={membersLabel(online)} title={membersLabel(online)}>
			<Users size={16} />
		</Popover.Trigger>
		<Popover.Portal>
			{#if layer}
				<!-- The panel's positioner takes no layer of its own: this holds it, at the overlay's (lib/overlay-layers.ts).
				     Leaving, it takes no presses: the page under it has them at once (#822). -->
				<div class="fixed top-0 left-0" style={layerStyle(layer)} inert={!open}>
					<Popover.Content
						bind:ref={panel}
						side="bottom"
						align="end"
						sideOffset={8}
						collisionPadding={10}
						updatePositionStrategy="always"
						role="dialog"
						aria-label={heading}
						class="{FLOATING_CARD} animate-float-in data-[state=closed]:animate-float-out text-duvet-ink z-[1000] flex max-h-[min(560px,72vh)] w-[min(340px,calc(100vw-20px))] origin-(--bits-floating-transform-origin) flex-col overflow-hidden rounded-[20px] outline-none"
					>
						<MembersPanel
							{members}
							spaceId={pagedSpaceId}
							{space}
							{channelId}
							title={heading}
							{onRemoveMember}
							onMention={mention}
						/>
					</Popover.Content>
				</div>
			{/if}
		</Popover.Portal>
	</Popover.Root>
{/if}
