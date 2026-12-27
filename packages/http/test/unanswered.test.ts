// biome-ignore-all lint/style/noNonNullAssertion: the test itself puts the value there

import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import { HTTPServer, type Options, type RequestHandler } from "../src";

/* Every request gets an answer or a closed connection, and a handler that fails does not end the process */

const failure = new Error("connect ECONNREFUSED 10.0.0.7");

const servers: HTTPServer[] = [];

const unhandled: unknown[] = [];
const collectUnhandled = (error: unknown) => void unhandled.push(error);

let consoleError: ReturnType<typeof spyOn>;
let consoleInfo: ReturnType<typeof spyOn>;

function ignore() {
	// Nothing to do with what it gets
}

const logged = () =>
	consoleError.mock.calls.map((args: unknown[]) => args.at(-1));
const loggedTitles = () =>
	consoleError.mock.calls.map((args: unknown[]) => args[0]);

beforeEach(() => {
	unhandled.length = 0;
	process.on("unhandledRejection", collectUnhandled);
	process.on("uncaughtException", collectUnhandled);
	consoleError = spyOn(console, "error").mockImplementation(ignore);
	consoleInfo = spyOn(console, "info").mockImplementation(ignore);
});

afterEach(async () => {
	await sleep(10);
	process.off("unhandledRejection", collectUnhandled);
	process.off("uncaughtException", collectUnhandled);
	consoleError.mockRestore();
	consoleInfo.mockRestore();

	for (const { server } of servers.splice(0)) {
		server.closeAllConnections();
		server.close();
	}

	expect(unhandled).toEqual([]);
});

/** Starts a server with the handlers and returns a function that requests a path of it and gives up in a second */
async function serve(
	handlers: Record<string, RequestHandler>,
	options: Options = {},
) {
	const httpServer = new HTTPServer({ port: 0, ...options }, [handlers]);

	servers.push(httpServer);

	if (!httpServer.server.listening)
		await new Promise(
			(resolve) => void httpServer.server.once("listening", resolve),
		);

	const { port } = httpServer.server.address() as AddressInfo;

	return (path: string, init?: Parameters<typeof fetch>[1]) =>
		fetch(`http://127.0.0.1:${port}${path}`, {
			signal: AbortSignal.timeout(1000),
			...init,
		});
}

/** How reading of the body ended: a timeout is not a closed connection */
const readBody = (response: Response) =>
	response.text().then(
		(text) => ({ text }),
		(error: Error) => ({ isClosed: error.name !== "TimeoutError" }),
	);

for (const [name, handler, expected] of [
	[
		"throws",
		() => {
			throw failure;
		},
		failure,
	],
	["rejects", () => Promise.reject(failure), failure],
	[
		"throws something other than an error",
		() => {
			// biome-ignore lint/style/useThrowOnlyError: the test is about such a throw
			throw "refused";
		},
		"refused",
	],
] as [string, RequestHandler, unknown][])
	test(`a handler that ${name}: 500 for the client, the error for the log`, async () => {
		const request = await serve({
			"/fail": handler,
			"/fine": (_, response) => response.text("fine"),
		});
		const response = await request("/fail?token=secret");

		expect(response.status).toBe(500);
		expect(await response.text()).toBe("Internal Server Error");
		expect(logged()).toEqual([expected]);
		expect(loggedTitles()).toEqual([expect.stringMatching(/ GET \/fail:$/)]);

		expect(await (await request("/fine")).text()).toBe("fine");
	});

test("the headers a handler set before it failed do not reach the client", async () => {
	const request = await serve({
		"/fail": (_, response) => {
			response.set({
				"Set-Cookie": "session=1",
				"Content-Encoding": "br",
				"Cache-Control": "max-age=3600",
			});

			throw failure;
		},
	});
	const response = await request("/fail");

	expect(response.status).toBe(500);
	expect(response.headers.get("set-cookie")).toBeNull();
	expect(response.headers.get("content-encoding")).toBeNull();
	expect(response.headers.get("cache-control")).toBeNull();
	expect(await response.text()).toBe("Internal Server Error");
});

test("a handler that fails in the middle of the body: the connection closes", async () => {
	const request = await serve({
		"/fail": async (_, response) => {
			response.writeHead(200);
			response.write("first half");
			await sleep(20);

			throw failure;
		},
	});

	expect(await readBody(await request("/fail"))).toEqual({ isClosed: true });
	expect(logged()).toEqual([failure]);
});

test("a handler that fails after it answered: the client gets the whole answer", async () => {
	const body = "x".repeat(1_000_000);
	const request = await serve({
		"/late": (_, response) => {
			response.text(body);

			throw failure;
		},
	});
	const response = await request("/late");

	expect(response.status).toBe(200);
	expect(await response.text()).toBe(body);
	expect(logged()).toEqual([failure]);
});

test("a custom handler of the error 500 answers, and one that fails itself closes the connection", async () => {
	const fail = () => {
		throw failure;
	};
	const custom = await serve(
		{ "/fail": fail },
		{
			errors: {
				500: {
					statusCode: 500,
					body: "",
					handler: ((_, response) =>
						response.text("Sorry", 500)) satisfies RequestHandler,
				},
			} as unknown as Options["errors"],
		},
	);
	const response = await custom("/fail");

	expect(response.status).toBe(500);
	expect(await response.text()).toBe("Sorry");

	const handlerFailure = new Error("no template");
	const broken = await serve(
		{ "/fail": fail },
		{
			errors: {
				500: {
					statusCode: 500,
					body: "",
					handler: () => {
						throw handlerFailure;
					},
				},
			} as unknown as Options["errors"],
		},
	);
	const rejection = await broken("/fail").catch((error: Error) => error);

	expect(rejection).toBeInstanceOf(Error);
	expect((rejection as Error).name).not.toBe("TimeoutError");
	expect(logged()).toEqual([failure, failure, handlerFailure]);
});

test("a handler up the chain may answer for the one it called", async () => {
	const request = await serve({
		"/chain/*": async (_, response, next) => {
			try {
				await next();
			} catch (error) {
				response.json({ caught: error === failure }, 502);
			}
		},
		"/*": () => {
			throw failure;
		},
	});
	const response = await request("/chain/link");

	expect(response.status).toBe(502);
	expect(await response.json()).toEqual({ caught: true });
	expect(logged()).toEqual([]);
});

test("nobody answers for the path: 404", async () => {
	const request = await serve({
		"/known": (_, response) => response.text("known"),
	});

	for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"]) {
		const response = await request("/unknown", { method });

		expect(response.status).toBe(404);
		expect(await response.text()).toBe("Not Found");
	}

	expect((await request("/known")).status).toBe(200);
});

test("every handler of the path passes the request on: 404", async () => {
	const request = await serve({
		"/passed": (_, _response, next) => next(),
	});

	expect((await request("/passed")).status).toBe(404);
});

test("a handler may answer after the ones it passed the request to did not", async () => {
	const request = await serve({
		"/fallback": async (_, response, next) => {
			await next();
			response.text("fallback");
		},
	});
	const response = await request("/fallback");

	expect(response.status).toBe(200);
	expect(await response.text()).toBe("fallback");
	expect(logged()).toEqual([]);
});

test("a handler may answer after it returned", async () => {
	const request = await serve({
		"/later": (_, response) =>
			void setTimeout(() => response.text("later"), 20),
	});
	const response = await request("/later");

	expect(response.status).toBe(200);
	expect(await response.text()).toBe("later");
});

test("a stream that fails: the connection closes, the error goes to the log", async () => {
	const request = await serve({
		"/stream": (_, response) =>
			response.stream(
				Readable.from(
					(async function* () {
						yield "first half";
						await sleep(20);

						throw failure;
					})(),
				),
			),
	});

	expect(await readBody(await request("/stream"))).toEqual({ isClosed: true });
	expect(logged()).toEqual([failure]);
});

test("a client that leaves: the stream it was reading is destroyed, nothing goes to the log", async () => {
	const source = new Readable({
		read() {
			setTimeout(() => this.push("tick"), 5);
		},
	});
	const request = await serve({
		"/stream": (_, response) => response.stream(source),
	});
	const controller = new AbortController();
	const response = await request("/stream", { signal: controller.signal });

	await response.body!.getReader().read();
	controller.abort();

	for (let i = 0; i < 50 && !source.destroyed; i++) await sleep(10);

	expect(source.destroyed).toBe(true);
	expect(logged()).toEqual([]);
});
