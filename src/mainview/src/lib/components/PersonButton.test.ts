import { expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { MemberOnSidebar } from "$lib/types";
import { tags, type Tag } from "./server-render";

// UserAvatar draws with facehash-sv, whose package names its entry for the "svelte" condition alone, which Bun doesn't read.
const facehash = await import(join(import.meta.dir, "../../../node_modules/facehash-sv/dist/index.js"));
void mock.module("facehash-sv", () => facehash);
// The stores' .svelte.ts modules the row imports use $state, which only Svelte's compiler knows: the value itself here.
Object.assign(globalThis, { $state: <T>(value: T) => value });
const { default: PersonButton } = await import("./PersonButton.svelte");
const list = readFileSync(join(import.meta.dir, "MemberList.svelte"), "utf8");

function member(status: MemberOnSidebar["status"]): MemberOnSidebar {
	return {
		id: "0192d3e0-0000-7000-8000-000000000001",
		member_id: "0192d3e0-0000-7000-8000-000000000002",
		username: "dave",
		raw_username: "dave",
		avatar_url: null,
		banner_url: null,
		status,
		mobile_only: false,
		badges: 0,
		is_bot: false,
		is_owner: false,
		roles: [],
		bio: "",
		status_text: null,
		status_emoji: null,
	};
}

// A presence dot, as StatusDot draws one: a round box ringed in the colour of what's behind it.
const isDot = (tag: Tag) => /(^|\s)border-current(\s|$)/.test(tag.attributes.class ?? "");
const dotsOf = async (status: MemberOnSidebar["status"], offlineDot?: boolean) =>
	(await tags(PersonButton, { member: member(status), statusClass: "text-duvet-bg", offlineDot })).filter(isDot);

// #773: the members column leaves an offline member's dot out, as its Offline heading already says so; the Friends
// page, which doesn't ask for that, keeps it, and every other status keeps its dot in both.
test("the members column draws no dot for an offline member, and the friends page still does", async () => {
	expect(list).toContain("offlineDot={false}");
	expect(await dotsOf("offline", false)).toEqual([]);
	expect(await dotsOf("offline")).toHaveLength(1);
	for (const status of ["online", "idle", "dnd"] as const) {
		expect({ status, dots: (await dotsOf(status, false)).length }).toEqual({ status, dots: 1 });
		expect({ status, dots: (await dotsOf(status)).length }).toEqual({ status, dots: 1 });
	}
});
