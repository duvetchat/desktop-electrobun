// A day of a conversation backed up by hand, for one that goes on yet, which the device's engine leaves (its messages are
// dated by the real API's clock): its segment as the core builds it, confirmed once the API took it. A copy the API has
// of the day already (the engine's own, when a UTC midnight passed since the message) is taken in first, and the day
// built again in its place, as the engine does with one it doesn't know (Backups' uploadDay).
import { base64Bytes } from "$lib/activity-thumbnail";
import type { E2eApi } from "$lib/api/e2e";
import { bytesBase64 } from "$lib/staged-images";
import { holding } from "../engine/backup";
import type { CoreHost } from "../host";

/** The copies of a day another upload may put there meanwhile, before it's given up. */
const ROUNDS = 3;

export async function backUpByHand(
	host: Pick<CoreHost, "handle">,
	api: Pick<E2eApi, "putSegment" | "segment">,
	conversation: string,
	day: string,
	deleted: string[],
): Promise<void> {
	let replaces: string | null = null;
	for (let round = 1; ; round++) {
		const built: { data: string; complete: boolean; version: number } = await host.handle({
			...{ cmd: "backup_segment", conversation_id: conversation, day, deleted },
		});
		try {
			await api.putSegment(conversation, day, new Blob([base64Bytes(built.data)]), replaces);
		} catch (error) {
			const current = holding(error);
			if (current === undefined || round >= ROUNDS) throw error;
			replaces = current;
			await host.handle({ cmd: "backup_import", data: bytesBase64(await api.segment(current)), deleted });
			continue;
		}
		const { complete, version } = built;
		await host.handle({ cmd: "backup_uploaded", conversation_id: conversation, day, complete, version });
		return;
	}
}
