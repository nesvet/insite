import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

/** Opens a port, closes it and returns its number. Rejects if the port is taken */
async function tryPort(port: number, host?: string) {
	const server = createServer().listen(port, host);
	await once(server, "listening");
	const address = server.address() as AddressInfo;
	server.close();
	await once(server, "close");

	return address.port;
}

/**
 * A port for the options, which do not take 0. The app opens it on all addresses and the test comes to `127.0.0.1`, so it
 * is free on both: macOS looks only at the address it is asked for, and another program may hold the port on the other
 */
export async function findFreePort() {
	for (;;) {
		const port = await tryPort(0, "127.0.0.1");

		try {
			return await tryPort(port);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
		}
	}
}
