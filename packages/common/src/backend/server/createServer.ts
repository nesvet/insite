import http from "node:http";
import https from "node:https";

/** Any of them asks for encryption, also one that is not enough for it: then no client gets in, instead of all in plain text */
const TLS_OPTIONS = ["cert", "key", "pfx", "SNICallback"];

export function createServer(options: http.ServerOptions): http.Server;
export function createServer(options: https.ServerOptions): https.Server;
export function createServer(
	options: http.ServerOptions,
	port: number | string,
): Promise<http.Server>;
export function createServer(
	options: https.ServerOptions,
	port: number | string,
): Promise<https.Server>;
export function createServer(
	options: http.ServerOptions | https.ServerOptions,
	port?: number | string,
) {
	const server = TLS_OPTIONS.some((name) => name in options)
		? https.createServer(options)
		: http.createServer(options);

	return port
		? new Promise((resolve) => {
				server.on("listening", () => resolve(server));
				server.listen(port);
			})
		: server;
}
