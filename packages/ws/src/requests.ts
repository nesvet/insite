// biome-ignore-all lint/suspicious/noExplicitAny: the arguments of a message are known to the app only

import { Err } from "@nesvet/n";
import { REQUEST_COUNTER_LIMIT, REQUEST_HEADERS } from "./common";

type Callback = (error: Error | null, result?: any) => void;

type PendingRequest = {
	callback: Callback;
	isSent: boolean;
};

/** The request went out, and the connection closed before the response: the other side may have handled it or not */
export const makeClosedError = () =>
	new Err("Connection closed before the response", "connectionclosed");

/** The request did not go out and never will */
export const makeDestroyedError = () =>
	new Err("WS has been destroyed", "destroyed");

/** Requests that wait for a response of the other side */
export class PendingRequests {
	#counter = 0;

	#requests = new Map<string, PendingRequest>();

	/**
	 * Sends a request and passes its outcome to the callback, once.
	 * `send` returns whether the message went out: a queued one is not lost with the connection
	 */
	add(args: unknown[], callback: Callback, send: (message: string) => boolean) {
		const id = this.#counter++;

		if (this.#counter >= REQUEST_COUNTER_LIMIT) this.#counter = 0;

		const message = JSON.stringify([REQUEST_HEADERS.REQUEST, id, ...args]);
		const request = { callback, isSent: true };

		this.#requests.set(`${REQUEST_HEADERS.RESPONSE}-${id}`, request);

		request.isSent = send(message);
	}

	/** Takes a message of the kind `~r-s-<id>`; any other is not a response and does nothing */
	settle(kind: string, error: { message: string } | null, result: unknown) {
		const request = this.#requests.get(kind);

		if (request) {
			this.#requests.delete(kind);

			if (error) {
				const { message, ...restProps } = error;
				request.callback(Object.assign(new Error(message), restProps));
			} else request.callback(null, result);
		}
	}

	/** The queue went out */
	markSent() {
		for (const request of this.#requests.values()) request.isSent = true;
	}

	/** Fails the requests that went out, or with `isSent` of `false`, those that did not. Errors of the callbacks go to `onError` */
	fail(isSent: boolean, error: Error, onError: (error: Error) => void) {
		// A callback may send a new request: it is not one of these
		const requests = [...this.#requests].filter(
			([, request]) => request.isSent === isSent,
		);

		for (const [kind] of requests) this.#requests.delete(kind);

		for (const [, { callback }] of requests)
			try {
				callback(error);
			} catch (callbackError) {
				onError(callbackError as Error);
			}
	}
}

/**
 * What the other side learns about a failure. An error with an own `tag`, as every `Err` has, was thrown for it: the message and the own fields go,
 * and `cause` stays here, it is for the log. Any other failure, such as one of a database, may tell what the other side must not know
 */
function serializeError(error: unknown): {
	message: string;
	tag: string | null;
} {
	if (typeof error !== "object" || !error || !Object.hasOwn(error, "tag"))
		return { message: "Internal error", tag: "internal" };

	const {
		message,
		tag,
		cause: _,
		...restProps
	} = error as { message?: unknown; tag?: unknown; cause?: unknown };

	return {
		...restProps,
		message: typeof message === "string" ? message : "Unknown error",
		tag: typeof tag === "string" ? tag : null,
	};
}

/** Runs the listener of a request and returns the response message. Never rejects: any failure becomes an error in the response and goes to `onError` */
export async function handleRequest(
	id: number,
	kind: string,
	listener: (() => unknown) | undefined,
	onError: (error: unknown) => void,
) {
	const responseKind = `${REQUEST_HEADERS.RESPONSE}-${id}`;

	if (!listener)
		return JSON.stringify([
			responseKind,
			{ message: `Unknown request kind "${kind}"` },
		]);

	try {
		const result = await listener();

		try {
			return JSON.stringify([responseKind, null, result]);
		} catch (error) {
			throw new Err(
				`Result of the request "${kind}" is not serializable`,
				"notserializable",
				{ cause: error },
			);
		}
	} catch (error) {
		onError(error);

		const requestError = serializeError(error);

		try {
			return JSON.stringify([responseKind, requestError]);
		} catch {
			// The fields of the error are not serializable, and the message is a string
			return JSON.stringify([
				responseKind,
				{ message: requestError.message, tag: requestError.tag },
			]);
		}
	}
}
