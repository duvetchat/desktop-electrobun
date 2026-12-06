import { describe, expect, test } from "bun:test";
import type { DirectMessage } from "$lib/api/conversations";
import {
	authorLabel,
	directMessageToMessage,
	EmbedType,
	gatewayMessageToMessage,
	MessageType,
	previewReplacesText,
	type GatewayMessage,
	type GatewaySpace,
} from "$lib/types";

// An API from before reactions by ID groups a message's reactions by name, so one custom emoji under two names (renamed
// between two people's reactions) comes as two: every message the app takes from the API has one reaction per emoji, as
// its lists key them by it.
describe("a message from the API has one reaction per emoji", () => {
	const reactions = [
		{ emoji_name: "blob", emoji_id: "x", count: 1, users: ["ana"] },
		{ emoji_name: "blobby", emoji_id: "x", count: 1, users: ["bob"] },
	];
	const one = [{ emoji_name: "blob", emoji_id: "x", count: 2, users: ["ana", "bob"] }];
	const at = "2026-11-18T10:00:00Z";

	test("a room's", () => {
		const raw: GatewayMessage = {
			id: "m",
			room_id: "r",
			author_id: "ana",
			content: "hi",
			type: MessageType.Text,
			created_at: at,
			updated_at: at,
			reactions,
		};
		expect(gatewayMessageToMessage(raw, []).reactions).toEqual(one);
	});

	test("a conversation's", () => {
		const raw: DirectMessage = {
			id: "m",
			conversation_id: "c",
			author_id: "ana",
			content: "hi",
			type: MessageType.Text,
			created_at: at,
			updated_at: at,
			seq: 1,
			reactions,
		};
		expect(directMessageToMessage(raw, [])?.reactions).toEqual(one);
	});
});

// #464: a message keeps no words of the app's, which would stay in the language it was loaded in. An author the client
// doesn't know is drawn as Unknown where it's drawn, in the language of the moment.
describe("an author the client doesn't know", () => {
	const at = "2026-11-18T10:00:00Z";
	const raw: GatewayMessage = {
		id: "m",
		room_id: "r",
		author_id: "ana",
		content: "hi",
		type: MessageType.Text,
		created_at: at,
		updated_at: at,
	};

	test("is kept as no name, and drawn as Unknown", () => {
		const message = gatewayMessageToMessage(raw, []);
		expect(message.author_name).toBe("");
		expect(authorLabel(message)).toBe("Unknown");
	});

	test("one the client knows is drawn by their name", () => {
		const user = {
			id: "ana",
			username: "ana",
			email_verified: true,
			alias: null,
			avatar: null,
			banner: null,
			bio: null,
			flags: 0,
			badges: 0,
			is_bot: false,
			created_at: at,
			updated_at: at,
		};
		const message = gatewayMessageToMessage({ ...raw, user }, []);
		expect(authorLabel(message)).toBe("ana");
	});
});

// #845: a message keeps its author's custom status as it brought it, which the emoji after their name goes by where the
// chat's members don't have them: from its author, else as the client knows them, as their name.
describe("an author's custom status", () => {
	const at = "2026-11-18T10:00:00Z";
	const status = { status_text: "Away", status_emoji: "🌴" };
	const none = { status_text: null, status_emoji: null };
	const profile = { id: "ana", username: "ana", alias: null, avatar: null, banner: null };

	test("a room's", () => {
		const raw: GatewayMessage = {
			...{ id: "m", room_id: "r", author_id: "ana", content: "hi", type: MessageType.Text },
			...{ created_at: at, updated_at: at },
		};
		const user = {
			...{ ...profile, email_verified: true, bio: null, flags: 0, badges: 0, is_bot: false },
			...{ created_at: at, updated_at: at, ...status },
		};
		const space: GatewaySpace = {
			...{ id: "s", name: "S", description: null, banner: null, owner_id: "ana", locale: null, member_roles: {} },
			...{ room_overwrites: [], rooms: [], roles: [], users: [user], created_at: at, updated_at: at },
			members: [{ id: "m-ana", space_id: "s", user_id: "ana", alias: null, created_at: at, updated_at: at }],
		};
		expect(gatewayMessageToMessage({ ...raw, user }, []).author_status).toEqual(status);
		expect(gatewayMessageToMessage(raw, [space]).author_status).toEqual(status);
		expect(gatewayMessageToMessage(raw, []).author_status).toEqual(none);
	});

	test("a conversation's", () => {
		const raw: DirectMessage = {
			...{ id: "m", conversation_id: "c", author_id: "ana", content: "hi", type: MessageType.Text },
			...{ created_at: at, updated_at: at, seq: 1 },
		};
		const member = { id: "c-ana", conversation_id: "c", user_id: "ana", created_at: at, updated_at: at };
		expect(directMessageToMessage({ ...raw, user: { ...profile, ...status } }, [])?.author_status).toEqual(status);
		expect(directMessageToMessage(raw, [{ ...member, user: { ...profile, ...status } }])?.author_status).toEqual(
			status,
		);
		expect(directMessageToMessage(raw, [])?.author_status).toEqual(none);
	});
});

// #820: a message of only a link showed its preview without the link, whatever the preview was. Only a picture takes
// the link's place, as a page's card, a video's player or a post says less than the link it previews.
describe("a lone link's text", () => {
	const link = "https://github.com/duvetchat/desktop-electrobun/issues/820";
	const lone = (...types: string[]) => ({ content: ` ${link}\n`, embeds: types.map((type) => ({ type })) });

	test("gives way to a picture: an image or a GIF", () => {
		expect(previewReplacesText(lone(EmbedType.Image))).toBe(true);
		expect(previewReplacesText(lone(EmbedType.Gifv))).toBe(true);
		expect(previewReplacesText(lone(EmbedType.Image, EmbedType.Gifv))).toBe(true);
	});

	test("shows above any other preview, or a picture beside one", () => {
		for (const type of [EmbedType.Rich, EmbedType.Video, EmbedType.Audio, EmbedType.Sticker, "link"])
			expect(previewReplacesText(lone(type))).toBe(false);
		expect(previewReplacesText(lone(EmbedType.Image, EmbedType.Rich))).toBe(false);
		expect(previewReplacesText({ content: link, embeds: [{}] })).toBe(false);
	});

	test("shows with no preview, or with other text beside it", () => {
		expect(previewReplacesText(lone())).toBe(false);
		expect(previewReplacesText({ content: link, embeds: null })).toBe(false);
		expect(previewReplacesText({ content: `see ${link}`, embeds: [{ type: EmbedType.Image }] })).toBe(false);
	});
});
