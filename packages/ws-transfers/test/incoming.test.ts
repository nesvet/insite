// biome-ignore-all lint/suspicious/noExplicitAny: a stand-in for a server that the test does not need whole

import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { WS } from "insite-ws/client";
import { WSServer, type WSServerClient } from "insite-ws/server";
import { headers } from "../src/common";
import { IncomingTransport, OutgoingTransport } from "../src/node";
import type { IncomingTransferListener } from "../src/types";

/* A client sends what it wants, in any order. The listeners get only what they have agreed to, and a failure ends the transfer, not the process */

type Listener = IncomingTransferListener<WSServerClient, any>;

const cleanups: (() => void)[] = [];

const unhandled: unknown[] = [];
const collectUnhandled = (error: unknown) => void unhandled.push(error);

let consoleError: ReturnType<typeof spyOn>;
let consoleInfo: ReturnType<typeof spyOn>;

function ignore() {
	// Nothing to do with what it gets
}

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

const logged = () =>
	consoleError.mock.calls.map((args: unknown[]) => args.at(-1));

/** Waits until it is so, for a second at most. What was not so is told by the `expect` after it */
async function until(isSo: () => boolean) {
	for (let i = 0; i < 200 && !isSo(); i++) await sleep(5);
}

/** A server that listens to transfers of the kind `file`, and a client. `received` holds what the server has sent about them */
async function connect(listener: Listener) {
	/* On all addresses macOS also gives a port that another program holds on `127.0.0.1` */
	const server = createServer().listen(0, "127.0.0.1");
	const wss = new WSServer({ server, quiet: true });

	cleanups.push(() => {
		for (const wssc of wss.clients) wssc.terminate();

		wss.server.close();
	});

	new IncomingTransport<WSServerClient>(wss as any).on("file", listener);

	if (!wss.server.listening)
		await new Promise((resolve) => void wss.server.once("listening", resolve));

	const ws = new WS({
		url: `ws://127.0.0.1:${(wss.server.address() as AddressInfo).port}`,
		immediately: false,
		quiet: true,
	});
	cleanups.push(() => ws.destroy());

	const received: unknown[][] = [];
	ws.on("message", (...message: unknown[]) => void received.push(message));

	await ws.open();

	return { ws, received };
}

const refusal = Object.assign(new Error("No rights"), { tag: "norights" });

const internal = new Error("connect ECONNREFUSED 10.0.0.7");

const props = { type: "string", collect: true, size: 3, metadata: {} };

test("a transfer goes through, to the listener and back", async () => {
	const data: unknown[] = [];
	const { ws } = await connect({
		end: (_, transfer) => data.push(transfer.data),
	});

	// biome-ignore lint/correctness/noUnusedInstantiation: the constructor adds the listeners to the socket
	new OutgoingTransport(ws);

	await new Promise<void>(
		(resolve, reject) =>
			void (ws as any).transfer("file", {
				data: { text: "x".repeat(600_000) },
				onEnd: () => resolve(),
				onError: (_ws: unknown, _transfer: unknown, error: Error) =>
					reject(error),
			}),
	);

	expect(data).toEqual([{ text: "x".repeat(600_000) }]);
});

for (const [name, begin, message] of [
	[
		"throws",
		() => {
			throw refusal;
		},
		"No rights",
	],
	["rejects", () => Promise.reject(refusal), "No rights"],
	[
		"rejects later",
		() =>
			sleep(20).then(() => {
				throw refusal;
			}),
		"No rights",
	],
	["returns `false`", () => false, "Transfer was rejected by receiver"],
	[
		"returns `false` later",
		() => sleep(20, false),
		"Transfer was rejected by receiver",
	],
	[
		"fails for a reason of its own",
		() => {
			throw internal;
		},
		"Internal error",
	],
] as [string, () => unknown, string][])
	test(`\`begin\` ${name}: what the client sends anyway reaches no listener`, async () => {
		const chunk = mock(ignore);
		const end = mock(ignore);
		const onError = mock(ignore);
		const { ws, received } = await connect({
			begin,
			chunk,
			end,
			error: onError,
		});

		ws.sendMessage(headers.request, "file", "1", props);
		ws.sendMessage(headers.chunk, "1", "abc");
		ws.sendMessage(headers.sent, "1");
		await until(() => received.length > 0 && onError.mock.calls.length > 0);
		ws.sendMessage(headers.chunk, "1", "abc");
		ws.sendMessage(headers.sent, "1");
		await sleep(20);

		expect(received).toEqual([[headers.error, "1", message]]);
		expect(onError).toHaveBeenCalledTimes(1);
		expect(chunk).not.toHaveBeenCalled();
		expect(end).not.toHaveBeenCalled();
	});

for (const stage of ["chunk", "end"] as const)
	for (const [error, message] of [
		[refusal, "No rights"],
		[internal, "Internal error"],
	] as const)
		test(`\`${stage}\` fails with "${error.message}": the client learns "${message}", and the listener of errors gets the error`, async () => {
			const onError = mock(ignore as (...args: unknown[]) => void);
			const { ws, received } = await connect({
				[stage]: () => Promise.reject(error),
				error: onError,
			});

			ws.sendMessage(headers.request, "file", "1", props);
			await until(() => received.length > 0);
			ws.sendMessage(headers.chunk, "1", "abc");
			ws.sendMessage(headers.sent, "1");
			await until(
				() =>
					received.at(-1)?.[0] === headers.error &&
					onError.mock.calls.length > 0 &&
					logged().length > 0,
			);

			expect(received.filter(([kind]) => kind !== headers.progress)).toEqual([
				[headers.confirm, "1", null],
				[headers.error, "1", message],
			]);
			expect(onError.mock.calls.map((args) => args[2])).toEqual([error]);
			expect(logged()).toEqual([error]);
		});

test("a transfer ends once, however many times the client says so", async () => {
	const end = mock(() => sleep(20));
	const { ws, received } = await connect({ end });

	ws.sendMessage(headers.request, "file", "1", props);
	await until(() => received.length > 0);
	ws.sendMessage(headers.chunk, "1", "abc");
	ws.sendMessage(headers.sent, "1");
	ws.sendMessage(headers.sent, "1");
	await until(() => end.mock.calls.length > 0);
	await sleep(50);

	expect(end).toHaveBeenCalledTimes(1);
});

test("a listener of errors that fails does not end the process", async () => {
	const { ws, received } = await connect({
		begin: () => false,
		error: () => Promise.reject(internal),
	});

	ws.sendMessage(headers.request, "file", "1", props);
	await until(() => received.length > 0 && logged().length > 0);

	expect(received).toEqual([
		[headers.error, "1", "Transfer was rejected by receiver"],
	]);
	expect(logged()).toEqual([internal]);
});

for (const message of [
	[headers.request],
	[headers.request, "file", "1"],
	[headers.request, "file", "1", null],
	[headers.request, "file", "1", { type: "toString" }],
	[headers.request, "file", "1", { type: "__proto__" }],
	[headers.request, "file", "1", { type: ["string"] }],
	[headers.chunk],
	[headers.chunk, "1", null],
	[headers.sent],
	[headers.abort],
])
	test(`a client that sends ${JSON.stringify(message)}: the server goes on`, async () => {
		const begin = mock(ignore);
		const { ws, received } = await connect({ begin });

		ws.sendMessage(...message);
		await sleep(10);

		expect(begin).not.toHaveBeenCalled();

		ws.sendMessage(headers.request, "file", "2", props);
		await until(() => received.at(-1)?.[1] === "2");

		expect(received.at(-1)).toEqual([headers.confirm, "2", null]);
	});

test("a chunk that is not a string ends the transfer", async () => {
	const end = mock(ignore);
	const { ws, received } = await connect({ end });

	ws.sendMessage(headers.request, "file", "1", props);
	await until(() => received.length > 0);
	ws.sendMessage(headers.chunk, "1", { length: 3 });
	ws.sendMessage(headers.sent, "1");
	await until(() => received.length > 1);

	expect(received).toEqual([
		[headers.confirm, "1", null],
		[headers.error, "1", "Chunk is not a string"],
	]);
	expect(end).not.toHaveBeenCalled();
});
