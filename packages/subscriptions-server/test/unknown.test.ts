import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { EventEmitter } from "node:events";
import type { WSServer } from "insite-ws/server";
import { Publication } from "../src";
import { SubscriptionHandler } from "../src/ws";

/* A page subscribed to a name that nobody publishes waits forever, and only the server knows why */

const { NODE_ENV } = process.env;

beforeEach(() => {
	process.env.NODE_ENV = "development";
});

afterEach(() => {
	process.env.NODE_ENV = NODE_ENV;
});

function subscribe(type: string, name: string) {
	const consoleError = spyOn(console, "error").mockImplementation(
		() => undefined,
	);
	const wss = new EventEmitter();
	// biome-ignore lint/correctness/noUnusedInstantiation: the constructor listens to the server
	new SubscriptionHandler(wss as unknown as WSServer);

	const wssc = { sendMessage: () => undefined };
	wss.emit("client-connect", wssc);
	wss.emit("client-message:s-s", wssc, type, name, 1, []);

	const { calls } = consoleError.mock;
	consoleError.mockRestore();

	return calls.map((call) => call.join(" "));
}

test("development names a publication that does not exist", () => {
	expect(subscribe("object", "absent")).toEqual([
		'Unknown publication absent of type "object"',
	]);
});

test("development names a publication of another type", () => {
	const { name } = new Publication("present");

	expect(subscribe("map", name)).toEqual([
		'Unknown publication present of type "map"',
	]);
	expect(subscribe("object", name)).toEqual([]);
});

test("production does not: a client chooses the name, and could fill the log", () => {
	process.env.NODE_ENV = "production";

	expect(subscribe("object", "absent")).toEqual([]);
});
