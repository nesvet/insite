import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { hash } from "@node-rs/argon2";
import type { UserDoc } from "../src";
import { User } from "../src/users/User";
import { Users } from "../src/users/Users";

/* One address in two cases is one person: at the login, at the registration, and when an address changes */

type Filter = Record<string, unknown>;

class Quiet extends Users<[]> {
	/* The database is not there: the collections are the ones below */
	protected override init() {
		return Promise.resolve();
	}
}

const written = mock((..._args: unknown[]) => Promise.resolve());
const ended = mock((_filter: Filter) => Promise.resolve());

let users: Users<[]>;
let warn: ReturnType<typeof spyOn>;

const add = (_id: string, email: string, extra: Partial<UserDoc> = {}) =>
	new User(users, {
		_id,
		email,
		password: "",
		roles: [],
		name: { first: "", last: "" },
		org: null,
		job: "",
		meta: {},
		createdAt: 0,
		...extra,
	});

beforeEach(() => {
	written.mockClear();
	ended.mockClear();
	warn = spyOn(console, "warn").mockImplementation(() => undefined);

	users = new Quiet({} as never, { abilities: [] }) as unknown as Users<[]>;
	Object.assign(users, {
		collection: { updateOne: written, insertOne: written },
		sessions: { collection: { deleteMany: ended } },
		orgs: Object.assign(new Map(), { null: { users: new Set() } }),
	});
});

afterEach(() => {
	warn.mockRestore();
});

test("an email finds its user in any case", () => {
	const ann = add("ann", "Ann@Example.com");

	expect(users.byEmail.get(" ann@example.COM")).toBe(ann);
	expect(users.byEmail.has("ANN@example.com")).toBe(true);
	expect(users.byEmail.has("bob@example.com")).toBe(false);
	expect(users.byEmail.get(undefined as never)).toBeUndefined();
});

test("nobody registers beside a user with the same address in another case", async () => {
	add("ann", "Ann@Example.com");

	await expect(
		users.create({
			email: "ann@example.com",
			password: "secret",
			roles: [],
			name: {},
		}),
	).rejects.toMatchObject({ tag: "userexists" });
	expect(written).not.toHaveBeenCalled();
});

test("an update refuses the address of another user, and lets the own one change its case", async () => {
	add("ann", "ann@example.com");
	add("bob", "bob@example.com");

	await expect(
		users.updateUser("bob", { email: "ANN@example.com" } as never),
	).rejects.toMatchObject({ tag: "userexists" });
	expect(written).not.toHaveBeenCalled();

	await users.updateUser("ann", { email: "Ann@example.com" } as never);
	expect(written).toHaveBeenCalledTimes(1);
});

test("a changed address leaves the old one free", () => {
	const ann = add("ann", "ann@example.com");

	ann.update({ email: "ann@example.org" });

	expect(users.byEmail.get("ann@example.com")).toBeUndefined();
	expect(users.byEmail.get("Ann@example.org")).toBe(ann);
	expect(ann.displayLabel).toBe("ann@example.org");
	expect(ann.initials).toBe("A");
});

test("of two users with one address the first stays, and the second does not take it away", () => {
	const first = add("first", "ann@example.com");
	const second = add("second", "Ann@example.com");

	expect(warn).toHaveBeenCalledTimes(1);
	expect(users.byEmail.get("Ann@example.com")).toBe(first);

	second.update({ email: "second@example.com" });
	expect(users.byEmail.get("ann@example.com")).toBe(first);
});

test("a password is checked without a session", async () => {
	add("ann", "ann@example.com", { password: await hash("correct horse") });

	expect(await users.verifyPassword("ann", "correct horse")).toBe(true);
	expect(await users.verifyPassword("ann", "wrong horse")).toBe(false);
	expect(await users.verifyPassword("nobody", "correct horse")).toBe(false);
});

test("a new password ends every session, or every one but the given", async () => {
	add("ann", "ann@example.com");

	await users.changePassword("ann", "correct horse");
	await users.changePassword("ann", "correct horse", { keepSessionId: "here" });

	expect(ended.mock.calls).toEqual([
		[{ user: "ann" }],
		[{ user: "ann", _id: { $ne: "here" } }],
	]);
});

test("an unknown email, a wrong password and one that is not a text get the same answer", async () => {
	add("ann", "ann@example.com", { password: await hash("correct horse") });
	add("bob", "bob@example.com");

	for (const [email, password] of [
		["ann@example.com", "wrong horse"],
		["nobody@example.com", "wrong horse"],
		["bob@example.com", ""],
		["ann@example.com", { not: "a text" }],
		["nobody@example.com", { not: "a text" }],
		[{ not: "a text" }, "wrong horse"],
	] as [string, string][])
		await expect(users.login(email, password, {})).rejects.toMatchObject({
			message: "incorrectpassword",
			tag: "incorrectpassword",
		});
});
