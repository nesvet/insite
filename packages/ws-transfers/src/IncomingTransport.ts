// biome-ignore-all lint/style/noNonNullAssertion: the value is there by the state of the connection or of the transfer, which the types do not show

import type { WS } from "insite-ws/client";
import type { WSServer, WSServerClient } from "insite-ws/server";
import { sizeLimit as defaultSizeLimit, headers } from "./common";
import { IncomingTransfer } from "./IncomingTransfer";
import type {
	IncomingChunk,
	IncomingTransferHandles,
	IncomingTransferListener,
	IncomingTransferListenerOptions,
	IncomingTransferProps,
	IncomingTransportOptions,
	TransferTypes,
} from "./types";

type RequestArgs<Types extends TransferTypes> = [
	kind: string,
	id: string,
	props: IncomingTransferProps<Types>,
];
type ChunkArgs = [id: string, chunk: IncomingChunk, length?: number];
type TransferArgs = [id: string];

export class IncomingTransport<
	Socket extends WS | WSServerClient,
	T extends IncomingTransfer<Socket>,
	Types extends TransferTypes = TransferTypes,
> {
	constructor(
		ws: WS | WSServer<Exclude<Socket, WS>>,
		options: IncomingTransportOptions = {},
	) {
		const { sizeLimit = defaultSizeLimit } = options;

		this.sizeLimit = sizeLimit;

		if (ws.isWebSocketServer) {
			ws.on(
				`client-message:${headers.request}`,
				(wssc: Exclude<Socket, WS>, ...args: RequestArgs<Types>) =>
					this.#handleRequest(wssc, ...args),
			);
			ws.on(
				`client-message:${headers.chunk}`,
				(wssc: Exclude<Socket, WS>, ...args: ChunkArgs) =>
					this.#handleChunk(wssc, ...args),
			);
			ws.on(
				`client-message:${headers.sent}`,
				(wssc: Exclude<Socket, WS>, ...args: TransferArgs) =>
					this.#handleSent(wssc, ...args),
			);
			ws.on(
				`client-message:${headers.abort}`,
				(wssc: Exclude<Socket, WS>, ...args: TransferArgs) =>
					this.#handleAbort(wssc, ...args),
			);
		} else {
			ws.on(`message:${headers.request}`, (...args: RequestArgs<Types>) =>
				this.#handleRequest(ws as Socket, ...args),
			);
			ws.on(`message:${headers.chunk}`, (...args: ChunkArgs) =>
				this.#handleChunk(ws as Socket, ...args),
			);
			ws.on(`message:${headers.sent}`, (...args: TransferArgs) =>
				this.#handleSent(ws as Socket, ...args),
			);
			ws.on(`message:${headers.abort}`, (...args: TransferArgs) =>
				this.#handleAbort(ws as Socket, ...args),
			);
		}

		Object.assign(ws, {
			onTransfer: (
				kind: string,
				listener: IncomingTransferListener<Socket, T>,
				listenerOptions?: IncomingTransferListenerOptions,
			) => this.on(kind, listener, listenerOptions),
			onceTransfer: (
				kind: string,
				listener: IncomingTransferListener<Socket, T>,
				listenerOptions?: Omit<IncomingTransferListenerOptions, "once">,
			) => this.once(kind, listener, listenerOptions),
		});
	}

	sizeLimit;

	#listeners = new Map<string, Set<IncomingTransferListener<Socket, T>>>();

	addTransferListener(
		kind: string,
		listener: IncomingTransferListener<Socket, T>,
		options?: IncomingTransferListenerOptions,
	) {
		if (options?.once) listener.once = true;

		const listeners = this.#listeners.get(kind);

		if (listeners) listeners.add(listener);
		else this.#listeners.set(kind, new Set([listener]));

		return this;
	}

	on = this.addTransferListener;

	once(
		kind: string,
		listener: IncomingTransferListener<Socket, T>,
		options?: Omit<IncomingTransferListenerOptions, "once">,
	) {
		return this.addTransferListener(kind, listener, { ...options, once: true });
	}

	removeTransferListener(
		kind: string,
		listener?: IncomingTransferListener<Socket, T>,
	) {
		if (listener) {
			const listeners = this.#listeners.get(kind);

			if (listeners) {
				listeners.delete(listener);

				if (!listeners.size) this.#listeners.delete(kind);
			}
		} else this.#listeners.delete(kind);

		return this;
	}

	off = this.removeTransferListener;

	#transfers = new Map<string, T>();

	#transferHandles: IncomingTransferHandles = {
		delete: (id: string) => this.#transfers.delete(id),

		removeListener: (
			kind: string,
			listener: IncomingTransferListener<Socket, T>,
		) => this.removeTransferListener(kind, listener),
	};

	#handleRequest(
		ws: Socket,
		kind: string,
		id: string,
		props: IncomingTransferProps<Types>,
	) {
		const { type, size, metadata, ...restProps } = props ?? {};
		const { Transfer } = this.constructor as typeof IncomingTransport;

		if (!this.#listeners.has(kind))
			ws.sendMessage(headers.error, id, `Unknown kind of file "${kind}"`);
		else if (this.#transfers.has(id)) {
			if (this.#transfers.get(id)?.ws === ws)
				ws.sendMessage(headers.error, id, "Transfer already exists");
		} else if (typeof type !== "string" || !Object.hasOwn(Transfer.types, type))
			ws.sendMessage(headers.error, id, "Unknown type of transfer");
		else if (
			typeof size === "number" &&
			Number.isFinite(size) &&
			size > this.sizeLimit
		)
			ws.sendMessage(
				headers.error,
				id,
				`Transfer size (${size} bytes) exeeds limit of ${this.sizeLimit} bytes`,
			);
		else {
			const transfer = new Transfer(
				ws,
				kind,
				id,
				{
					type: type as Exclude<TransferTypes, string>,
					size,
					metadata,
					...restProps,
				},
				this.#transferHandles,
				this.#listeners.get(kind)!,
			) as T;

			transfer.sizeLimit = this.sizeLimit;
			this.#transfers.set(id, transfer);
		}
	}

	async #handleChunk(
		ws: Socket,
		id: string,
		chunk: IncomingChunk,
		length?: number,
	) {
		const transfer = this.#transfers.get(id);

		if (!transfer || transfer.ws !== ws) return;

		if (typeof chunk === "string") await transfer.handleChunk(chunk, length);
		else transfer.throw("Chunk is not a string");
	}

	async #handleSent(ws: Socket, id: string) {
		const transfer = this.#transfers.get(id);

		if (!transfer || transfer.ws !== ws) return;

		await transfer.handleSent();
	}

	#handleAbort(ws: Socket, id: string) {
		const transfer = this.#transfers.get(id);

		if (!transfer || transfer.ws !== ws) return;

		transfer.abort(true);
	}

	// biome-ignore lint/style/useNamingConvention: it holds a class
	static Transfer = IncomingTransfer;
}
