// biome-ignore-all lint/suspicious/noExplicitAny: the shape of the body and of the params is known to the app only

import { IncomingMessage } from "node:http";
import querystring from "node:querystring";
import { finished } from "node:stream";
import { getRemoteAddress } from "insite-common/backend";
import { RequestError } from "./RequestError";
import type { HTTPServer } from "./Server";
import { matchSymbol, serverSymbol } from "./symbols";
import type { RequestParams, RequestQueryParams } from "./types";
import {
	extractBearerToken,
	extractQueryParams,
	extractUrlParams,
} from "./utils";

export function matches(request: Request, regExp: RegExp) {
	const match = regExp.exec(request.path);

	if (match) {
		request[matchSymbol] = match;

		return true;
	}

	return false;
}

export class RequestBody {
	constructor(request: Request<any>) {
		this.#request = request;
	}

	#request;

	/** Request body as a ReadableStream. `bodyLimit` of the server is not for it */
	stream() {
		return this.#request;
	}

	#bytes?: Promise<Uint8Array<ArrayBuffer>>;

	/** Request body as an Uint8Array */
	bytes() {
		this.#bytes ??= this.#read();

		return this.#bytes;
	}

	#read() {
		const request = this.#request;
		const { bodyLimit } = request[serverSymbol];

		return new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
			if (request.readableDidRead)
				throw new TypeError("The body has already been read as a stream");

			const chunks: Uint8Array[] = [];
			let size = 0;

			request.on("data", (chunk: Uint8Array) => {
				size += chunk.length;

				if (size <= bodyLimit) chunks.push(chunk);
				else chunks.length = 0;
			});

			/* A body that is too large comes to its end too, and is dropped. After an earlier answer the server may close the connection, and a client that still sends gets an error of the connection instead of the answer */
			finished(request, (error) => {
				if (error) reject(error);
				else if (size > bodyLimit)
					reject(
						new RequestError(413, `The body is larger than ${bodyLimit} bytes`),
					);
				else {
					/* A copy: a small Buffer lies in memory it shares with others, and `arrayBuffer()` would give it all */
					resolve(new Uint8Array(Buffer.concat(chunks)));
				}
			});
		});
	}

	/** Request body as an ArrayBuffer */
	async arrayBuffer() {
		return (await this.bytes()).buffer;
	}

	#text?: string;

	/** Request body as a string */
	async text() {
		this.#text ??= new TextDecoder().decode(await this.bytes());

		return this.#text;
	}

	#json?: any;

	/** Request body as a parsed JSON object */
	async json() {
		const text = await this.text();

		try {
			this.#json ??= JSON.parse(text || "null");
		} catch (error) {
			throw new RequestError(400, "The body is not JSON", { cause: error });
		}

		return this.#json;
	}

	#urlEncoded?: querystring.ParsedUrlQuery;

	/** Request body as a parsed URL-encoded object */
	async urlEncoded() {
		this.#urlEncoded ??= querystring.parse(await this.text());

		return this.#urlEncoded;
	}

	// TODO:
	/** Request body as a parsed MessagePack object */
	// messagePack() {
	// }
}

export class Request<P = RequestParams> extends IncomingMessage {
	declare url: string;

	[serverSymbol]!: HTTPServer;

	/** Pathname part of the URL string */
	path!: string;

	/** Query string part of the URL string. Empty when there is none */
	querystring!: string;

	#ip?: string;

	/** Client address */
	get ip() {
		this.#ip ??= getRemoteAddress(this);

		return this.#ip;
	}

	#match?: RegExpExecArray;

	/** How the path matched the handler that has the request now */
	set [matchSymbol](match: RegExpExecArray) {
		this.#match = match;
		this.#params = undefined;
	}

	#params?: P;

	/** Params parsed from the URL string. After `next()` they are those of the next handler */
	get params() {
		this.#params ??= extractUrlParams(this.#match) as P;

		return this.#params;
	}

	#query?: RequestQueryParams;

	/** Params parsed from the query string part of the URL string */
	get query() {
		this.#query ??= extractQueryParams(this.querystring);

		return this.#query;
	}

	#bearer?: string | null;

	/** Authorization: Bearer token */
	get bearer() {
		this.#bearer ??= extractBearerToken(this.headers.authorization);

		return this.#bearer;
	}

	#body?: RequestBody;

	/** Object with async methods to get the request body */
	get body() {
		this.#body ??= new RequestBody(this);

		return this.#body;
	}
}
