import { beforeEach, describe, expect, test } from "bun:test";
import {
	ACCOUNTS_KEY,
	accountForUser,
	accountSwitcher,
	activateAccount,
	forgetAccount,
	readAccounts,
	rememberAccount,
	switchToAccount,
} from "./accounts";
import { followAccount, identifyDevice, keepDevice, keepUser } from "$lib/e2e/client";

const ana = {
	id: "a1",
	name: "Ana",
	username: "ana",
	avatar: "avatar-1",
	accessToken: "access-a",
	refreshToken: "refresh-a",
};
const ben = {
	id: "b2",
	name: "Ben",
	username: "ben",
	avatar: null,
	accessToken: "access-b",
	refreshToken: null,
};

beforeEach(() => localStorage.clear());

describe("the accounts saved on a device", () => {
	test("are added once, and take their latest name and tokens", () => {
		expect(rememberAccount(ana)).toEqual([ana]);
		expect(rememberAccount(ben)).toEqual([ana, ben]);
		const renamed = { ...ana, name: "Ana María", accessToken: "access-a2", refreshToken: "refresh-a2" };
		expect(rememberAccount(renamed)).toEqual([renamed, ben]);
		expect(readAccounts()).toEqual([renamed, ben]);
	});

	test("are forgotten one at a time", () => {
		rememberAccount(ana);
		rememberAccount(ben);
		expect(forgetAccount(ana.id)).toEqual([ben]);
		expect(readAccounts()).toEqual([ben]);
	});

	test("ignore storage that isn't their list", () => {
		localStorage.setItem(ACCOUNTS_KEY, "{not json");
		expect(readAccounts()).toEqual([]);
		localStorage.setItem(ACCOUNTS_KEY, JSON.stringify([{ id: 1 }, ana]));
		expect(readAccounts()).toEqual([ana]);
	});
});

// #809: right below the status menu's statuses, the accounts to switch between, or a way to add one.
describe("the status menu's account switcher", () => {
	test("is Add account alone while only the account in use is saved", () => {
		expect(accountSwitcher([], ana.id)).toEqual([{ kind: "add" }]);
		expect(accountSwitcher([ana], ana.id)).toEqual([{ kind: "add" }]);
	});

	test("with more, lists them all as they were added, the one in use marked, then Add account", () => {
		expect(accountSwitcher([ana, ben], ben.id)).toEqual([
			{ kind: "account", account: ana, current: false },
			{ kind: "account", account: ben, current: true },
			{ kind: "add" },
		]);
	});
});

// Settings' list and the status menu switch the same way (#809).
describe("switching to a saved account", () => {
	test("saves the one in use with its latest tokens first, then takes the other's, and loads the next page", () => {
		rememberAccount(ana);
		rememberAccount(ben);
		// Ana's session renewed since it was saved.
		localStorage.setItem("duvet_session_token", "access-a2");
		localStorage.setItem("duvet_refresh_token", "refresh-a2");
		let reloads = 0;
		switchToAccount(ben, { id: ana.id, username: "ana", alias: "Ana", avatar: "avatar-1" }, () => {
			reloads++;
		});
		expect(readAccounts()).toEqual([{ ...ana, accessToken: "access-a2", refreshToken: "refresh-a2" }, ben]);
		expect(localStorage.getItem("duvet_session_token")).toBe("access-b");
		expect(localStorage.getItem("duvet_refresh_token")).toBeNull();
		expect(reloads).toBe(1);
	});

	test("does nothing for the account in use", () => {
		localStorage.setItem("duvet_session_token", "access-a");
		let reloads = 0;
		switchToAccount(ana, { id: ana.id, username: "ana" }, () => {
			reloads++;
		});
		expect(localStorage.getItem("duvet_session_token")).toBe("access-a");
		expect(readAccounts()).toEqual([]);
		expect(reloads).toBe(0);
	});
});

describe("the account in use", () => {
	test("is read from the session's tokens", () => {
		expect(accountForUser({ id: "a1", username: "ana" })).toBeNull();
		localStorage.setItem("duvet_session_token", "access-a");
		localStorage.setItem("duvet_refresh_token", "refresh-a");
		expect(accountForUser({ id: "a1", username: "ana", alias: "Ana", avatar: "avatar-1" })).toEqual(ana);
	});

	test("taking a saved account puts its tokens in the session's keys", () => {
		activateAccount(ana);
		expect(localStorage.getItem("duvet_session_token")).toBe("access-a");
		expect(localStorage.getItem("duvet_refresh_token")).toBe("refresh-a");
		expect(localStorage.getItem("duvet_session_refreshed_at")).not.toBeNull();
		activateAccount(ben);
		expect(localStorage.getItem("duvet_session_token")).toBe("access-b");
		expect(localStorage.getItem("duvet_refresh_token")).toBeNull();
	});

	// The next page's first identify names the device this installation keeps for the account taken, and none of the
	// account it left (lib/e2e/client.ts): it identifies before READY says whose session it is.
	test("taking a saved account makes its device the one the next identify names", () => {
		keepDevice(ana.id, "device-a");
		keepUser(ana.id);
		activateAccount(ben);
		expect(identifyDevice()).toBeNull();
		keepDevice(ben.id, "device-b");
		activateAccount(ana);
		expect(identifyDevice()).toBe("device-a");
		activateAccount(ben);
		expect(identifyDevice()).toBe("device-b");
	});

	// #620's review, M5: Settings saves the account in use whenever the user changes (a USER_UPDATE about them). Once
	// another page switched to another account, storage's tokens are that account's, and saving them under this page's
	// account would have a later switch to it land on the other. Last in the file: the page it follows stays.
	test("is none once another page switched to another account", () => {
		localStorage.setItem("duvet_session_token", "access-a");
		localStorage.setItem("duvet_refresh_token", "refresh-a");
		keepUser(ana.id);
		let reloads = 0;
		followAccount(
			() => {},
			() => reloads++,
		);
		const user = { id: ana.id, username: "ana", alias: "Ana", avatar: "avatar-1" };
		expect(accountForUser(user)).toEqual(ana);
		activateAccount(ben);
		expect(accountForUser(user)).toBeNull();
		expect(reloads).toBe(1);
	});
});
