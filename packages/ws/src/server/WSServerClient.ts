// biome-ignore-all lint/suspicious/noExplicitAny: the arguments of a message are known to the app only

import type { ClientRequest, IncomingMessage } from "node:http";
import { handleMongoError } from "@nesvet/n";
import { type RawData, WebSocket } from "ws";
import {
	CODES,
	HEARTBEAT_GAP,
	HEARTBEAT_INTERVAL,
	REQUEST_HEADERS,
} from "../common";
import { handleRequest, makeClosedError, PendingRequests } from "../requests";
import {
	defibSymbol,
	heartbeatIntervalSymbol,
	heartbeatTimeoutSymbol,
	heartbeatTsSymbol,
	isQuietSymbol,
	requestListenersSymbol,
	requestsSymbol,
} from "./symbols";
import type { WSServer } from "./WSServer";

export class WSServerClient extends WebSocket {
	on(
		event: "close",
		listener: (this: this, code: number, reason: Buffer) => void,
	): this;
	on(event: "error", listener: (this: this, error: Error) => void): this;
	on(
		event: "upgrade",
		listener: (this: this, request: IncomingMessage) => void,
	): this;
	on(
		event: "message",
		listener: (this: this, data: RawData, isBinary: boolean) => void,
	): this;
	on(event: "open", listener: (this: this) => void): this;
	on(
		event: "unexpected-response",
		listener: (
			this: this,
			request: ClientRequest,
			response: IncomingMessage,
		) => void,
	): this;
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
			listener as (this: WebSocket, ...args: unknown[]) => void,
		);
	}

	get isConnecting() {
		return this.readyState === this.CONNECTING;
	}

	get isOpen() {
		return this.readyState === this.OPEN;
	}

	get isClosing() {
		return this.readyState === this.CLOSING;
	}

	get isClosed() {
		return this.readyState === this.CLOSED;
	}

	readonly isWebSocketServerClient = true;
	readonly isWebSocketServer = false;
	readonly isWebSocket = false;

	wss!: WSServer<this>;

	userAgent = "";

	remoteAddress = "";

	[heartbeatTimeoutSymbol]?: ReturnType<typeof setTimeout>;

	[defibSymbol]() {
		clearTimeout(this[heartbeatTimeoutSymbol]);

		this[heartbeatTimeoutSymbol] = setTimeout(
			() => this.terminate(),
			HEARTBEAT_INTERVAL + HEARTBEAT_GAP,
		);
	}

	latency = 0;

	[heartbeatTsSymbol]?: number;

	[heartbeatIntervalSymbol] = WSServerClient.makeHeartbeatInterval.call(this);

	sendMessage(...args: unknown[]) {
		return this.send(JSON.stringify(args));
	}

	[requestsSymbol] = new PendingRequests();

	/**
	 * Sends a request to the client and waits for the response. Fails with the error of the client,
	 * or with the tag `connectionclosed` when the connection closed before the response
	 */
	sendRequest(
		...args: [
			...unknown[],
			callback: (error: Error | null, result: any) => void,
		]
	): this;
	sendRequest<T = unknown>(...args: unknown[]): Promise<T>;
	sendRequest(...args: unknown[]) {
		const lastArg = args.at(-1);

		if (typeof lastArg === "function") {
			WSServerClient.sendRequest.call(
				this,
				args.slice(0, -1),
				lastArg as (error: Error | null, result?: any) => void,
			);

			return this;
		}

		return new Promise((resolve, reject) => {
			WSServerClient.sendRequest.call(this, args, (error, result) =>
				error ? reject(error) : resolve(result),
			);
		});
	}

	static sendRequest(
		this: WSServerClient,
		args: unknown[],
		callback: (error: Error | null, result?: any) => void,
	) {
		if (this.isOpen)
			this[requestsSymbol].add(args, callback, (message) => {
				this.send(message);

				return true;
			});
		else callback(makeClosedError());
	}

	static makeHeartbeatInterval(this: WSServerClient) {
		return setInterval(() => {
			this[heartbeatTsSymbol] = Date.now();

			this.send("");
		}, HEARTBEAT_INTERVAL);
	}

	static handleConnect(this: WSServerClient) {
		this.on("message", WSServerClient.handleMessage);
		this.on("error", WSServerClient.handleError);
		this.on("close", WSServerClient.handleClose);

		this[defibSymbol]();
	}

	static handleMessage(this: WSServerClient, data: RawData) {
		const message = data.toString();

		this[defibSymbol]();

		if (message)
			if (message === "?") this.send("!");
			else
				try {
					const [kind, ...rest] = JSON.parse(message);

					switch (kind) {
						case REQUEST_HEADERS.REQUEST:
							void WSServerClient.handleRequest.call(
								this,
								...(rest as [id: number, kind: string, ...rest: unknown[]]),
							);
							break;

						default:
							this[requestsSymbol].settle(
								kind,
								...(rest as [
									error: { message: string } | null,
									result: unknown,
								]),
							);
							this.emit(`message:${kind}`, ...rest);
							this.wss.emit("client-message", this, kind, ...rest);
							this.wss.emit(`client-message:${kind}`, this, ...rest);
					}
				} catch (error) {
					WSServerClient.handleError.call(this, error as Error);
				}
		else if (this[heartbeatTsSymbol]) {
			this.latency = Date.now() - this[heartbeatTsSymbol];
			this[heartbeatTsSymbol] = undefined;
		}
	}

	static async handleRequest(
		this: WSServerClient,
		id: number,
		kind: string,
		...rest: unknown[]
	) {
		const listener = this.wss[requestListenersSymbol].get(kind);

		const message = await handleRequest(
			id,
			kind,
			listener && (() => listener.call(this.wss, this, ...rest)),
			(error) => {
				if (process.env.NODE_ENV === "development") handleMongoError(error);

				if (!this.wss[isQuietSymbol])
					console.error(
						`${this.wss.icon}❗️ WS Server request "${kind}" (${id}):`,
						error,
					);
			},
		);

		if (this.isOpen) this.send(message);
	}

	static handleError(this: WSServerClient, error: Error | undefined) {
		if (!this.wss[isQuietSymbol])
			console.error(
				`${this.wss.icon}❗️ WS Server client`,
				"user" in this
					? `\x1B[1m${(this.user as { email: string }).email}\x1B[0m:`
					: "\x1B[3manonymous\x1B[0m:",
				error,
			);

		this.wss.emit("client-error", this, error);
	}

	static handleClose(this: WSServerClient, code: number, reason: Buffer) {
		if (process.env.NODE_ENV === "development") {
			const reasonString = reason.toString();

			if (!this.wss[isQuietSymbol])
				console.info(
					`${this.wss.icon} WS Server:`,
					"user" in this
						? `\x1B[1m${(this.user as { email: string }).email}\x1B[0m`
						: "\x1B[3manonymous\x1B[0m",
					`disconnected ${code ? `with code ${code}` : ""} ${code && reasonString ? "and " : ""}${reasonString ? `reason "${reasonString}"` : ""}`,
				);
		}

		clearTimeout(this[heartbeatTimeoutSymbol]);
		clearInterval(this[heartbeatIntervalSymbol]);

		this[requestsSymbol].fail(true, makeClosedError(), (error) =>
			WSServerClient.handleError.call(this, error),
		);

		this.wss.emit("client-close", this);
	}

	static CLOSE_CODES = CODES;
}
