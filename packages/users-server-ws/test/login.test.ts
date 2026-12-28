import {
	afterEach,
	beforeEach,
	expect,
	mock,
	setSystemTime,
	test,
} from "bun:test";
import { Err } from "@nesvet/n";
import { LoginLimit, type LoginLimitOptions } from "../src/LoginLimit";
import type { Options } from "../src/types";
import { UsersServer } from "../src/UsersServer";

/* Who guesses passwords is stopped, and nobody can stop the owner of an account from another address */

const minute = 60_000;

type Login = (
	client: object,
	email: unknown,
	password: unknown,
) => Promise<void>;

/** Knows one person, `ann@example.com` with the password `right` */
const checkPassword = mock((email: string, password: string) =>
	password === "right" && email === "ann@example.com"
		? Promise.resolve(null)
		: Promise.reject(new Err("incorrectpassword", "incorrectpassword")),
);

async function serve(loginLimit?: LoginLimitOptions) {
	let login!: Login;

	/* `Users` is read from the database, and `UsersServer` takes any ready one by its class */
	const { Users } = await import("insite-users-server");
	const users = Object.assign(Object.create(Users.prototype), {
		login: checkPassword,
		on: () => undefined,
		values: () => [],
	});

	await UsersServer.init({
		wss: {
			on: () => undefined,
			onRequest: (kind: string, listener: Login) => {
				if (kind === "login") login = listener;
			},
			publish: () => undefined,
		},
		users,
		public: true,
		loginLimit,
	} as unknown as Options<[]>);

	return (remoteAddress: string, email: unknown, password: unknown = "wrong") =>
		login({ remoteAddress }, email, password);
}

const wrong = { tag: "incorrectpassword" };
const tooMany = { tag: "toomanyattempts" };

beforeEach(() => {
	checkPassword.mockClear();
	setSystemTime(new Date("2026-01-01T00:00:00Z"));
});

afterEach(() => {
	setSystemTime();
});

test("the eleventh wrong password for an email is not even looked at, and the right one is not either", async () => {
	const login = await serve();

	for (let index = 0; index < 10; index++)
		await expect(login("203.0.113.9", "ann@example.com")).rejects.toMatchObject(
			wrong,
		);

	setSystemTime(new Date("2026-01-01T00:05:00Z"));

	for (const email of ["ann@example.com", " Ann@Example.com"])
		await expect(login("203.0.113.9", email, "right")).rejects.toMatchObject({
			...tooMany,
			retryAfter: 10 * 60,
		});

	expect(checkPassword).toHaveBeenCalledTimes(10);
});

test("the owner gets in from another address meanwhile, and from the same one after a while", async () => {
	const login = await serve({ perEmail: 1 });

	await expect(login("203.0.113.9", "ann@example.com")).rejects.toMatchObject(
		wrong,
	);
	await login("203.0.113.10", "ann@example.com", "right");
	await expect(
		login("203.0.113.9", "ann@example.com", "right"),
	).rejects.toMatchObject(tooMany);

	setSystemTime(new Date(Date.now() + 15 * minute));
	await login("203.0.113.9", "ann@example.com", "right");
});

test("one password tried for many emails runs into the limit of the address", async () => {
	const login = await serve();

	for (let index = 0; index < 50; index++)
		await expect(
			login("203.0.113.9", `person-${index}@example.com`),
		).rejects.toMatchObject(wrong);

	await expect(
		login("203.0.113.9", "one-more@example.com"),
	).rejects.toMatchObject(tooMany);
	await expect(
		login("203.0.113.10", "one-more@example.com"),
	).rejects.toMatchObject(wrong);
});

test("tries sent all at once are counted as well", async () => {
	const login = await serve({ perEmail: 3 });
	const tags = await Promise.all(
		Array.from({ length: 20 }, () =>
			login("203.0.113.9", "ann@example.com").catch(({ tag }: Err) => tag),
		),
	);

	expect(tags.filter((tag) => tag === "incorrectpassword")).toHaveLength(3);
	expect(tags.filter((tag) => tag === "toomanyattempts")).toHaveLength(17);
});

test("a right password and a failure of the server are not counted", async () => {
	const login = await serve({ perEmail: 1, perAddress: 1 });

	for (let index = 0; index < 5; index++)
		await login("203.0.113.9", "ann@example.com", "right");

	const failure = new Error("The database does not answer");

	for (let index = 0; index < 5; index++) {
		checkPassword.mockRejectedValueOnce(failure);
		await expect(login("203.0.113.9", "ann@example.com")).rejects.toBe(failure);
	}

	await login("203.0.113.9", "ann@example.com", "right");
});

test("the addresses of one /64 network of IPv6 are one address", () => {
	const limit = new LoginLimit({ perAddress: 1 });

	limit.take("2001:db8:0:1::7", "a@example.com");

	for (const address of [
		"2001:db8:0:1:ffff::1",
		"2001:0db8:0000:0001:0000:0000:0000:0009",
	])
		expect(() => limit.take(address, "b@example.com")).toThrow(
			expect.objectContaining(tooMany),
		);

	for (const address of ["2001:db8:0:2::7", "2001:db8::1", "::1"])
		expect(() => limit.take(address, "b@example.com")).not.toThrow();
});
