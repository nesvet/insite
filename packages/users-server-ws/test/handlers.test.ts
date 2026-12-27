// biome-ignore-all lint/suspicious/noExplicitAny: a stand-in for a server that the test does not need whole
// biome-ignore-all lint/style/noNonNullAssertion: the test itself puts the value there

import { beforeEach, expect, mock, test } from "bun:test";
import { setupHandlers } from "../src/handlers";
import type { UsersServer } from "../src/UsersServer";

/* The rights of a client are checked by the names of fields and by lists of ids: nothing that these checks do not see may reach the database */

type Listener = (wssc: unknown, ...args: unknown[]) => unknown;

/** A manager: may set the role `editor`, and is above the user `slave` and the organisation `company` */
const manager = {
	_id: "manager",
	abilities: { inSite: { users: true } },
	slaveRoleIds: ["editor"],
	slaveIds: ["slave", "company"],
	permissiveIds: ["manager", "slave", "company"],
};

const listeners = new Map<string, Listener>();
const write = mock((..._args: unknown[]) => Promise.resolve());

const request = (kind: string, ...args: unknown[]) =>
	Promise.try(() =>
		listeners.get(kind)!({ user: manager }, ...structuredClone(args)),
	);

beforeEach(() => {
	listeners.clear();
	write.mockClear();

	setupHandlers({
		wss: {
			onRequest: (kind: string, listener: Listener) =>
				listeners.set(kind, listener),
		},
		users: {
			create: write,
			updateUser: write,
			orgs: { create: write, updateOrg: write },
			roles: Object.assign(
				new Map(["root", "admin", "editor"].map((_id) => [_id, { _id }])),
				{ create: write, updateRole: write },
			),
		},
	} as unknown as UsersServer<any>);
});

/** Every request that writes the fields a client has sent, with fields it accepts */
const writing = [
	{
		kind: "users.people.create",
		ids: [],
		fields: {
			email: "a@b.c",
			password: "secret",
			roles: ["editor"],
			name: { first: "A" },
			org: "company",
		},
		list: "roles",
	},
	{
		kind: "users.people.update",
		ids: ["slave"],
		fields: { job: "Editor", meta: { "a.b": 1 }, roles: ["editor"], org: null },
		list: "roles",
	},
	{
		kind: "users.orgs.create",
		ids: [],
		fields: { title: "Company", note: "" },
	},
	{
		kind: "users.orgs.update",
		ids: ["company"],
		fields: { title: "Company", owners: ["slave"] },
		list: "owners",
	},
	{
		kind: "users.roles.create",
		ids: [],
		fields: { _id: "author", title: "Author", involves: ["editor"] },
		list: "involves",
	},
	{
		kind: "users.roles.update",
		ids: ["editor"],
		fields: { title: "Editor", involves: [] },
		list: "involves",
	},
] as {
	kind: string;
	ids: string[];
	fields: Record<string, unknown>;
	list?: string;
}[];

test("every request that creates or updates is among the checked ones", () => {
	expect(
		[...listeners.keys()]
			.filter((kind) => /\.(?:create|update)$/.test(kind))
			.toSorted(),
	).toEqual(writing.map(({ kind }) => kind).toSorted());
});

for (const { kind, ids, fields, list } of writing) {
	test(`${kind}: writes the fields it accepts`, async () => {
		await request(kind, ...ids, fields);

		expect(write).toHaveBeenCalledTimes(1);
		expect(write.mock.calls[0]).toContainEqual(expect.objectContaining(fields));
	});

	for (const field of [
		"roles.0",
		"owners.0",
		"involves.0",
		"abilities.inSite",
		"name.first",
		"$set",
		"createdAt",
		...(kind === "users.roles.create" ? [] : ["_id"]),
	])
		test(`${kind}: refuses \`${field}\``, async () => {
			await expect(
				request(kind, ...ids, { ...fields, [field]: "root" }),
			).rejects.toMatchObject({ tag: "fields.unacceptable", field });
			expect(write).not.toHaveBeenCalled();
		});

	for (const notFields of [[fields], "title", 1])
		test(`${kind}: refuses ${JSON.stringify(notFields).slice(0, 10)} instead of fields`, async () => {
			await expect(request(kind, ...ids, notFields)).rejects.toMatchObject({
				tag: expect.any(String),
			});
			expect(write).not.toHaveBeenCalled();
		});

	if (list)
		for (const [value, error] of [
			[
				["admin"],
				{ tag: expect.stringMatching(/^(?:lacksroles|subordination)$/) },
			],
			[{ 0: "admin", length: 1 }, { tag: "fields.not-ids" }],
			["admin", { tag: "fields.not-ids" }],
			[[{ _id: "admin" }], { tag: "fields.not-ids" }],
			[null, { tag: "fields.not-ids" }],
		] as [unknown, object][])
			test(`${kind}: refuses \`${list}\` of ${JSON.stringify(value)}`, async () => {
				await expect(
					request(kind, ...ids, { ...fields, [list]: value }),
				).rejects.toMatchObject(error);
				expect(write).not.toHaveBeenCalled();
			});
}

test("users.roles.create: refuses an id that is taken or is not an id", async () => {
	for (const _id of ["root", "editor"])
		await expect(request("users.roles.create", { _id })).rejects.toMatchObject({
			tag: "role.exists",
		});

	for (const _id of ["Not id", "", undefined, ["author"]])
		await expect(request("users.roles.create", { _id })).rejects.toMatchObject({
			tag: "role.not-id",
		});

	expect(write).not.toHaveBeenCalled();
});

test("users.roles.update: leaves out the abilities, they have their own requests", async () => {
	await request("users.roles.update", "editor", {
		title: "Editor",
		abilities: { inSite: { users: true } },
	});

	expect(write.mock.calls).toEqual([["editor", { title: "Editor" }]]);
});
