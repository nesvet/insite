import { expect, test } from "bun:test";
import type { AddressInfo } from "node:net";
import { HTTPServer } from "../src";
import { listen, useServers } from "./serve";

/* The other tests come with a server of their own */

useServers();

test.each([0, "0"])("a server opens the port %p by itself", async (port) => {
	const httpServer = new HTTPServer({ port });

	await listen(httpServer);

	expect((httpServer.server.address() as AddressInfo).port).toBeGreaterThan(0);
});
