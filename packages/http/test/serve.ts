import { afterEach, beforeEach, spyOn } from "bun:test";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { connect } from "node:net";
import { buffer } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";
import { HTTPServer } from "../src";

const servers: HTTPServer[] = [];

let consoleError: ReturnType<typeof spyOn>;
let consoleInfo: ReturnType<typeof spyOn>;

function ignore() {
	// Nothing to do with what it gets
}

/** Closes the servers of a test after it, and keeps the console quiet. For the top of a file */
export function useServers() {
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
}

/**
 * A server for the option `server`, on a free port of `127.0.0.1`. With `port: 0` it would be open on all addresses, and
 * macOS gives for them also a port that another program holds on `127.0.0.1`: that program would answer the test
 */
export const openServer = () =>
	createServer(HTTPServer.makeProps({})).listen(0, "127.0.0.1");

/** The errors the server has put into the log */
export const getLogged = () =>
	consoleError.mock.calls.map((args: unknown[]) => args.at(-1));

export async function listen(httpServer: HTTPServer) {
	const { server } = httpServer;

	servers.push(httpServer);

	if (!server.listening)
		await new Promise((resolve) => void server.once("listening", resolve));

	const { port } = server.address() as AddressInfo;

	return {
		request: (address: string, init?: RequestInit) =>
			fetch(`http://127.0.0.1:${port}${address}`, {
				signal: AbortSignal.timeout(2000),
				...init,
			}),

		/**
		 * Sends the parts as they are, one after another, and returns all that came until the server closed the
		 * connection: `fetch` would hide what goes over the wire
		 */
		async send(...parts: (string | Uint8Array)[]) {
			const socket = connect(port, "127.0.0.1").setNoDelay();
			const received = buffer(socket);

			for (const part of parts) {
				socket.write(part);
				await sleep(5);
			}

			return (await received).toString();
		},
	};
}
