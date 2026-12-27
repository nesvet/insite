// biome-ignore-all lint/suspicious/noExplicitAny: the listeners of a client and of a server differ in arguments, and one code calls both

import type { Readable } from "node:stream";
import type { WS } from "insite-ws/client";
import type { WSServer, WSServerClient } from "insite-ws/server";
import type { IncomingTransfer } from "./IncomingTransfer";
import type { OutgoingTransfer } from "./OutgoingTransfer";

export type ArrayBufferWithLength = ArrayBuffer & {
	length?: number;
};

export type StreamerOptions = {
	chunkSize?: number;
};

export type TransferTypes = "datauri" | "file" | "object" | "stream" | "string";

export type OutgoingData =
	Buffer | File | Readable | Record<string, any> | string;

export type OutgoingChunk = ArrayBufferWithLength | Buffer | string;

export type OutgoingTransferProps<
	Socket extends WS | WSServerClient,
	T extends OutgoingTransfer<Socket>,
	Types extends TransferTypes,
> = {
	data: OutgoingData;
	type?: Types;
	incomingType?: Types;
	collect?: boolean;
	metadata?: Record<string, unknown>;
	size?: number;
	chunkSize?: number;
	encoding?: "base64" | "buffer" | "utf8";
	incomingEncoding?: "base64" | "buffer" | "utf8";

	onBegin?: Socket extends WS
		? (this: WS, transfer: T) => unknown
		: (
				this: WSServer<Exclude<Socket, WS>>,
				wssc: Exclude<Socket, WS>,
				transfer: T,
			) => unknown;

	onSenderProgress?: Socket extends WS
		? (this: WS, transfer: T) => unknown
		: (
				this: WSServer<Exclude<Socket, WS>>,
				wssc: Exclude<Socket, WS>,
				transfer: T,
			) => unknown;

	onProgress?: Socket extends WS
		? (this: WS, transfer: T) => unknown
		: (
				this: WSServer<Exclude<Socket, WS>>,
				wssc: Exclude<Socket, WS>,
				transfer: T,
			) => unknown;

	onEnd?: Socket extends WS
		? (this: WS, transfer: T) => unknown
		: (
				this: WSServer<Exclude<Socket, WS>>,
				wssc: Exclude<Socket, WS>,
				transfer: T,
			) => unknown;

	onError?: Socket extends WS
		? (this: WS, transfer: T, error: Error) => unknown
		: (
				this: WSServer<Exclude<Socket, WS>>,
				wssc: Exclude<Socket, WS>,
				transfer: T,
				error: Error,
			) => unknown;
};

export type OutgoingTransferHandles = {
	delete(id: string): void;
};

export type OutgoingTransferMethods<
	T extends OutgoingTransfer<WS | WSServerClient>,
> = {
	setup(this: T): Promise<void> | void;
	confirm(this: T): Promise<void> | void;
	transformChunk?(
		this: T,
		chunk: OutgoingChunk,
	): OutgoingChunk | Promise<OutgoingChunk>;
};

export type OutgoingTransferTypes<
	T extends OutgoingTransfer<WS | WSServerClient>,
	Types extends TransferTypes,
> = [
	type: Types,
	test: (data: OutgoingData) => boolean,
	OutgoingTransferMethods<T>,
][];

export type WSWithTransfer<W extends WS> = W & {
	transfer: <T extends OutgoingTransfer<W>, Types extends TransferTypes>(
		kind: string,
		props: OutgoingTransferProps<W, T, Types>,
	) => T;
};

export type IncomingTransportOptions = {
	sizeLimit?: number;
};

export type IncomingData = Buffer | string;

export type IncomingChunk = Buffer | string;

export type IncomingTransferProps<Types extends TransferTypes> = {
	type: Types;
	collect: boolean;
	encoding: "base64" | "buffer" | "utf8";
	size: number;
	metadata: Record<string, unknown>;
};

export type IncomingTransferMethods<
	T extends IncomingTransfer<WS | WSServerClient>,
> = {
	setup(this: T): Promise<void> | void;
	collect(this: T, chunk: IncomingChunk): Promise<void> | void;
	transformChunk?(
		this: T,
		chunk: IncomingChunk,
	): IncomingChunk | Promise<IncomingChunk>;
	done?(this: T): Promise<void> | void;
};

export type IncomingTransferTypes<
	T extends IncomingTransfer<WS | WSServerClient>,
	Types extends TransferTypes,
> = Partial<Record<Types, IncomingTransferMethods<T>>>;

export type IncomingTransferListener<
	Socket extends WS | WSServerClient,
	T extends IncomingTransfer<Socket>,
> = {
	begin?: Socket extends WS
		? (this: WS, transfer: T) => unknown
		: (
				this: WSServer<Exclude<Socket, WS>>,
				wssc: Exclude<Socket, WS>,
				transfer: T,
			) => unknown;

	chunk?: Socket extends WS
		? (this: WS, transfer: T, chunk: IncomingChunk) => unknown
		: (
				this: WSServer<Exclude<Socket, WS>>,
				wssc: Exclude<Socket, WS>,
				transfer: T,
				chunk: IncomingChunk,
			) => unknown;

	progress?: Socket extends WS
		? (this: WS, transfer: T, chunk: IncomingChunk) => unknown
		: (
				this: WSServer<Exclude<Socket, WS>>,
				wssc: Exclude<Socket, WS>,
				transfer: T,
				chunk: IncomingChunk,
			) => unknown;

	end?: Socket extends WS
		? (this: WS, transfer: T) => unknown
		: (
				this: WSServer<Exclude<Socket, WS>>,
				wssc: Exclude<Socket, WS>,
				transfer: T,
			) => unknown;

	error?: Socket extends WS
		? (this: WS, transfer: T, error: Error) => unknown
		: (
				this: WSServer<Exclude<Socket, WS>>,
				wssc: Exclude<Socket, WS>,
				transfer: T,
				error: Error,
			) => unknown;

	once?: boolean;
};

export type IncomingTransferListenerOptions = {
	once?: boolean;
};

export type IncomingTransferHandles = {
	delete(id: string): void;

	removeListener(
		kind: string,
		listener: IncomingTransferListener<any, any>,
	): unknown;
};
