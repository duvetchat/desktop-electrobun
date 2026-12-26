import { describe, expect, test } from "bun:test";
import { FetchError } from "$lib/api/api";
import { bytesBase64 } from "$lib/staged-images";
import { backUpByHand } from "./backup-by-hand";

const DAY = "2026-11-29";

/** An API that holds a day's copies in turn, and refuses an upload that doesn't name the one there (409, `current`). */
function stack(...copies: string[]) {
	const asked: string[] = [];
	let there = copies.shift() ?? null;
	const taken = () => {
		const data = { error: "another segment holds this day", current: there };
		return new FetchError("refused", {}, { status: 409, statusText: "Conflict", data, headers: new Headers() });
	};
	return {
		asked,
		api: {
			async putSegment(_conversation: string, day: string, _segment: Blob, replaces: string | null) {
				asked.push(`put ${day} over ${replaces}`);
				if (there !== replaces) throw taken();
				const next = copies.shift();
				if (next !== undefined) {
					there = next;
					throw taken();
				}
				return { id: "by-hand" };
			},
			async segment(id: string) {
				asked.push(`get ${id}`);
				return new TextEncoder().encode(id);
			},
		},
		host: {
			async handle<T>(command: { cmd: string; data?: string }): Promise<T> {
				asked.push(command.data === undefined ? command.cmd : `${command.cmd} ${atob(command.data)}`);
				const built: unknown = { data: bytesBase64(new Uint8Array([1])), complete: true, version: 7 };
				// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- What the core answers is the caller's to say.
				return built as T;
			},
		},
	};
}

describe("a day backed up by hand", () => {
	test("goes up once where the API holds none, and is confirmed", async () => {
		const { api, host, asked } = stack();
		await backUpByHand(host, api, "dm", DAY, []);
		expect(asked).toEqual(["backup_segment", `put ${DAY} over null`, "backup_uploaded"]);
	});

	test("takes in the copy the engine sent up at midnight, and goes in its place", async () => {
		const { api, host, asked } = stack("engines");
		await backUpByHand(host, api, "dm", DAY, []);
		expect(asked).toEqual([
			...["backup_segment", `put ${DAY} over null`, "get engines", "backup_import engines"],
			...["backup_segment", `put ${DAY} over engines`, "backup_uploaded"],
		]);
	});

	test("gives up on a day that keeps changing, and confirms nothing", async () => {
		const { api, host, asked } = stack("one", "two", "three", "four");
		await expect(backUpByHand(host, api, "dm", DAY, [])).rejects.toThrow("refused");
		expect(asked.filter((ask) => ask.startsWith("put"))).toHaveLength(3);
		expect(asked).not.toContain("backup_uploaded");
	});
});
