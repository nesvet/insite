import { expect, test } from "bun:test";
import { Readable } from "node:stream";
import { HTTPServer, type Options, type RequestHandler } from "../src";
import type { ResponseHeaders } from "../src/types";
import { getLogged, listen, openServer, useServers } from "./serve";

/* The headers given with an answer reach the client, whatever the body is */

useServers();

async function answerOf(handler: RequestHandler, options: Options = {}) {
	const { request } = await listen(
		new HTTPServer({ server: openServer(), ...options }, [{ "/": handler }]),
	);
	const response = await request("/");

	return {
		status: response.status,
		type: response.headers.get("content-type"),
		own: response.headers.get("x-own"),
		body: await response.text(),
	};
}

const bodies: [
	name: string,
	make: () => unknown,
	type: string | null,
	text: string,
][] = [
	["a string", () => "чай", "text/plain; charset=utf-8", "чай"],
	[
		"an object",
		() => ({ tea: "green" }),
		"application/json; charset=utf-8",
		'{"tea":"green"}',
	],
	["a stream", () => Readable.from(["tea"]), null, "tea"],
];

for (const [name, make, type, body] of bodies)
	for (const [form, headers] of [
		["an object", { "X-Own": "1" }],
		["a list", ["X-Own", "1"]],
	] as [string, ResponseHeaders][]) {
		test(`give ${name} with headers as ${form}`, async () => {
			expect(
				await answerOf((_, response) => response.give(make(), headers, 202)),
			).toEqual({ status: 202, type, own: "1", body });
		});

		test(`error with ${name} and headers as ${form}`, async () => {
			expect(
				await answerOf((_, response) =>
					response.error(429, make(), { headers }),
				),
			).toEqual({ status: 429, type, own: "1", body });
		});

		test(`${name} of the option errors with headers as ${form}`, async () => {
			expect(
				await answerOf((_, response) => response.forbidden(), {
					errors: { 403: { headers, body: make() } },
				}),
			).toEqual({ status: 403, type, own: "1", body });
		});
	}

test.each(["Content-Type", "content-type"])(
	"the type given as `%s` is the only one",
	async (name) => {
		expect(
			await answerOf((_, response) =>
				response.give("<b>tea</b>", { [name]: "text/html" }),
			),
		).toMatchObject({ type: "text/html", body: "<b>tea</b>" });
	},
);

/* The option `errors` */

const fail: Record<string, [RequestHandler, status: number, body: string]> = {
	"a status with a text of its own": [
		(_, response) => response.notFound(),
		404,
		"Not Found",
	],
	"a status without one": [
		(_, response) => response.error(418),
		418,
		"Bad Request",
	],
	"a handler that fails": [
		() => {
			throw new Error("no database");
		},
		500,
		"Internal Server Error",
	],
};

for (const [name, [handler, status, body]] of Object.entries(fail)) {
	test(`errors.default gives its handler to ${name}`, async () => {
		expect(
			await answerOf(handler, {
				errors: {
					default: {
						handler: (_, response, params) =>
							response.json({ code: params.statusCode, text: params.body }),
					},
				},
			}),
		).toMatchObject({
			status,
			body: JSON.stringify({ code: status, text: body }),
		});
	});

	test(`errors.default gives its headers to ${name}`, async () => {
		expect(
			await answerOf(handler, {
				errors: { default: { headers: { "X-Own": "1" } } },
			}),
		).toMatchObject({ status, own: "1", body });
	});

	test(`what errors has for the status itself wins over default for ${name}`, async () => {
		expect(
			await answerOf(handler, {
				errors: {
					default: { body: "of default", headers: { "X-Own": "default" } },
					[status]: { body: "of its own", headers: { "X-Own": "own" } },
				},
			}),
		).toMatchObject({ status, own: "own", body: "of its own" });
	});
}

test("errors.default gives its text only to a status without one", async () => {
	const errors: Options["errors"] = { default: { body: "Oops" } };

	expect(
		await answerOf((_, response) => response.error(418), { errors }),
	).toMatchObject({ status: 418, body: "Oops" });
	expect(
		await answerOf((_, response) => response.notFound(), { errors }),
	).toMatchObject({ status: 404, body: "Not Found" });
});

test("the options of one server do not change those of another", async () => {
	const errors: Options["errors"] = { 404: { body: "Nothing here" } };

	await answerOf((_, response) => response.notFound(), { errors });

	expect(errors).toEqual({ 404: { body: "Nothing here" } });
	expect(await answerOf((_, response) => response.notFound())).toMatchObject({
		body: "Not Found",
	});
	expect(getLogged()).toEqual([]);
});
