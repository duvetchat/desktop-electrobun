import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { requestLimits } from "$lib/api/api";
import { decodeText, readTextPreview, signedAgain, TEXT_PREVIEW_LIMIT, TextPreviewError } from "$lib/text-preview";

let fetched: ReturnType<typeof spyOn<typeof globalThis, "fetch">>;

beforeEach(() => {
	fetched = spyOn(globalThis, "fetch");
});

afterEach(() => {
	fetched.mockRestore();
});

function answer(body: string | Uint8Array<ArrayBuffer>, status = 200) {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fetch that answers this test's file
	fetched.mockImplementation((async () => new Response(body, { status })) as unknown as typeof fetch);
}

test("reads the file's text, cut to the preview's size", async () => {
	answer("hello world");
	expect(await readTextPreview("https://api.test/file", 5)).toEqual({
		text: "hello",
		truncated: true,
		guessed: false,
	});
	// A file no longer than the preview is whole.
	expect(await readTextPreview("https://api.test/file", 11)).toEqual({
		text: "hello world",
		truncated: false,
		guessed: false,
	});
});

test("asks for the latest copy of the file, streamed by the API rather than redirected to storage", async () => {
	answer("text");
	await readTextPreview("https://api.test/attachments/x?sig=a&exp=1");
	expect(fetched.mock.calls[0]?.[0]).toBe("https://api.test/attachments/x?sig=a&exp=1&stream=1");
	expect(fetched.mock.calls[0]?.[1]).toMatchObject({ cache: "no-store", credentials: "include" });
});

test("reads the file's own URL when the stream doesn't take it", async () => {
	const url = "https://api.test/attachments/x";
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fetch that answers this test's file
	fetched.mockImplementationOnce((async () => new Response("no", { status: 400 })) as unknown as typeof fetch);
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fetch that answers this test's file
	fetched.mockImplementationOnce((async () => new Response("the file")) as unknown as typeof fetch);
	expect(await readTextPreview(url)).toEqual({ text: "the file", truncated: false, guessed: false });
	expect(fetched.mock.calls.map((call) => call[0])).toEqual([`${url}?stream=1`, url]);
});

// The reason a read failed for.
const failureOf = (read: Promise<unknown>) =>
	read.then(
		() => "read",
		(err: unknown) => (err instanceof TextPreviewError ? err.reason : err),
	);

test("fails when the file can't be read", async () => {
	answer("not here", 404);
	await expect(readTextPreview("https://api.test/file")).rejects.toThrow("HTTP 404");
});

// #695: a preview says why it doesn't show the file, and asks for its link again only when that's what failed.
test("says whether the link expired, the file is gone or it just failed", async () => {
	for (const [status, reason] of [
		[403, "expired"],
		[404, "gone"],
		[410, "gone"],
		[429, "failed"],
		[500, "failed"],
	] as const) {
		answer("no", status);
		fetched.mockClear();
		expect(await failureOf(readTextPreview("https://api.test/file")), `${status}`).toBe(reason);
		// The file's own route answers the same for a link or a file that's gone: it isn't asked.
		expect(fetched.mock.calls).toHaveLength(reason === "failed" ? 2 : 1);
	}
});

test("stops reading a long file at the preview's size", async () => {
	let sent = 0;
	let stopped = false;
	const endless = new ReadableStream<Uint8Array>(
		{
			pull(controller) {
				sent += 1000;
				controller.enqueue(new Uint8Array(1000).fill(0x61));
			},
			cancel() {
				stopped = true;
			},
		},
		{ highWaterMark: 0 },
	);
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fetch that answers this test's file
	fetched.mockImplementation((async () => new Response(endless)) as unknown as typeof fetch);
	const preview = await readTextPreview("https://api.test/file", 5000);
	expect(preview).toEqual({ text: "a".repeat(5000), truncated: true, guessed: false });
	expect(sent).toBeLessThan(10_000);
	expect(stopped).toBe(true);
});

test("hands the request the signal that stops it, and asks nothing more once it did", async () => {
	const closing = new AbortController();
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fetch that fails as an aborted one does
	fetched.mockImplementation((async (_url: string, init: RequestInit) => {
		closing.abort();
		init.signal?.throwIfAborted();
	}) as unknown as typeof fetch);
	const reason = await failureOf(readTextPreview("https://api.test/file", 10, closing.signal));
	expect(reason).toMatchObject({ name: "AbortError" });
	expect(fetched.mock.calls).toHaveLength(1);
});

// The dialog said "Loading…" for as long as a storage that had gone quiet kept its connection.
test("gives up a file nothing more comes of, before its answer or in the middle of it", async () => {
	const { answerMs } = requestLimits;
	requestLimits.answerMs = 40;
	// A request that ends only as its signal does, as fetch's body does.
	const quiet = (signal: AbortSignal | null | undefined, start: string[]) =>
		new ReadableStream<Uint8Array>({
			start(controller) {
				for (const piece of start) controller.enqueue(new TextEncoder().encode(piece));
				signal?.addEventListener("abort", () => controller.error(signal.reason));
			},
		});
	try {
		fetched.mockImplementation(
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fetch that never answers
			((_url: string, init: RequestInit) =>
				new Promise((_, reject) =>
					init.signal?.addEventListener("abort", () => reject(init.signal?.reason)),
				)) as unknown as typeof fetch,
		);
		expect(await failureOf(readTextPreview("https://api.test/file"))).toBe("failed");
		// Its own route isn't asked then: it would be as quiet.
		expect(fetched.mock.calls).toHaveLength(1);
		fetched.mockImplementation(
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fetch that stops halfway
			(async (_url: string, init: RequestInit) =>
				new Response(quiet(init.signal, ["half"]))) as unknown as typeof fetch,
		);
		expect(await failureOf(readTextPreview("https://api.test/file"))).toBe("failed");
		// One that comes slowly is waited for.
		fetched.mockImplementation(
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fetch that comes in pieces
			(async () =>
				new Response(
					new ReadableStream<Uint8Array>({
						async pull(controller) {
							await Bun.sleep(20);
							controller.enqueue(new Uint8Array(1).fill(0x61));
						},
					}),
				)) as unknown as typeof fetch,
		);
		expect(await readTextPreview("https://api.test/file", 5)).toMatchObject({ text: "aaaaa", truncated: true });
	} finally {
		requestLimits.answerMs = answerMs;
	}
});

test("reads a conversation's file from the bytes this device decrypted, with no request", async () => {
	const blob = new Blob(["hello world"]);
	expect(await readTextPreview(blob, 5)).toEqual({ text: "hello", truncated: true, guessed: false });
	expect(await readTextPreview(blob, 11)).toEqual({ text: "hello world", truncated: false, guessed: false });
	expect(fetched.mock.calls).toHaveLength(0);
});

test("signs a file's link again, and says when the API won't", async () => {
	fetched.mockImplementation(
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fetch that answers a link signed again
		(async () => Response.json({ url: "/attachments/x?exp=2&sig=b" })) as unknown as typeof fetch,
	);
	expect(await signedAgain("x")).toEndWith("/attachments/x?exp=2&sig=b");
	expect(String(fetched.mock.calls[0]?.[0])).toEndWith("/attachments/x/resign");
	for (const [status, reason] of [
		[403, "expired"],
		[404, "gone"],
		[500, "failed"],
	] as const) {
		answer(JSON.stringify({ error: "no" }), status);
		expect(await failureOf(signedAgain("x")), `${status}`).toBe(reason);
	}
});

describe("a file's encoding", () => {
	const bytes = (...of: number[]) => new Uint8Array(of);
	const utf16 = (text: string, big: boolean) => {
		const out = new Uint8Array(text.length * 2);
		const view = new DataView(out.buffer);
		for (let i = 0; i < text.length; i++) view.setUint16(i * 2, text.charCodeAt(i), !big);
		return out;
	};

	test("UTF-8 is read as it is, its mark left out", () => {
		expect(decodeText(new TextEncoder().encode("año 😀"))).toEqual({ text: "año 😀", guessed: false });
		expect(decodeText(bytes(0xef, 0xbb, 0xbf, 0x61))).toEqual({ text: "a", guessed: false });
		expect(decodeText(bytes())).toEqual({ text: "", guessed: false });
	});

	test("UTF-16 is read by its mark, or by how it looks without one", () => {
		const text = "Windows PowerShell\r\ntranscripción";
		for (const big of [false, true]) {
			const mark = big ? [0xfe, 0xff] : [0xff, 0xfe];
			expect(decodeText(bytes(...mark, ...utf16(text, big)))).toEqual({ text, guessed: false });
			expect(decodeText(utf16(text, big))).toEqual({ text, guessed: false });
		}
	});

	test("what isn't Unicode is read as Windows-1252, and says it's a guess", () => {
		// "año – €5", as an old editor wrote it.
		expect(decodeText(bytes(0x61, 0xf1, 0x6f, 0x20, 0x96, 0x20, 0x80, 0x35))).toEqual({
			text: "año – €5",
			guessed: true,
		});
	});

	test("a character the preview's end cuts in two is left out, not taken for another encoding", () => {
		const whole = new TextEncoder().encode("abc€");
		for (const end of [4, 5]) expect(decodeText(whole.subarray(0, end), true)).toEqual({ text: "abc", guessed: false });
		// A whole file that ends there isn't UTF-8.
		expect(decodeText(whole.subarray(0, 5)).guessed).toBe(true);
	});

	test("a binary file isn't shown, whatever its name says", () => {
		const png = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52);
		const zip = bytes(0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x08, 0x08, 0x08, 0x00, 0x21, 0x7a, 0x53, 0x59, 0x9c, 0xe1);
		// No NUL in it, but what no text holds.
		const packed = Uint8Array.from({ length: 512 }, (_, i) => ((i * 73) % 255) + 1);
		for (const file of [png, zip, packed]) expect(() => decodeText(file)).toThrow(TextPreviewError);
		// A terminal's log has its colours' escapes, and is text.
		expect(decodeText(new TextEncoder().encode("\x1b[31merror\x1b[0m\tdone\n")).guessed).toBe(false);
	});
});

test("a megabyte is the most it shows", () => {
	expect(TEXT_PREVIEW_LIMIT).toBe(1_000_000);
});
