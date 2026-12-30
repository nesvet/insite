// biome-ignore-all lint/suspicious/noExplicitAny: the shape of the body and of the params is known to the app only

import { IncomingMessage } from "node:http";
import querystring from "node:querystring";
import { getRemoteAddress } from "insite-common/backend";
import { matchSymbol } from "./symbols";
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

	/** Request body as a ReadableStream */
	stream() {
		return this.#request;
	}

	#text?: string;

	/** Request body as a string */
	text() {
		return new Promise<string>((resolve, reject) => {
			if (this.#text) resolve(this.#text);
			else {
				let text = "";

				this.#request.on("data", (chunk) => {
					text += chunk;
				});
				this.#request.on("end", () => {
					this.#text = text;
					resolve(text);
				});

				this.#request.on("error", reject);
			}
		});
	}

	#bytes?: Uint8Array<ArrayBufferLike>;

	/** Request body as an Uint8Array */
	async bytes() {
		this.#bytes ??= new TextEncoder().encode(await this.text());

		return this.#bytes;
	}

	/** Request body as an ArrayBuffer */
	async arrayBuffer() {
		return (await this.bytes()).buffer;
	}

	#json?: any;

	/** Request body as a parsed JSON object */
	async json() {
		this.#json ??= JSON.parse((await this.text()) || "null");

		return this.#json;
	}

	#urlEncoded?: querystring.ParsedUrlQuery;

	/** Request body as a parsed URL-encoded object */
	async urlEncoded() {
		this.#urlEncoded = querystring.parse(await this.text());

		return this.#urlEncoded;
	}

	// TODO:
	/** Request body as a parsed MessagePack object */
	// messagePack() {
	// }
}

export class Request<P = RequestParams> extends IncomingMessage {
	declare url: string;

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
