// Reduced motion (#821): as picked in Appearance, or as the system asks while the pick is System. app.css's
// motion-reduce: and motion-safe: variants read <html>'s class, which follows the pick; what moves in script asks
// reducedMotion(). A plain module, not runes, so Bun's tests load it as it is, as the components that move things (a
// Disclosure, a reaction's count) import it; reads are reactive through createSubscriber, as lib/i18n.ts's are.
import { prefersReducedMotion } from "svelte/motion";
import { createSubscriber } from "svelte/reactivity";
import type { TransitionConfig } from "svelte/transition";

/** The motion the user picked, saved on this device. app.html's inline script reads it too, before anything paints. */
export const MOTION_KEY = "duvet.motion.v1";

/** System follows the system's reduced-motion setting; reduce keeps what moves still; full lets it move. */
export type MotionPref = "system" | "reduce" | "full";

/**
 * The classes on <html> that say a pick other than System, which app.css's motion-reduce: and motion-safe: variants
 * read before the system's setting. app.html's script writes them as `duvet-${pref}-motion`.
 */
export const MOTION_CLASSES = { reduce: "duvet-reduce-motion", full: "duvet-full-motion" } as const;

export function parseMotionPref(raw: string | null): MotionPref {
	return raw === "reduce" || raw === "full" ? raw : "system";
}

/** Whether what moves keeps still: as picked, or as the system asks while the pick is System. */
export function resolveMotion(pref: MotionPref, systemReduces: boolean): boolean {
	return pref === "system" ? systemReduces : pref === "reduce";
}

function readSaved(): MotionPref {
	try {
		return parseMotionPref(localStorage.getItem(MOTION_KEY));
	} catch {
		return "system";
	}
}

let pref: MotionPref = typeof window === "undefined" ? "system" : readSaved();

// What reads the pick from an effect or a template runs again when it changes: changed() tells them.
let changed = () => {};
const track = createSubscriber((update) => {
	changed = update;
	return () => (changed = () => {});
});

/** The motion picked in Appearance. <html>'s class follows it, which app.html's script sets first. */
export function motionPref(): MotionPref {
	track();
	return pref;
}

export function setMotionPref(next: MotionPref) {
	pref = next;
	try {
		localStorage.setItem(MOTION_KEY, next);
	} catch {
		// no storage: the pick lasts until the app closes
	}
	if (typeof document !== "undefined") {
		const classes = document.documentElement.classList;
		classes.toggle(MOTION_CLASSES.reduce, next === "reduce");
		classes.toggle(MOTION_CLASSES.full, next === "full");
	}
	changed();
}

/**
 * Whether what moves keeps still, as the pick and the system say: what moves in script asks this, where app.css's
 * variants don't reach. An effect or a template that asks runs again when either changes.
 */
export function reducedMotion(): boolean {
	return resolveMotion(motionPref(), prefersReducedMotion.current);
}

/** Whether the system asks for reduced motion, whatever the pick: what follows that setting on its own (an SVG's own
 * media query) keeps still then. */
export function systemReducesMotion(): boolean {
	return prefersReducedMotion.current;
}

/** A Svelte transition's duration (transition:, in:, out:): none while motion is reduced, so what it moves is simply
 * there, or gone. */
export function motionMs(ms: number, reduced: boolean = reducedMotion()): number {
	return reduced ? 0 : ms;
}

/** How long `held` keeps a closing panel's content: longer than any exit of app.css's (--animate-*-out). */
export const HELD_MS = 400;

/** An out: transition that moves nothing (#822): what it is on stays as it was while a closing panel leaves. bits-ui
 * keeps a closing panel until its exit animation has ended, and what a panel shows often goes as it closes (a dialog's
 * question); a block that is leaving doesn't update. So a panel's content goes in `{#if open}`, with this on its
 * wrapper, and the panel's removal ends it sooner. A menu kept mounted while it leaves (forceMount) holds its layer by
 * an empty mark with this, until its exit is over. */
export function held(_node: Element): TransitionConfig {
	return { duration: motionMs(HELD_MS) };
}
