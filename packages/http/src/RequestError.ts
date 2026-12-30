/**
 * What the client sent cannot be used, and `statusCode` is the answer for it.
 * A handler that lets it through answers with this status, and nothing goes to the log.
 */
export class RequestError extends Error {
	constructor(statusCode: number, message: string, options?: ErrorOptions) {
		super(message, options);

		this.statusCode = statusCode;
	}

	name = "RequestError";

	readonly statusCode;
}
