// biome-ignore-all lint/style/noNonNullAssertion: the overload that takes a name requires a value

import { ServerResponse } from "node:http";
import { pipeline, Readable } from "node:stream";
import { cleanup } from "@nesvet/n";
import type { Request } from "./Request";
import type { HTTPServer } from "./Server";
import { requestSymbol, serverSymbol } from "./symbols";
import type {
	ErrorHandler,
	JSONResponseBody,
	ResponseBody,
	ResponseHeaders,
	UrlEncodedResponseBody,
} from "./types";

const stringify = (value: JSONResponseBody) => JSON.stringify(value) ?? "{}";

export class Response extends ServerResponse<Request> {
	[serverSymbol]!: HTTPServer;
	[requestSymbol]!: Request;

	/** Set status code. The methods that end the response use it unless they get their own */
	status(code: number) {
		this.statusCode = code;

		return this;
	}

	/** Set status code */
	set(headers: Record<string, string[] | string>): this;
	set(header: string, value: string[] | string): this;
	set(
		header: Record<string, string[] | string> | string,
		value?: string[] | string,
	) {
		if (typeof header === "string") return this.setHeader(header, value!);

		for (const key in header) this.setHeader(key, header[key]);

		return this;
	}

	header = this.set;

	/** `headers` win over those of the body, in any case of their names */
	#send(
		body: string,
		mimeType: string,
		statusCode: number,
		headers?: ResponseHeaders,
	) {
		return this.setHeader("Content-Type", `${mimeType}; charset=utf-8`)
			.setHeader("Content-Length", Buffer.byteLength(body))
			.writeHead(statusCode, headers)
			.end(body);
	}

	/** End response with a plain text */
	text(body: string, statusCode = this.statusCode) {
		return this.#send(body, "text/plain", statusCode);
	}

	/** End response with a JSON string */
	json(value: JSONResponseBody, statusCode = this.statusCode) {
		return this.#send(stringify(value), "application/json", statusCode);
	}

	/** End response with an URL-encoded string */
	urlEncoded(params: UrlEncodedResponseBody, statusCode = this.statusCode) {
		return this.#send(
			new URLSearchParams(params).toString(),
			"application/x-www-form-urlencoded",
			statusCode,
		);
	}

	/** End response with a stream. If the stream fails, the connection closes: the headers are already sent */
	stream(stream: Readable, statusCode?: number): this;
	stream(
		stream: Readable,
		headers?: ResponseHeaders,
		statusCode?: number,
	): this;
	stream(
		stream: Readable,
		headersOrStatusCode?: ResponseHeaders | number,
		statusCodeAfterHeaders?: number,
	) {
		const [headers, statusCode = this.statusCode] =
			typeof headersOrStatusCode === "number"
				? [undefined, headersOrStatusCode]
				: [headersOrStatusCode, statusCodeAfterHeaders];

		this.writeHead(statusCode, headers);

		const logFailure = (error: Error) =>
			this[serverSymbol]._logFailure(this[requestSymbol], error);

		/* Nobody gets the body, so nobody waits for it */
		if (this[requestSymbol].method === "HEAD") {
			stream.on("error", logFailure).destroy();

			return this.end();
		}

		return pipeline(stream, this, (error) => {
			if (error && error.code !== "ERR_STREAM_PREMATURE_CLOSE")
				logFailure(error);
		});
	}

	/** End response depend on the type of the passed body */
	give(body: ResponseBody, statusCode?: number): this;
	give(
		body: ResponseBody,
		headers?: ResponseHeaders,
		statusCode?: number,
	): this;
	give(
		body: ResponseBody,
		headersOrStatusCode?: ResponseHeaders | number,
		statusCodeAfterHeaders?: number,
	) {
		const [headers, statusCode = this.statusCode] =
			typeof headersOrStatusCode === "number"
				? [undefined, headersOrStatusCode]
				: [headersOrStatusCode, statusCodeAfterHeaders];

		if (body instanceof Readable) return this.stream(body, headers, statusCode);

		return typeof body === "string"
			? this.#send(body, "text/plain", statusCode, headers)
			: this.#send(stringify(body), "application/json", statusCode, headers);
	}

	// TODO:
	// messagePack() {
	// }

	/** End response with an error */
	error(
		statusCode: number,
		body?: ResponseBody,
		{
			headers,
			handler,
		}: { headers?: ResponseHeaders; handler?: ErrorHandler } = {},
	) {
		return this[serverSymbol]._throw(
			this,
			cleanup({ statusCode, headers, body, handler }),
		);
	}

	/** End response with the 400 Bad Request */
	badRequest(body?: ResponseBody) {
		return this.error(400, body);
	}

	/** End response with the 401 Unauthorized */
	unauthorized(body?: ResponseBody) {
		return this.error(401, body);
	}

	/** End response with the 403 Forbidden */
	forbidden(body?: ResponseBody) {
		return this.error(403, body);
	}

	/** End response with the 404 Not Found */
	notFound(body?: ResponseBody) {
		return this.error(404, body);
	}

	/** End response with the 408 Request Timeout */
	requestTimeout(body?: ResponseBody) {
		return this.error(408, body);
	}

	/** End response with the 410 Gone */
	gone(body?: ResponseBody) {
		return this.error(410, body);
	}

	/** End response with the 500 Internal Server Error */
	internalServerError(body?: ResponseBody) {
		return this.error(500, body);
	}

	/** End response with the 503 Service Unavailable */
	serviceUnavailable(body?: ResponseBody) {
		return this.error(503, body);
	}
}
