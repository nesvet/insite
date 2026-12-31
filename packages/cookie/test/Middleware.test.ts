import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { HTTPServer } from "insite-http";
import { CookieMiddleware } from "../src/server";

let consoleInfo: ReturnType<typeof spyOn>;
let httpServer: HTTPServer;

function ignore() {
	// Nothing to do with what it gets
}

function requestCookie(query: string) {
	const { port } = httpServer.server.address() as AddressInfo;

	return fetch(`http://127.0.0.1:${port}/cookie${query}`, {
		signal: AbortSignal.timeout(1000),
	});
}

beforeAll(async () => {
	consoleInfo = spyOn(console, "info").mockImplementation(ignore);
	/* On all addresses macOS also gives a port that another program holds on `127.0.0.1` */
	const server = createServer(HTTPServer.makeProps({})).listen(0, "127.0.0.1");

	httpServer = new HTTPServer({ server }, [new CookieMiddleware()]);
	await new Promise(
		(resolve) => void httpServer.server.once("listening", resolve),
	);
});

afterAll(() => {
	httpServer.server.closeAllConnections();
	httpServer.server.close();
	consoleInfo.mockRestore();
});

for (const [name, query] of [
	["no token", ""],
	["a token that is unknown or expired", "?expired"],
])
	test(`${name}: 404`, async () => {
		const response = await requestCookie(query);

		expect(response.status).toBe(404);
		expect(response.headers.get("set-cookie")).toBeNull();
	});
