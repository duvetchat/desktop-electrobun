// Pictures with reduced motion (#821). A picture that may move (a GIF, an animated WebP or PNG: an avatar, a banner, a
// Space's icon, a custom emoji, a sticker, an attachment, a link's picture, a GIF to pick) shows its first frame,
// drawn on a canvas put right before it, which takes its classes and style; app.css hides the picture, and shows it,
// moving, while the pointer is on what holds them both (the data-frozen rules). The browser draws an animated
// picture's first frame on a canvas (HTML's "default image"), whichever host it came from: one of another origin only
// taints the canvas, which still shows it. Nothing of this runs while motion isn't reduced: no canvas, observer or
// listener, and nothing kept per picture.
import { TWEMOJI_ASSETS } from "$lib/emoji";

/** On a picture kept still, which app.css hides. */
export const FROZEN = "data-frozen";
/** On the canvas that shows a picture's first frame. */
export const FRAME = "data-frozen-frame";
/** On a picture whose motion is its own component's (a default sticker, the viewer, the cropper): left as it is. */
export const OWN_MOTION = "data-own-motion";
/** On a picture whose type is known not to move (a JPEG attachment), so that it gets no canvas. */
export const STATIC = "data-static";

// What never moves; anything else may: a GIF, a WebP, a PNG (an APNG), an AVIF, or a picture whose type isn't said.
const STILL_TYPES = new Set(["image/jpeg", "image/jpg", "image/pjpeg", "image/svg+xml", "image/bmp", "image/x-icon"]);
const STILL_EXTENSIONS = new Set(["jpg", "jpeg", "jfif", "svg", "bmp", "ico"]);

/** Whether a picture of this type may move. */
export function typeMayMove(type: string): boolean {
	return !STILL_TYPES.has(type.trim().toLowerCase());
}

/**
 * Whether a picture at this address may move, by what the address says, at no cost: a data: URL by its type, any
 * other by its name's extension, and Twemoji's never. One that says nothing (an attachment's, an avatar's, a blob:)
 * may, and gets a canvas, which costs its drawn size and no request: telling it apart would take its bytes, which a
 * picture of another origin doesn't hand over.
 */
export function mayMove(src: string): boolean {
	if (!src) return false;
	if (src.startsWith("data:")) return typeMayMove(src.slice(5).split(/[;,]/, 1)[0] ?? "");
	if (src.startsWith(TWEMOJI_ASSETS)) return false;
	const path = src.split(/[?#]/, 1)[0] ?? "";
	const name = path.slice(path.lastIndexOf("/") + 1);
	const dot = name.lastIndexOf(".");
	return dot < 0 || !STILL_EXTENSIONS.has(name.slice(dot + 1).toLowerCase());
}

/** Where a picture is drawn in a box, in its CSS pixels, as object-fit and object-position place it. */
export function fitted(
	fit: string,
	position: string,
	picture: { width: number; height: number },
	box: { width: number; height: number },
): { x: number; y: number; width: number; height: number } {
	let { width, height } = box;
	if (fit !== "fill") {
		const contain = Math.min(box.width / picture.width, box.height / picture.height);
		const scale =
			fit === "cover"
				? Math.max(box.width / picture.width, box.height / picture.height)
				: fit === "none"
					? 1
					: fit === "scale-down"
						? Math.min(1, contain)
						: contain;
		width = picture.width * scale;
		height = picture.height * scale;
	}
	// Two sides, each a percentage or a length, as the page computes them; anything else (a calc()) centres it.
	const sides = position.trim().split(/\s+/);
	const [x, y] = sides.length === 2 ? sides : [];
	return { x: offset(x, box.width - width), y: offset(y, box.height - height), width, height };
}

// A side of object-position: a percentage of the room left, or a length; anything else centres it.
function offset(value: string | undefined, room: number): number {
	const side = /^(-?(?:\d+\.?\d*|\.\d+))(%|px)$/.exec(value ?? "");
	if (!side) return room / 2;
	const amount = Number(side[1]);
	return side[2] === "%" ? (room * amount) / 100 : amount;
}

// Each frame's picture, and each frozen picture's frame, while they're kept still.
const pictures = new WeakMap<object, HTMLImageElement>();
const frames = new WeakMap<object, HTMLCanvasElement>();

/** The picture a frame stands for, where the pointer is on a frame (a right-click's menu); else what's given. */
export function pictureOf<T>(el: T): T {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the picture is an element as the frame was
	return el && typeof el === "object" ? ((pictures.get(el) as T | undefined) ?? el) : el;
}

/** What shows of a picture: its frame while it's kept still, else the picture itself (where one is under a point). */
export function shownOf<T>(el: T): T {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the frame is an element as the picture is
	return el && typeof el === "object" ? ((frames.get(el) as T | undefined) ?? el) : el;
}

// Draws a picture's first frame in its canvas, whose content box is `box`: at the screen's density, no finer than the
// picture itself.
function draw(img: HTMLImageElement, canvas: HTMLCanvasElement, box: { width: number; height: number }) {
	const picture = { width: img.naturalWidth, height: img.naturalHeight };
	if (!picture.width || !picture.height) return;
	const { objectFit, objectPosition } = getComputedStyle(img);
	const place = fitted(objectFit, objectPosition, picture, box);
	const density = Math.min(window.devicePixelRatio || 1, picture.width / place.width, picture.height / place.height);
	canvas.width = Math.max(1, Math.round(box.width * density));
	canvas.height = Math.max(1, Math.round(box.height * density));
	const context = canvas.getContext("2d");
	if (!context) return;
	context.setTransform(canvas.width / box.width, 0, 0, canvas.height / box.height, 0, 0);
	context.drawImage(img, place.x, place.y, place.width, place.height);
}

// A frame looks as its picture does: its classes and style, its size and ratio for app.css's layout, and its name.
function dress(img: HTMLImageElement, canvas: HTMLCanvasElement) {
	canvas.className = img.className;
	canvas.style.cssText = img.style.cssText;
	canvas.style.setProperty("--frozen-width", `${img.naturalWidth}px`);
	canvas.style.setProperty("--frozen-ratio", `${img.naturalWidth} / ${img.naturalHeight}`);
	canvas.title = img.title;
	if (img.alt) {
		canvas.setAttribute("role", "img");
		canvas.setAttribute("aria-label", img.alt);
		canvas.removeAttribute("aria-hidden");
	} else {
		canvas.removeAttribute("role");
		canvas.removeAttribute("aria-label");
		canvas.setAttribute("aria-hidden", "true");
	}
}

/**
 * Keeps a document's pictures still, those there and those that load, until what it returns puts them all back. Not a
 * picture in a message being written (the message box's chips), nor one marked as its own (OWN_MOTION) or as not
 * moving (STATIC).
 */
export function keepPicturesStill(doc: Document): () => void {
	if (typeof MutationObserver === "undefined" || typeof ResizeObserver === "undefined") return () => {};
	const kept = new Map<HTMLImageElement, HTMLCanvasElement>();
	// The box each frame was last drawn for: a pointer that comes and goes hides and shows it, at the same size.
	const drawnFor = new WeakMap<HTMLCanvasElement, string>();

	const sizes = new ResizeObserver((entries) => {
		for (const { target, contentRect } of entries) {
			const img = pictures.get(target);
			if (!img || !(target instanceof HTMLCanvasElement) || !contentRect.width || !contentRect.height) continue;
			const size = `${contentRect.width}x${contentRect.height}`;
			if (drawnFor.get(target) === size) continue;
			drawnFor.set(target, size);
			draw(img, target, contentRect);
		}
	});

	const changes = new MutationObserver((records) => {
		for (const record of records) {
			const { target } = record;
			if (record.type === "attributes") {
				const canvas = target instanceof HTMLImageElement ? kept.get(target) : undefined;
				if (!canvas || !(target instanceof HTMLImageElement)) continue;
				// Another picture shows as it loads, and its load keeps it still again.
				if (record.attributeName === "src" || record.attributeName === "srcset") thaw(target);
				else {
					dress(target, canvas);
					drawnFor.delete(canvas);
					sizes.unobserve(canvas);
					sizes.observe(canvas);
				}
				continue;
			}
			for (const node of record.addedNodes) {
				if (node instanceof HTMLImageElement) freeze(node);
				else if (node instanceof Element) for (const img of node.querySelectorAll("img")) freeze(img);
			}
		}
		// What the page took away or moved: a frame goes with its picture, and stays right before it.
		for (const [img, canvas] of kept) {
			if (!img.isConnected) thaw(img);
			else if (canvas.nextSibling !== img) img.before(canvas);
		}
	});

	function freeze(img: HTMLImageElement) {
		if (kept.has(img) || !img.complete || !img.naturalWidth || !img.naturalHeight) return;
		if (img.closest(`[${OWN_MOTION}], [${STATIC}], [contenteditable]`) || !mayMove(img.currentSrc || img.src)) return;
		const canvas = doc.createElement("canvas");
		canvas.setAttribute(FRAME, "");
		dress(img, canvas);
		img.before(canvas);
		img.setAttribute(FROZEN, "");
		kept.set(img, canvas);
		pictures.set(canvas, img);
		frames.set(img, canvas);
		// Its first notice draws it, before the frame is painted.
		sizes.observe(canvas);
		changes.observe(img, { attributes: true, attributeFilter: ["src", "srcset", "class", "style", "title", "alt"] });
	}

	function thaw(img: HTMLImageElement) {
		const canvas = kept.get(img);
		if (!canvas) return;
		kept.delete(img);
		frames.delete(img);
		pictures.delete(canvas);
		sizes.unobserve(canvas);
		canvas.remove();
		img.removeAttribute(FROZEN);
	}

	changes.observe(doc.body, { childList: true, subtree: true });
	// A picture's load doesn't bubble, but the document hears it in the capture phase.
	const loaded = (event: Event) => {
		if (event.target instanceof HTMLImageElement) freeze(event.target);
	};
	doc.addEventListener("load", loaded, true);
	for (const img of doc.images) freeze(img);

	return () => {
		doc.removeEventListener("load", loaded, true);
		changes.disconnect();
		sizes.disconnect();
		for (const img of [...kept.keys()]) thaw(img);
	};
}
