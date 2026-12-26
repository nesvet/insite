import type { WS } from "insite-ws/client";
import type { WSServerClient } from "insite-ws/server";
import { headers, progressInterval, sizeLimit as defaultSizeLimit } from "./common";
import type {
	IncomingChunk,
	IncomingData,
	IncomingTransferHandles,
	IncomingTransferListener,
	IncomingTransferMethods,
	IncomingTransferProps,
	IncomingTransferTypes,
	TransferTypes
} from "./types";


/* eslint-disable @typescript-eslint/no-explicit-any */


export class IncomingTransfer<WSORWSSC extends WS | WSServerClient> {
	constructor(
		ws: WSORWSSC,
		kind: string,
		id: string,
		{
			type,
			collect,
			encoding,
			size,
			metadata
		}: IncomingTransferProps<TransferTypes>,
		handles: IncomingTransferHandles,
		listeners: Set<IncomingTransferListener<WSORWSSC, any>>
	) {
		
		this.ws = ws;
		this.#callArgs = ws.isWebSocket ? [ ws ] as const : [ ws.wss, ws ] as const;
		this.kind = kind;
		this.id = id;
		this.type = type;
		this.collect = !!collect;
		this.encoding = encoding;
		this.size = size;
		this.metadata = metadata;
		
		this.#handles = handles;
		this.#listeners = listeners;
		
		this.#setupPromise = this.#setup();
		this.#setupPromise.catch(this.#fail);
		
	}
	
	ws;
	#callArgs;
	kind;
	id;
	type;
	collect;
	encoding;
	size;
	sizeLimit = defaultSizeLimit;
	metadata;
	
	#handles;
	#listeners;
	
	#setupPromise;
	
	data?: IncomingData;
	#methods?: IncomingTransferMethods<IncomingTransfer<WSORWSSC>>;
	isAborted = false;
	isAbortedBySender = false;
	isAbortedByReceiver = false;
	isTransfered = false;
	confirmResponse?: string;
	beginAt: number | null = null;
	#prevChunkAt: number | null = null;
	#chunksQueue: [ chunk: IncomingChunk, length: number ][] = [];
	#isProcessing = false;
	duration: number | null = null;
	transferedSize = 0;
	processedSize = 0;
	bytesPerMs: number | null = null;
	progress = 0;
	endAt: number | null = null;
	error: Error | null = null;
	
	[key: number | string | symbol]: unknown;
	
	#progressInterval?: ReturnType<typeof setTimeout>;
	#lastProgress = 0;
	
	async #setup() {
		
		this.#methods = (this.constructor as typeof IncomingTransfer<WSORWSSC>).types[this.type];
		
		if (this.#methods)
			await this.#methods.setup.call(this);
		else
			throw new Error(`Unknown type of transfer "${String(this.type)}"`);
		
		await this.confirm();
		
	}
	
	/** The receiver has agreed to the transfer, and it goes on. What comes at any other time is not of this protocol */
	get #isReceiving() {
		return this.beginAt !== null && !this.isTransfered && !this.error;
	}
	
	whenSetUp() {
		return this.#setupPromise;
	}
	
	async confirm() {
		
		for (const { begin } of this.#listeners)
			if (await (begin as any)?.call(...this.#callArgs, this) === false)
				return this.throw("Transfer was rejected by receiver");
		
		// The sender may have aborted it while the listeners were deciding
		if (this.error)
			return;
		
		this.beginAt =
			this.#prevChunkAt =
				Date.now();
		
		this.ws.sendMessage(headers.confirm, this.id, this.confirmResponse);
		
		this.#progressInterval = setInterval(() => {
			
			if (this.#lastProgress !== this.progress) {
				this.#lastProgress = this.progress;
				this.ws.sendMessage(headers.progress, this.id, this.progress);
			}
			
		}, progressInterval);
		
	}
	
	async handleChunk(chunk: IncomingChunk, length = chunk.length) {
		if (!this.#isReceiving)
			return;
		
		const chunkLength = chunk.length;
		const counted = typeof length == "number" && Number.isFinite(length) && length >= 0 && length <= chunkLength ? length : chunkLength;
		const nextSize = this.transferedSize + counted;
		
		if (
			nextSize > this.sizeLimit ||
			(typeof this.size == "number" && Number.isFinite(this.size) && nextSize > this.size)
		) {
			this.abort(false);
			
			return;
		}
		
		const ts = Date.now();
		this.bytesPerMs = counted / (ts - this.#prevChunkAt!);
		this.#prevChunkAt = ts;
		this.transferedSize += counted;
		
		this.#chunksQueue.push([ chunk, counted ]);
		
		if (!this.#isProcessing) {
			this.#isProcessing = true;
			
			try {
				await this.#process();
			} catch (error) {
				this.#fail(error);
			}
		}
		
	}
	
	async #process() {
		
		while (this.#chunksQueue.length) {
			let [ chunk, length ] = this.#chunksQueue.shift()!;
			
			if (this.#methods!.transformChunk)
				chunk = await this.#methods!.transformChunk.call(this, chunk);
			
			if (this.collect)
				await this.#methods!.collect.call(this, chunk);
			
			for (const { chunk: chunkListener, progress: progressListener } of this.#listeners)
				await ((chunkListener ?? progressListener) as any)?.call(...this.#callArgs, this, chunk);
			
			if (this.error)
				return;
			
			this.processedSize += length;
			if (this.size)
				this.progress = this.processedSize / this.size;
		}
		
		this.#isProcessing = false;
		
		if (this.isTransfered)
			await this.#complete();
		
	}
	
	async handleSent() {
		if (!this.#isReceiving)
			return;
		
		this.isTransfered = true;
		
		if (!this.size)
			this.size = this.transferedSize;
		
		this.endAt = Date.now();
		this.duration = this.endAt - this.beginAt!;
		this.bytesPerMs = this.size / this.duration;
		
		if (!this.#isProcessing)
			try {
				await this.#complete();
			} catch (error) {
				this.#fail(error);
			}
		
	}
	
	async #complete() {
		
		this.progress = 1;
		
		await this.#methods!.done?.call(this);
		
		if (this.error)
			return;
		
		for (const listener of this.#listeners) {
			if (listener.once)
				this.#handles.removeListener(this.kind, listener);
			
			await (listener.end as any)?.call(...this.#callArgs, this);
		}
		
		clearInterval(this.#progressInterval);
		
		this.#handles.delete(this.id);
		
		this.ws.sendMessage(headers.completed, this.id);
		
	}
	
	abort(bySender = false) {
		
		this.isAborted = true;
		this.isAbortedBySender = bySender;
		this.isAbortedByReceiver = !bySender;
		
		return this.throw(`Transfer is aborted by ${bySender ? "sender" : "receiver"}`, !bySender);
	}
	
	throw(errorMessage: string, sendToSender = true) {
		
		this.#end(new Error(errorMessage), sendToSender ? errorMessage : undefined);
		
	}
	
	/** A listener or the type of the transfer has thrown. The sender gets the message of an error with an own `tag`, as every `Err` has: any other may tell what it must not know */
	#fail = (error: unknown) => {
		console.error(`Transfer "${this.kind}" (${this.id}):`, error);
		
		if (!this.error) {
			const isForSender = error instanceof Error && Object.hasOwn(error, "tag");
			
			this.#end(error instanceof Error ? error : new Error(String(error)), isForSender ? error.message : "Internal error");
		}
		
	};
	
	#end(error: Error, messageForSender?: string) {
		
		this.#handles.delete(this.id);
		
		clearInterval(this.#progressInterval);
		
		this.error = error;
		
		if (messageForSender !== undefined)
			this.ws.sendMessage(headers.error, this.id, messageForSender);
		
		for (const listener of this.#listeners) {
			if (listener.once)
				this.#handles.removeListener(this.kind, listener);
			
			this.#callErrorListener(listener, error).catch(this.#fail);
		}
		
	}
	
	async #callErrorListener(listener: IncomingTransferListener<WSORWSSC, any>, error: Error) {
		await (listener.error as any)?.call(...this.#callArgs, this, error);
		
	}
	
	serialize() {
		return {
			id: this.id,
			kind: this.kind,
			type: this.type,
			collect: this.collect,
			encoding: this.encoding,
			size: this.size,
			metadata: this.metadata,
			isAborted: this.isAborted,
			isAbortedBySender: this.isAbortedBySender,
			isAbortedByReceiver: this.isAbortedByReceiver,
			isTransfered: this.isTransfered,
			confirmResponse: this.confirmResponse,
			beginAt: this.beginAt,
			duration: this.duration,
			transferedSize: this.transferedSize,
			processedSize: this.processedSize,
			bytesPerMs: this.bytesPerMs,
			progress: this.progress,
			endAt: this.endAt,
			error: this.error
		};
	}
	
	
	static types: IncomingTransferTypes<IncomingTransfer<WS | WSServerClient>, TransferTypes> = {
		
		object: {
			setup() {
				
				this.data = "";
				
			},
			
			collect(chunk) {
				this.data += chunk as string;// eslint-disable-line @typescript-eslint/restrict-plus-operands
				
			},
			
			done() {
				try {
					this.data = JSON.parse(this.data as string);
				} catch (error) {
					this.throw(error instanceof Error ? error.message : "Invalid JSON");
				}
				
			}
		},
		
		datauri: {
			setup() {
				
				if (this.collect)
					this.data = "";
				
			},
			
			collect(chunk) {
				this.data += chunk as string;// eslint-disable-line @typescript-eslint/restrict-plus-operands
				
			},
			
			done() {
				
				if (this.collect)
					this.data = `data:${this.metadata.type as string};base64,${this.data as string}`;
				
			}
		},
		
		string: {
			setup() {
				
				if (this.collect)
					this.data = "";
				
			},
			
			collect(chunk) {
				this.data += chunk as string;// eslint-disable-line @typescript-eslint/restrict-plus-operands
				
			}
		}
		
	};
	
}
