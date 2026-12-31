import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { Err } from "@nesvet/n";
import { WS } from "../src/client";
import { WSServer, type WSServerClient } from "../src/server";

/* Every request ends: with a response, or with an error that says what became of it. A handler that fails does not end the process */

const failure = new Error("connect ECONNREFUSED 10.0.0.7");

/** What the other side learns about a failure that was not meant for it */
const internal = { message: "Internal error", tag: "internal" };

const cleanups: (() => void)[] = [];

const unhandled: unknown[] = [];
const collectUnhandled = (error: unknown) => void unhandled.push(error);

let consoleError: ReturnType<typeof spyOn>;
let consoleInfo: ReturnType<typeof spyOn>;

function ignore() {
	// Nothing to do with what it gets
}

const logged = () =>
	consoleError.mock.calls.map((args: unknown[]) => args.at(-1));

beforeEach(() => {
	unhandled.length = 0;
	process.on("unhandledRejection", collectUnhandled);
	process.on("uncaughtException", collectUnhandled);
	consoleError = spyOn(console, "error").mockImplementation(ignore);
	consoleInfo = spyOn(console, "info").mockImplementation(ignore);
});

afterEach(async () => {
	await sleep(10);

	for (const cleanup of cleanups.splice(0).toReversed()) cleanup();

	await sleep(10);
	process.off("unhandledRejection", collectUnhandled);
	process.off("uncaughtException", collectUnhandled);
	consoleError.mockRestore();
	consoleInfo.mockRestore();

	expect(unhandled).toEqual([]);
});

/** A server and a client connected to it. `wssc` is the server's side of the latest connection */
async function connect(options: { reconnectAfter?: number | null } = {}) {
	/* On all addresses macOS also gives a port that another program holds on `127.0.0.1` */
	const server = createServer().listen(0, "127.0.0.1");
	const wss = new WSServer({ server });

	cleanups.push(() => {
		for (const wssc of wss.clients) wssc.terminate();

		wss.server.close();
	});

	const state = { wss } as {
		wss: WSServer;
		ws: WS;
		wssc: WSServerClient;
		opened: Promise<void>;
	};

	wss.on("client-connect", (wssc) => {
		state.wssc = wssc;
	});

	if (!wss.server.listening)
		await new Promise((resolve) => void wss.server.once("listening", resolve));

	state.ws = new WS({
		url: `ws://127.0.0.1:${(wss.server.address() as AddressInfo).port}`,
		immediately: false,
		reconnectAfter: 20,
		...options,
	});
	cleanups.push(() => state.ws.destroy());

	await state.ws.open();

	while (!state.wssc) await sleep(1);

	return state;
}

/** How a request ended. One that did not end in a second is `pending` */
const outcome = (request: Promise<unknown>): Promise<unknown> =>
	Promise.race([
		request.then(
			(result) => ({ result }),
			(error: Error) => ({ error: { ...error, message: error.message } }),
		),
		sleep(1000, "pending" as const),
	]);

/** Resolves when the other side has got the request, and never answers it */
function makeSilentListener() {
	const received = Promise.withResolvers<void>();

	return {
		received: received.promise,
		listener: () => {
			received.resolve();

			return new Promise(ignore);
		},
	};
}

const closed = {
	error: expect.objectContaining({
		message: "Connection closed before the response",
		tag: "connectionclosed",
	}),
};
const destroyed = {
	error: expect.objectContaining({
		message: "WS has been destroyed",
		tag: "destroyed",
	}),
};

test("requests get their results, both ways and in both forms", async () => {
	const { ws, wss, wssc } = await connect();

	wss.onRequest("sum", (_, a: number, b: number) => a + b);
	ws.onRequest("sum", (a: number, b: number) => a + b);

	expect(await outcome(ws.sendRequest("sum", 1, 2))).toEqual({ result: 3 });
	expect(await outcome(wssc.sendRequest("sum", 3, 4))).toEqual({ result: 7 });
	expect(
		await new Promise(
			(resolve) =>
				void ws.sendRequest("sum", 5, 6, (...args: unknown[]) => resolve(args)),
		),
	).toEqual([null, 11]);
	expect(
		await new Promise(
			(resolve) =>
				void wssc.sendRequest("sum", 7, 8, (...args: unknown[]) =>
					resolve(args),
				),
		),
	).toEqual([null, 15]);
	expect(await outcome(ws.sendRequest("unknown"))).toEqual({
		error: { message: 'Unknown request kind "unknown"' },
	});
	expect(await outcome(wssc.sendRequest("unknown"))).toEqual({
		error: { message: 'Unknown request kind "unknown"' },
	});
});

const circular: Record<string, unknown> = {};
circular.itself = circular;

for (const [name, listener, expected, inLog] of [
	[
		"throws an error with fields",
		() => {
			throw Object.assign(new Error("No such user"), {
				tag: "nouser",
				userId: 7,
			});
		},
		{ message: "No such user", tag: "nouser", userId: 7 },
		expect.objectContaining({ tag: "nouser" }),
	],
	["rejects", () => Promise.reject(failure), internal, failure],
	[
		"throws an error of a database, with fields",
		() => {
			throw Object.assign(
				new Error('E11000 duplicate key: { email: "ann@example.com" }'),
				{ code: 11000, keyValue: { email: "ann@example.com" } },
			);
		},
		internal,
		expect.objectContaining({ code: 11000 }),
	],
	[
		"throws an `Err` without a tag",
		() => {
			throw new Err("Too long");
		},
		{ message: "Too long", name: "Err-or", tag: null },
		expect.objectContaining({ message: "Too long" }),
	],
	[
		"throws an error with an enumerable cause",
		() => {
			throw Object.assign(new Error("Failed"), {
				cause: failure,
				tag: "failed",
			});
		},
		{ message: "Failed", tag: "failed" },
		expect.objectContaining({ cause: failure }),
	],
	[
		"throws a string",
		() => {
			// biome-ignore lint/style/useThrowOnlyError: the test is about such a throw
			throw "refused";
		},
		internal,
		"refused",
	],
	[
		"throws nothing",
		() => {
			// biome-ignore lint/style/useThrowOnlyError: the test is about such a throw
			throw undefined;
		},
		internal,
		undefined,
	],
	[
		"throws an object",
		() => {
			// biome-ignore lint/style/useThrowOnlyError: the test is about such a throw
			throw { code: 7 };
		},
		internal,
		{ code: 7 },
	],
	[
		"returns a BigInt",
		() => 1n,
		{
			message: 'Result of the request "fail" is not serializable',
			name: "Err-or",
			tag: "notserializable",
		},
		expect.objectContaining({ cause: expect.any(TypeError) }),
	],
	[
		"returns a circular object",
		() => circular,
		{
			message: 'Result of the request "fail" is not serializable',
			name: "Err-or",
			tag: "notserializable",
		},
		expect.objectContaining({ cause: expect.any(TypeError) }),
	],
	[
		"throws an error whose fields are not serializable",
		() => {
			throw Object.assign(new Error("Failed"), { circular, tag: "failed" });
		},
		{ message: "Failed", tag: "failed" },
		expect.objectContaining({ message: "Failed" }),
	],
] as [string, () => unknown, { message: string }, unknown][])
	test(`a listener that ${name}: an error for the other side and for the log`, async () => {
		const { ws, wss, wssc } = await connect();

		wss.onRequest("fail", listener);
		ws.onRequest("fail", listener);

		expect(await outcome(ws.sendRequest("fail"))).toEqual({ error: expected });
		expect(await outcome(wssc.sendRequest("fail"))).toEqual({
			error: expected,
		});
		expect(logged()).toEqual([inLog, inLog]);
	});

test("in the form with a callback, a failure is an `Error` too", async () => {
	const { ws, wss } = await connect();

	wss.onRequest("fail", () => {
		throw Object.assign(new Error("Failed"), { tag: "failed" });
	});

	const [error] = await new Promise<unknown[]>(
		(resolve) =>
			void ws.sendRequest("fail", (...args: unknown[]) => resolve(args)),
	);

	expect(error).toBeInstanceOf(Error);
	expect(error).toMatchObject({ message: "Failed", tag: "failed" });
});

for (const [name, close] of [
	["the server drops the connection", ({ wssc }) => wssc.terminate()],
	["the server closes the connection", ({ wssc }) => wssc.close()],
	["the client closes the connection", ({ ws }) => ws.close()],
	[
		"the client reopens the connection",
		({ ws }) => void ws.open().catch(ignore),
	],
	["the client is destroyed", ({ ws }) => ws.destroy()],
] as [string, (state: Awaited<ReturnType<typeof connect>>) => void][])
	test(`${name}: requests that were sent fail on both sides`, async () => {
		const state = await connect();
		const { ws, wss, wssc } = state;
		const atServer = makeSilentListener();
		const atClient = makeSilentListener();

		wss.onRequest("wait", atServer.listener);
		ws.onRequest("wait", atClient.listener);

		const outcomes = Promise.all([
			outcome(ws.sendRequest("wait")),
			outcome(wssc.sendRequest("wait")),
			outcome(
				new Promise(
					(resolve, reject) =>
						void ws.sendRequest("wait", (error: Error | null) =>
							error ? reject(error) : resolve(null),
						),
				),
			),
			outcome(
				new Promise(
					(resolve, reject) =>
						void wssc.sendRequest("wait", (error: Error | null) =>
							error ? reject(error) : resolve(null),
						),
				),
			),
		]);

		await Promise.all([atServer.received, atClient.received]);
		close(state);

		expect(await outcomes).toEqual([closed, closed, closed, closed]);
		expect(await outcome(wssc.sendRequest("wait"))).toEqual(closed);
	});

test("a request made without a connection waits for it, through a failed attempt too", async () => {
	const { ws, wss, wssc } = await connect({ reconnectAfter: null });

	wss.onRequest("echo", (_, value: string) => value);

	const disconnected = new Promise((resolve) => void ws.once("close", resolve));
	wssc.terminate();
	await disconnected;

	const request = outcome(ws.sendRequest("echo", "queued"));
	const { url } = ws;

	await ws.open({ url: "ws://127.0.0.1:1" }).catch(ignore);
	await sleep(20);
	await ws.open({ url });

	expect(await request).toEqual({ result: "queued" });

	// Out of the queue, it is as any other request
	const { listener, received } = makeSilentListener();

	wss.onRequest("wait", listener);
	ws.close();

	const waiting = outcome(ws.sendRequest("wait"));

	await ws.open();
	await received;
	ws.close();

	expect(await waiting).toEqual(closed);
});

test("a listener of `open` that closes the connection leaves the queue for the next one", async () => {
	const { ws, wss } = await connect({ reconnectAfter: null });

	wss.onRequest("echo", (_, value: string) => value);
	ws.close();
	ws.once("open", () => ws.close());

	const request = outcome(ws.sendRequest("echo", "queued"));

	await ws.open();
	await sleep(20);
	await ws.open();

	expect(await request).toEqual({ result: "queued" });
	expect(await outcome(ws.sendRequest("echo", "next"))).toEqual({
		result: "next",
	});
});

test("a destroyed client fails the requests of the queue and every new one", async () => {
	const { ws } = await connect();

	ws.close();

	const queued = outcome(ws.sendRequest("echo", "queued"));

	ws.destroy();

	expect(await queued).toEqual(destroyed);
	expect(await outcome(ws.sendRequest("echo", "new"))).toEqual(destroyed);
});

test("a response that is late for its connection does not answer a request of the next one", async () => {
	const { ws, wss, wssc } = await connect();
	const late = Promise.withResolvers<string>();
	const received = Promise.withResolvers<void>();

	ws.onRequest("first", () => {
		received.resolve();

		return late.promise;
	});
	ws.onRequest("second", async () => {
		await sleep(50);

		return "second";
	});

	const first = outcome(wssc.sendRequest("first"));

	await received.promise;

	const connected = new Promise<WSServerClient>(
		(resolve) => void wss.once("client-connect", resolve),
	);
	wssc.terminate();

	// The first request of either connection has the same id
	const second = outcome((await connected).sendRequest("second"));

	await sleep(10);
	late.resolve("first");

	expect(await first).toEqual(closed);
	expect(await second).toEqual({ result: "second" });
});

test("a request made in the callback of one that failed goes over the next connection", async () => {
	const { ws, wss, wssc } = await connect();
	const { listener, received } = makeSilentListener();

	wss.onRequest("wait", listener);
	wss.onRequest("echo", (_, value: string) => value);

	const retried = outcome(
		new Promise(
			(resolve) =>
				void ws.sendRequest("wait", () =>
					resolve(ws.sendRequest("echo", "retried")),
				),
		),
	);

	await received;
	wssc.terminate();

	expect(await retried).toEqual({ result: "retried" });
});

test("a callback that throws does not keep the others from their errors, nor the client from reconnecting", async () => {
	const { ws, wss, wssc } = await connect();
	const { listener, received } = makeSilentListener();

	wss.onRequest("wait", listener);
	wss.onRequest("echo", (_, value: string) => value);
	ws.sendRequest("wait", () => {
		throw failure;
	});

	const other = outcome(ws.sendRequest("wait"));

	await received;
	await sleep(10);
	wssc.terminate();

	expect(await other).toEqual(closed);
	expect(logged()).toContain(failure);
	expect(await outcome(ws.sendRequest("echo", "again"))).toEqual({
		result: "again",
	});
});

test("arguments that are not serializable fail the request and leave nothing behind", async () => {
	const { ws, wss } = await connect();

	wss.onRequest("echo", (_, value: string) => value);

	expect(await outcome(ws.sendRequest("echo", 1n))).toEqual({
		error: expect.objectContaining({
			message: expect.stringContaining("BigInt"),
		}),
	});
	expect(await outcome(ws.sendRequest("echo", "next"))).toEqual({
		result: "next",
	});
});

test.each([0, "0"])("a server opens the port %p by itself", async (port) => {
	const { server } = new WSServer({ port });

	cleanups.push(() => void server.close());

	if (!server.listening)
		await new Promise((resolve) => void server.once("listening", resolve));

	expect((server.address() as AddressInfo).port).toBeGreaterThan(0);
});
