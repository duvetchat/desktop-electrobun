// The image types the gateway keeps an activity's image in (activityImageTypes in duvet-gateway).
const ACTIVITY_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/svg+xml"]);

/**
 * value when it's an image an activity may show: a data URI of one of the types the gateway keeps (its scheme in
 * lowercase, as the gateway takes it), which an <img> draws without loading anything; nothing otherwise. Since
 * gateway#134 the gateway sends no other value, so an http(s) one can only come from an older gateway or a fault,
 * and drawing it would have its host learn the viewer's IP (desktop#149). Never put an activity's SVG into the page
 * itself: drawn as an image, it loads nothing.
 */
export function inlineActivityImage(value: string | undefined): string | undefined {
	const mediaType = value?.startsWith("data:") ? /^data:([^;,]*)[;,]/.exec(value)?.[1] : undefined;
	return mediaType !== undefined && ACTIVITY_IMAGE_TYPES.has(mediaType.toLowerCase()) ? value : undefined;
}
