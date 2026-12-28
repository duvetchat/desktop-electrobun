// What a message's files and the attachments list in Settings can preview: a picture in the image viewer, and a text file
// (a log, source, JSON, Markdown) in a read-only dialog, which draws it by what it is (textKindOf).
import type { CodeLang } from "$lib/markdown";

/**
 * Whether the file is a picture the app draws: the chat and the image viewer show it. An SVG, or any type with XML,
 * isn't: the API serves it as a download, never inline (its streamedFileHeaders), so an <img> of it shows nothing.
 */
export function isImageAttachment(contentType: string): boolean {
	const type = typeOf(contentType);
	return type.startsWith("image/") && !type.includes("xml") && !type.includes("svg");
}

// The types that are text without saying "text/": the ones a browser downloads rather than opens.
const TEXT_TYPES = new Set([
	"application/json",
	"application/ld+json",
	"application/xml",
	"application/xhtml+xml",
	"application/javascript",
	"application/x-javascript",
	"application/typescript",
	"application/x-yaml",
	"application/yaml",
	"application/toml",
	"application/sql",
]);

// The names whose text is told by their extension, whatever type the upload gave them: plain text, or code of a language
// the code blocks don't highlight.
const PLAIN_EXTENSIONS = new Set([
	"txt",
	"csv",
	"tsv",
	"log",
	"scss",
	"less",
	"fish",
	"ps1",
	"bat",
	"ini",
	"cfg",
	"conf",
	"env",
]);
const MARKDOWN_EXTENSIONS = new Set(["md", "markdown", "mdx"]);
// The code, with its language as the code blocks highlight it (markdown.ts' LANGS).
const CODE_EXTENSIONS = new Map<string, CodeLang>([
	["js", "javascript"],
	["mjs", "javascript"],
	["cjs", "javascript"],
	["jsx", "jsx"],
	["ts", "typescript"],
	["mts", "typescript"],
	["cts", "typescript"],
	["tsx", "tsx"],
	["json", "json"],
	["jsonl", "json"],
	["html", "html"],
	["htm", "html"],
	["xml", "xml"],
	["css", "css"],
	["svelte", "svelte"],
	["yml", "yaml"],
	["yaml", "yaml"],
	["toml", "toml"],
	["sql", "sql"],
	["graphql", "graphql"],
	["gql", "graphql"],
	["py", "python"],
	["rb", "ruby"],
	["go", "go"],
	["rs", "rust"],
	["zig", "zig"],
	["java", "java"],
	["kt", "kotlin"],
	["kts", "kotlin"],
	["swift", "swift"],
	["c", "c"],
	["h", "c"],
	["cpp", "cpp"],
	["cc", "cpp"],
	["cxx", "cpp"],
	["hpp", "cpp"],
	["cs", "csharp"],
	["php", "php"],
	["lua", "lua"],
	["sh", "bash"],
	["bash", "bash"],
	["zsh", "bash"],
	["dockerfile", "dockerfile"],
]);

// The types that say what a file is where its name doesn't.
const CODE_TYPES = new Map<string, CodeLang>([
	["application/json", "json"],
	["application/ld+json", "json"],
	["application/xml", "xml"],
	["text/xml", "xml"],
	["application/xhtml+xml", "html"],
	["text/html", "html"],
	["text/css", "css"],
	["text/javascript", "javascript"],
	["application/javascript", "javascript"],
	["application/x-javascript", "javascript"],
	["application/typescript", "typescript"],
	["application/x-yaml", "yaml"],
	["application/yaml", "yaml"],
	["application/toml", "toml"],
	["application/sql", "sql"],
]);

// What a system calls a .ts or .mts file it knows nothing better of (Windows' registry, macOS): an MPEG transport stream,
// a video no webview plays. So a file of theirs is TypeScript by its name, and one that isn't says it's no text.
const TRANSPORT_STREAMS = new Set(["video/vnd.dlna.mpeg-tts", "video/mp2t"]);
const TYPESCRIPT_EXTENSIONS = new Set(["ts", "mts"]);

const typeOf = (contentType: string) => (contentType.split(";")[0] ?? "").trim().toLowerCase();

/** A name's extension, lowercase; a Dockerfile's is its whole name. "" for none, and for a dotfile. */
function extensionOf(filename: string): string {
	const name = filename.toLowerCase();
	const dot = name.lastIndexOf(".");
	return dot > 0 ? name.slice(dot + 1) : name === "dockerfile" ? name : "";
}

const isTextExtension = (extension: string) =>
	PLAIN_EXTENSIONS.has(extension) || MARKDOWN_EXTENSIONS.has(extension) || CODE_EXTENSIONS.has(extension);

/** Whether the file can be read as text: its type says text, or its name has an extension this list knows. A type
 * that names a format the app can't read as text (a PDF, a zip) wins over an extension that looks textual. */
export function isTextAttachment(contentType: string, filename: string): boolean {
	const type = typeOf(contentType);
	if (type.startsWith("text/") || TEXT_TYPES.has(type)) return true;
	const extension = extensionOf(filename);
	if (TRANSPORT_STREAMS.has(type)) return TYPESCRIPT_EXTENSIONS.has(extension);
	// A nameless type leaves it to the name; so does an application/x- one, which is what servers give an obscure file.
	if (
		type &&
		type !== "application/octet-stream" &&
		type !== "binary/octet-stream" &&
		!type.startsWith("application/x-")
	)
		return false;
	return isTextExtension(extension);
}

/** Whether the file is a video the chat plays: one by its type, unless its name says it's source code. */
export function isVideoAttachment(contentType: string, filename: string): boolean {
	return typeOf(contentType).startsWith("video/") && !isTextAttachment(contentType, filename);
}

/** How a text file's preview draws it: as it is, as code of a language, or as a Markdown document. */
export type TextKind = { kind: "text" } | { kind: "code" | "markdown"; lang: CodeLang };

/** What a text file is, by its name, or by its type where the name doesn't say. A language the code blocks don't
 * highlight is plain text. */
export function textKindOf(contentType: string, filename: string): TextKind {
	const type = typeOf(contentType);
	const extension = extensionOf(filename);
	const named = isTextExtension(extension);
	if (named ? MARKDOWN_EXTENSIONS.has(extension) : type === "text/markdown")
		return { kind: "markdown", lang: "markdown" };
	const lang = named ? CODE_EXTENSIONS.get(extension) : CODE_TYPES.get(type);
	return lang ? { kind: "code", lang } : { kind: "text" };
}
