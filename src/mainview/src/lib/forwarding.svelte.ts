// A message's forwards as their dialog has them (ForwardDialog.svelte, #375): sent to each chat, tried again where they
// failed, and closed, whatever is still on its way. How each one goes is forward.ts's.
import { deliverAll, deliveryTo, type Delivery, type ForwardSender, type ForwardTarget } from "$lib/forward";

export class Forwarding {
	/** Each chat's forward, as its row shows it. */
	deliveries = $state<Delivery[]>([]);
	/** Whether they're on their way. */
	sending = $state(false);
	readonly #sender: ForwardSender;
	/** What's on its way, and what stops it. */
	#run: { stop: AbortController; done: Promise<void> } | null = null;

	constructor(targets: ForwardTarget[], sender: ForwardSender) {
		this.deliveries = targets.map(deliveryTo);
		this.#sender = sender;
	}

	/**
	 * Sends it to every chat it hasn't gone to yet: all of them at first, then, for Try again, those that failed. Whether
	 * it got to them all, and wasn't closed meanwhile.
	 */
	async send(): Promise<boolean> {
		if (this.#run) return false;
		const stop = new AbortController();
		this.sending = true;
		this.#run = { stop, done: deliverAll(this.deliveries, this.#sender, stop.signal) };
		await this.#run.done;
		this.#run = null;
		this.sending = false;
		return !stop.signal.aborted && this.deliveries.every(({ status }) => status === "sent");
	}

	/**
	 * Ends it, as the dialog goes: what hasn't gone stops, what's already on its way ends behind, and what this device
	 * was still asked to send to a conversation is let go of. The chats it went to that the user has to be told of: after
	 * a Cancel, every one it got to; else those whose row says it failed, their answers lost.
	 */
	async close(): Promise<ForwardTarget[]> {
		const run = this.#run;
		run?.stop.abort();
		await run?.done;
		const told = await Promise.all(
			this.deliveries.map(async (delivery) => (await this.#sender.letGo(delivery)) || (!!run && delivery.forwarded)),
		);
		return this.deliveries.filter((_, i) => told[i]).map(({ target }) => target);
	}
}
