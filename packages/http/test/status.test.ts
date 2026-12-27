import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";
import { HTTPServer, type Options, type RequestHandler } from "../src";

/* The status a response leaves with */

const servers: HTTPServer[] = [];

let consoleError: ReturnType<typeof spyOn>;
let consoleInfo: ReturnType<typeof spyOn>;

function ignore() {
	// Nothing to do with what it gets
}

beforeEach(() => {
	consoleError = spyOn(console, "error").mockImplementation(ignore);
	consoleInfo = spyOn(console, "info").mockImplementation(ignore);
});

afterEach(() => {
	consoleError.mockRestore();
	consoleInfo.mockRestore();

	for (const { server } of servers.splice(0)) {
		server.closeAllConnections();
		server.close();
	}
});

/** Starts a server with the handler and returns the status and the body it answers with */
async function answerOf(handler: RequestHandler, options: Options = {}) {
	const httpServer = new HTTPServer({ port: 0, ...options }, [
		{ "/": handler },
	]);

	servers.push(httpServer);

	if (!httpServer.server.listening)
		await new Promise(
			(resolve) => void httpServer.server.once("listening", resolve),
		);

	const { port } = httpServer.server.address() as AddressInfo;
	const response = await fetch(`http://127.0.0.1:${port}/`, {
		signal: AbortSignal.timeout(1000),
	});

	return { status: response.status, body: await response.text() };
}

const methods: [
	name: string,
	end: (
		response: Parameters<RequestHandler>[1],
		...status: [] | [number]
	) => unknown,
	body: string,
][] = [
	["text", (response, ...status) => response.text("no", ...status), "no"],
	[
		"json",
		(response, ...status) => response.json({ code: "no" }, ...status),
		'{"code":"no"}',
	],
	[
		"urlEncoded",
		(response, ...status) => response.urlEncoded({ code: "no" }, ...status),
		"code=no",
	],
	[
		"stream",
		(response, ...status) => response.stream(Readable.from(["no"]), ...status),
		"no",
	],
	[
		"stream with headers",
		(response, ...status) =>
			response.stream(Readable.from(["no"]), { "X-Reason": "no" }, ...status),
		"no",
	],
	[
		"give a string",
		(response, ...status) => response.give("no", ...status),
		"no",
	],
	[
		"give an object",
		(response, ...status) => response.give({ code: "no" }, ...status),
		'{"code":"no"}',
	],
	[
		"give a stream",
		(response, ...status) => response.give(Readable.from(["no"]), ...status),
		"no",
	],
];

for (const [name, end, body] of methods) {
	test(`${name}: 200 when nobody set a status`, async () => {
		expect(await answerOf((_, response) => void end(response))).toEqual({
			status: 200,
			body,
		});
	});

	test(`${name}: the status set by status()`, async () => {
		expect(
			await answerOf((_, response) => void end(response.status(403))),
		).toEqual({ status: 403, body });
	});

	test(`${name}: the status set through statusCode`, async () => {
		expect(
			await answerOf((_, response) => {
				response.statusCode = 403;
				end(response);
			}),
		).toEqual({ status: 403, body });
	});

	test(`${name}: the argument over the status set before`, async () => {
		expect(
			await answerOf((_, response) => void end(response.status(403), 409)),
		).toEqual({ status: 409, body });
	});
}

test("error() answers with its status even when the server has no entry for it", async () => {
	expect(
		await answerOf((_, response) => void response.error(418, "teapot")),
	).toEqual({ status: 418, body: "teapot" });
});

test("error() wins over a status set before", async () => {
	expect(
		await answerOf((_, response) => void response.status(202).forbidden()),
	).toEqual({ status: 403, body: "Forbidden" });
});

test("an error handler of the app answers with the status of the error", async () => {
	const errors = {
		404: {
			statusCode: 404,
			body: "",
			handler: ((_, response) =>
				response.text("Nothing here")) satisfies RequestHandler,
		},
	} as unknown as Options["errors"];

	expect(
		await answerOf((_, response) => void response.notFound(), { errors }),
	).toEqual({ status: 404, body: "Nothing here" });
});

test("a handler that fails after it set a status answers 500", async () => {
	const errors = {
		500: {
			statusCode: 500,
			body: "",
			handler: ((_, response) =>
				response.text("Sorry")) satisfies RequestHandler,
		},
	} as unknown as Options["errors"];

	const fail: RequestHandler = (_, response) => {
		response.status(202);

		throw new Error("failed");
	};

	expect(await answerOf(fail)).toEqual({
		status: 500,
		body: "Internal Server Error",
	});
	expect(await answerOf(fail, { errors })).toEqual({
		status: 500,
		body: "Sorry",
	});
});
