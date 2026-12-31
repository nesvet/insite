import { expect, test } from "bun:test";
import { HTTPServer, type RequestHandler } from "../src";
import { listen, openServer, useServers } from "./serve";

/* What a handler learns from the address and the headers is what the client wrote there */

useServers();

const getBody = (answer: string) =>
	answer.slice(answer.indexOf("\r\n\r\n") + 4);

test.each([
	["", {}],
	["?", {}],
	["?a=1&b=2", { a: "1", b: "2" }],
	["?token=a=b=c==", { token: "a=b=c==" }],
	["?back=/tea?size=big&page=2", { back: "/tea?size=big", page: "2" }],
	["?q=green+tea%2B", { q: "green tea+" }],
	["?%74ea=%F0%9F%8D%B5", { tea: "🍵" }],
	["?flag&empty=", { flag: "", empty: "" }],
	["?sale=100%", { sale: "100%" }],
	["?a=1&a=2", { a: "2" }],
	["?__proto__=1", JSON.parse('{ "__proto__": "1" }')],
])("the query of `%s`", async (address, query) => {
	const { request } = await listen(
		new HTTPServer({ server: openServer() }, [
			{ "/": (incoming, response) => response.json(incoming.query) },
		]),
	);

	expect(await (await request(`/${address}`)).json()).toEqual(query);
});

test("the path and the query string are the two parts of the address as they came", async () => {
	const { send } = await listen(
		new HTTPServer({ server: openServer() }, [
			{
				"/*": ({ path, querystring }, response) =>
					response.json([path, querystring]),
			},
		]),
	);
	const get = async (address: string) =>
		JSON.parse(
			getBody(
				await send(
					`GET ${address} HTTP/1.1\r\nHost: shop.example\r\nConnection: close\r\n\r\n`,
				),
			),
		);

	expect(await get("/%D1%87?a=%20?b")).toEqual(["/%D1%87", "a=%20?b"]);
	expect(await get("/tea")).toEqual(["/tea", ""]);
});

test.each([
	["/named/%D1%87%D0%B0%D0%B9%20x", { name: "чай x" }],
	["/named/a%2Fb", { name: "a/b" }],
	["/named/100%", { name: "100%" }],
	["/named/plain+plus", { name: "plain+plus" }],
	["/wild/%D1%87/a%20b", { 0: "ч/a b" }],
	["/optional/%D1%87", { id: "ч" }],
	["/optional", {}],
])("the params of `%s`", async (address, params) => {
	const answer: RequestHandler = (incoming, response) =>
		response.json({ ...incoming.params });
	const { send } = await listen(
		new HTTPServer({ server: openServer() }, [
			{
				"/named/:name": answer,
				"/wild/*": answer,
				"/optional/:id?": answer,
			},
		]),
	);
	const received = JSON.parse(
		getBody(
			await send(
				`GET ${address} HTTP/1.1\r\nHost: shop.example\r\nConnection: close\r\n\r\n`,
			),
		),
	);
	const [name] = Object.keys(params);

	expect(received).toMatchObject(params);

	/* The same value has its place by number too */
	if (name && name !== "0")
		expect(received[1]).toBe(Object.values(params)[0] as string);
});

test("each handler gets the params of its own path", async () => {
	const seen: unknown[] = [];
	const { request } = await listen(
		new HTTPServer({ server: openServer() })
			.get(
				"/shop/*",
				({ params }, _response, next) => {
					seen.push({ ...params });

					return next();
				},
				1,
			)
			.get(/^\/shop\/(\w+)\/(\w+)$/, ({ params }, response) => {
				seen.push({ ...params });
				response.text("");
			}),
	);

	await request("/shop/tea/green");

	expect(seen).toEqual([
		{ 0: "tea/green", 1: "tea/green" },
		{ 0: undefined, 1: "tea", 2: "green" },
	]);
});

test.each([
	["Bearer abc.DEF-1==", "abc.DEF-1=="],
	["bearer abc", "abc"],
	["BEARER   abc", "abc"],
	["Bearer", null],
	["Bearerabc", null],
	["Basic abc", null],
	["Basic Bearer abc", null],
	[undefined, null],
])("the bearer token of `%s`", async (authorization, bearer) => {
	const { request } = await listen(
		new HTTPServer({ server: openServer() }, [
			{ "/": (incoming, response) => response.json(incoming.bearer) },
		]),
	);
	const response = await request("/", {
		headers: authorization ? { Authorization: authorization } : {},
	});

	expect(await response.json()).toBe(bearer);
});
