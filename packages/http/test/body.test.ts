import { expect, test } from "bun:test";
import { setTimeout as sleep } from "node:timers/promises";
import {
	HTTPServer,
	type Options,
	type Request,
	RequestError,
	type RequestHandler,
} from "../src";
import { getLogged, listen, openServer, useServers } from "./serve";

/* A handler gets the body as the client sent it, up to the limit */

useServers();

const serve = (
	handlers: Record<string, RequestHandler>,
	options: Options = {},
) =>
	listen(
		new HTTPServer({ server: openServer(), ...options }, [{ POST: handlers }]),
	);

/** The request with the body in the parts given, each in a packet of its own */
function post(path: string, ...parts: Uint8Array[]) {
	const length = parts.reduce((sum, part) => sum + part.length, 0);

	return [
		`POST ${path} HTTP/1.1\r\nHost: shop.example\r\nConnection: close\r\nContent-Length: ${length}\r\n\r\n`,
		...parts,
	];
}

const getBody = (answer: string) =>
	answer.slice(answer.indexOf("\r\n\r\n") + 4);
const getStatus = (answer: string) => Number(answer.split(" ", 2)[1]);

const readers = {
	bytes: async ({ body }) => [...(await body.bytes())],
	arrayBuffer: async ({ body }) => [
		...new Uint8Array(await body.arrayBuffer()),
	],
	text: ({ body }) => body.text(),
	json: ({ body }) => body.json(),
	urlEncoded: ({ body }) => body.urlEncoded(),
} satisfies Record<string, (request: Request) => Promise<unknown>>;

const word = Buffer.from("“чай” 🍵");

test("a letter whose bytes come in different packets stays whole", async () => {
	const { send } = await serve({
		"/": async ({ body }, response) => response.text(await body.text()),
	});

	const answers = await Promise.all(
		Array.from({ length: word.length - 1 }, (_, index) =>
			send(...post("/", word.subarray(0, index + 1), word.subarray(index + 1))),
		),
	);

	expect(answers.length).toBeGreaterThan(10);

	for (const answer of answers)
		expect(answer).toEndWith(`\r\n\r\n${word.toString()}`);
});

test("a binary body comes byte for byte, and its `ArrayBuffer` holds nothing else", async () => {
	const bytes = Uint8Array.from({ length: 256 }, (_, index) => index);
	const { request } = await serve({
		"/bytes": async (incoming, response) =>
			response.json(await readers.bytes(incoming)),
		"/arrayBuffer": async (incoming, response) =>
			response.json(await readers.arrayBuffer(incoming)),
	});

	for (const path of ["/bytes", "/arrayBuffer"]) {
		const response = await request(path, { method: "POST", body: bytes });

		expect(await response.json()).toEqual([...bytes]);
	}
});

for (const [name, read] of Object.entries(readers) as [
	keyof typeof readers,
	(request: Request) => Promise<unknown>,
][])
	for (const [kind, content, expected] of [
		["an empty body", "", { bytes: [], text: "", json: null, urlEncoded: {} }],
		["a body", "7", { bytes: [55], text: "7", json: 7, urlEncoded: { 7: "" } }],
	] as const)
		test(`${kind} is given by ${name}() as many times as it is asked for`, async () => {
			const { request } = await serve({
				"/": async (incoming, response) =>
					response.json([
						...(await Promise.all([read(incoming), read(incoming)])),
						await read(incoming),
					]),
			});
			const response = await request("/", { method: "POST", body: content });
			const value = expected[name === "arrayBuffer" ? "bytes" : name];

			expect(await response.json()).toEqual([value, value, value]);
		});

test("a body that is not JSON: 400 for the client, nothing for the log, and the handler can tell", async () => {
	const { request } = await serve({
		"/": async ({ body }, response) => response.json(await body.json()),
		"/caught": async ({ body }, response) => {
			try {
				await body.json();
			} catch (error) {
				response.json({
					isRequestError: error instanceof RequestError,
					cause: (error as Error).cause instanceof SyntaxError,
				});
			}
		},
	});
	const init = { method: "POST", body: '{"name": ' };
	const response = await request("/", init);

	expect(response.status).toBe(400);
	expect(await response.text()).toBe("Bad Request");
	expect(await (await request("/caught", init)).json()).toEqual({
		isRequestError: true,
		cause: true,
	});
	expect(getLogged()).toEqual([]);
});

test("a body that a stream has taken is not told as an empty one", async () => {
	const { request } = await serve({
		"/": async ({ body }, response) => {
			let size = 0;

			for await (const chunk of body.stream()) size += chunk.length;

			response.json({
				size,
				error: await body.text().catch((error) => error.message),
			});
		},
	});
	const response = await request("/", { method: "POST", body: "tea" });

	expect(await response.json()).toEqual({
		size: 3,
		error: "The body has already been read as a stream",
	});
});

test("a client that leaves in the middle of the body: the read ends with an error", async () => {
	const { promise, resolve } = Promise.withResolvers<unknown>();
	const { request } = await serve({
		"/": ({ body }) => body.text().catch((error) => resolve(error)),
	});
	const abort = new AbortController();
	const answer = request("/", {
		method: "POST",
		signal: abort.signal,
		body: new ReadableStream({
			async start(controller) {
				controller.enqueue(new Uint8Array(10));
				await sleep(50);
				abort.abort();
			},
		}),
	}).catch((error: Error) => error.name);

	expect(await answer).toBe("AbortError");
	expect(
		await Promise.race([promise, sleep(1000, "still waits")]),
	).toBeInstanceOf(Error);
});

/* The limit */

const chunked = (path: string, size: number) => [
	`POST ${path} HTTP/1.1\r\nHost: shop.example\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n`,
	`${size.toString(16)}\r\n${"x".repeat(size)}\r\n`,
	"0\r\n\r\n",
];

for (const [name, read] of Object.entries(readers))
	test(`${name}() of a body over the limit: 413 and nothing in the log, whether its length is told or not`, async () => {
		const { send } = await serve(
			{
				"/": async (incoming, response) => {
					await read(incoming);
					response.text("read");
				},
			},
			{ bodyLimit: 10 },
		);

		for (const parts of [post("/", Buffer.alloc(11, "x")), chunked("/", 11)]) {
			const answer = await send(...parts);

			expect(getStatus(answer)).toBe(413);
			expect(getBody(answer)).toBe("Content Too Large");
		}

		expect(getLogged()).toEqual([]);
	});

test("a body over the limit is refused after all of it has come, or a client busy sending would not see the answer", async () => {
	const isWhole: boolean[] = [];
	const { send } = await serve(
		{
			"/": async (incoming) => {
				try {
					await incoming.body.bytes();
				} finally {
					isWhole.push(incoming.complete);
				}
			},
		},
		{ bodyLimit: 10 },
	);

	expect(getStatus(await send(...chunked("/", 11)))).toBe(413);
	expect(isWhole).toEqual([true]);
});

test("a body as large as the limit is read", async () => {
	const { send } = await serve(
		{ "/": async ({ body }, response) => response.text(await body.text()) },
		{ bodyLimit: 10 },
	);

	for (const parts of [post("/", Buffer.alloc(10, "x")), chunked("/", 10)])
		expect(getBody(await send(...parts))).toBe("x".repeat(10));
});

test("the limit is 1 MiB unless told otherwise, and there may be none", async () => {
	const handlers: Record<string, RequestHandler> = {
		"/": async ({ body }, response) =>
			response.json((await body.bytes()).length),
	};
	const [usual, unlimited] = await Promise.all([
		serve(handlers),
		serve(handlers, { bodyLimit: Number.POSITIVE_INFINITY }),
	]);
	const getInit = (size: number) => ({
		method: "POST",
		body: new Uint8Array(size),
	});

	expect((await usual.request("/", getInit(1_048_576))).status).toBe(200);
	expect((await usual.request("/", getInit(1_048_577))).status).toBe(413);
	expect(await (await unlimited.request("/", getInit(3_000_000))).json()).toBe(
		3_000_000,
	);
});

test("a stream has no limit", async () => {
	const { request } = await serve(
		{
			"/": async ({ body }, response) => {
				let size = 0;

				for await (const chunk of body.stream()) size += chunk.length;

				response.json(size);
			},
		},
		{ bodyLimit: 10 },
	);

	expect(
		await (
			await request("/", { method: "POST", body: new Uint8Array(100_000) })
		).json(),
	).toBe(100_000);
});

test("after a body over the limit the connection goes on with the next request", async () => {
	const { send } = await serve(
		{ "/": async ({ body }, response) => response.text(await body.text()) },
		{ bodyLimit: 10 },
	);
	const head = "POST / HTTP/1.1\r\nHost: shop.example\r\n";
	const [large, ...rest] = chunked("/", 100_000);
	const answer = await send(
		large.replace("Connection: close\r\n", ""),
		...rest,
		`${head}Content-Length: 20\r\n\r\n${"y".repeat(20)}`,
		`${head}Connection: close\r\nContent-Length: 4\r\n\r\nlast`,
	);

	expect(answer.match(/HTTP\/1\.1 \d+/g)).toEqual([
		"HTTP/1.1 413",
		"HTTP/1.1 413",
		"HTTP/1.1 200",
	]);
	expect(answer).toEndWith("last");
});
