// biome-ignore-all lint/suspicious/noExplicitAny: the arguments of a message are known to the app only

import type http from "node:http";
import type https from "node:https";
import {
	createServer,
	getRemoteAddress,
	isSecureServer,
	resolveSSL,
	showServerListeningMessage,
} from "insite-common/backend";
import { WebSocketServer } from "ws";
import { CODES } from "../common";
import { isQuietSymbol, requestListenersSymbol } from "./symbols";
import type { Options, RequestListener } from "./types";
import { WSServerClient } from "./WSServerClient";

export class WSServer<
	Client extends WSServerClient = WSServerClient,
> extends WebSocketServer<typeof WSServerClient> {
	constructor(options: Options<Client>) {
		const {
			icon = "🔌",
			name = "WS",
			ssl: _,
			port,
			server = createServer(WSServer.makeProps(options)),
			quiet = false,
			remoteAddressHeader,
			...wssOptions
		} = options;

		super({
			WebSocket: WSServerClient,
			...wssOptions,
			server,
		});

		this.icon = icon;
		this.name = name;

		this.server = server;

		if (options.server)
			void new Promise<void>(
				(resolve) =>
					void (server.listening ? resolve() : server.on("listening", resolve)),
			).then(() => showServerListeningMessage(this));
		else
			this.server.listen(
				typeof port === "string"
					? Number.parseInt(port, 10)
					: (port ?? (this.isS ? 443 : 80)),
				() => showServerListeningMessage(this),
			);

		this[isQuietSymbol] = quiet;
		this.#remoteAddressHeader = remoteAddressHeader;

		this.on("connection", this.#handleConnection);

		if (!this[isQuietSymbol]) {
			this.on("error", (error: Error) =>
				console.error(`${this.icon}❗️ WS Server:`, error),
			);

			this.on("close", () => console.error(`${this.icon}❗️ WS Server closed`));
		}
	}

	on(
		event: "connection",
		callback: (
			this: this,
			socket: Client,
			request: http.IncomingMessage,
		) => void,
	): this;
	on(event: "error", callback: (this: this, error: Error) => void): this;
	on(
		event: "headers",
		callback: (
			this: this,
			headers: string[],
			request: http.IncomingMessage,
		) => void,
	): this;
	on(event: "close" | "listening", callback: (this: this) => void): this;

	on(
		event: "client-connect",
		listener: (this: this, wscc: Client, request: http.IncomingMessage) => void,
	): this;
	on(
		event: "client-error",
		listener: (this: this, wscc: Client, error: Error | undefined) => void,
	): this;
	on(
		event: `client-${string}`,
		listener: (this: this, wscc: Client, ...args: any[]) => void,
	): this;
	on(event: "client-close", listener: (this: this, wscc: Client) => void): this;

	on(
		event: string | symbol,
		listener: (this: this, ...args: any[]) => void,
	): this;
	on(
		event: string | symbol,
		listener: (this: this, ...args: any[]) => void,
	): this {
		return super.on(
			event,
			listener as (this: WebSocketServer, ...args: unknown[]) => void,
		);
	}

	readonly isWebSocketServer = true;
	readonly isWebSocketServerClient = false;
	readonly isWebSocket = false;

	icon;
	name;
	get protocol() {
		return `ws${this.isS ? "s" : ""}`;
	}

	server;

	get isS() {
		return isSecureServer(this.server);
	}

	[isQuietSymbol]: boolean;

	#remoteAddressHeader;

	[requestListenersSymbol] = new Map<string, RequestListener<Client>>();

	addRequestListener(kind: string, listener: RequestListener<Client>) {
		this[requestListenersSymbol].set(kind, listener);

		return this;
	}

	/**
	 * Alias for `addRequestListener()`
	 */
	onRequest = this.addRequestListener;

	removeRequestListener(kind: string) {
		this[requestListenersSymbol].delete(kind);

		return this;
	}

	/**
	 * Alias for `removeRequestListener()`
	 */
	offRequest = this.removeRequestListener;

	#handleConnection(wssc: Client, request: http.IncomingMessage) {
		Object.assign(wssc, {
			wss: this,
			userAgent: request.headers["user-agent"] ?? "",
			remoteAddress: getRemoteAddress(request, this.#remoteAddressHeader),
		});

		WSServerClient.handleConnect.call(wssc);

		this.emit("client-connect", wssc, request);

		if (process.env.NODE_ENV === "development" && !this[isQuietSymbol])
			console.info(
				`${this.icon} WS Server:`,
				"user" in wssc
					? `\x1B[1m${(wssc.user as { email: string }).email}\x1B[0m`
					: "\x1B[3manonymous\x1B[0m",
				"connected",
			);
	}

	static makeProps<PropsClient extends WSServerClient>({
		ssl,
	}: Options<PropsClient>): http.ServerOptions | https.ServerOptions {
		return {
			...resolveSSL(ssl),
		};
	}

	static CLOSE_CODES = CODES;
}
