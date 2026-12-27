// biome-ignore-all lint/correctness/noUnusedInstantiation: a publication and a subscription register themselves in the constructor

import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { EventEmitter } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import type { WatchedCollection } from "insite-db";
import {
	CollectionMapPublication,
	CollectionMapSubscriptionHandle,
	Publication,
	SubscriptionHandle,
} from "../src";

/* A rejection nobody handles ends the process, in Bun and in Node. Every test here checks that none escapes */

type Item = { _id: string; title: string };

const failure = new Error("fetch failed");

const unhandled: unknown[] = [];
const collectUnhandled = (error: unknown) => void unhandled.push(error);

let consoleError: ReturnType<typeof spyOn>;

function ignore() {
	// Nothing to do with what it gets
}

const settle = () => sleep(10);

beforeEach(() => {
	unhandled.length = 0;
	process.on("unhandledRejection", collectUnhandled);
	process.on("uncaughtException", collectUnhandled);
	consoleError = spyOn(console, "error").mockImplementation(ignore);
});

afterEach(async () => {
	await settle();
	process.off("unhandledRejection", collectUnhandled);
	process.off("uncaughtException", collectUnhandled);
	consoleError.mockRestore();
	Publication.publications.clear();

	expect(unhandled).toEqual([]);
});

/** A watched collection in memory: `failing` makes the next queries reject */
function makeCollection(items: Item[]) {
	const changeStream = new EventEmitter();
	const state = { failing: false };
	const cursor = {
		project: () => cursor,
		sort: () => cursor,
		toArray: async () => {
			await sleep(1);

			if (state.failing) throw failure;

			return items.map((item) => ({ ...item }));
		},
	};
	const collection = {
		find: () => cursor,
		onChange: (listener: () => void) => changeStream.on("change", listener),
		removeChangeListener: (listener: () => void) =>
			changeStream.off("change", listener),
	} as unknown as WatchedCollection<Item>;

	return {
		collection,
		state,
		insert: (item: Item) =>
			changeStream.emit("change", {
				operationType: "insert",
				documentKey: { _id: item._id },
				fullDocument: item,
			}),
		listenerCount: () => changeStream.listenerCount("change"),
	};
}

test("a failed fetch is reported and nothing is sent", async () => {
	const publication = new Publication("report", {
		fetch: () => Promise.reject(failure),
	});
	const sent: unknown[] = [];
	const subscription = new SubscriptionHandle(
		"report",
		[],
		(fetched) => void sent.push(fetched),
		true,
	);

	publication.changed();
	await subscription.renew();
	await settle();

	expect(sent).toEqual([]);
	expect(consoleError).toHaveBeenCalledTimes(3);
	expect(consoleError.mock.calls[0]).toEqual([
		expect.stringContaining('"report"'),
		failure,
	]);
});

test("one subscriber's failure does not keep the others from the update", async () => {
	const publication = new Publication<[string]>("report", {
		fetch: (name) => {
			if (name === "broken") throw failure;

			return name;
		},
	});
	const sent: unknown[] = [];

	for (const name of ["first", "broken", "last"])
		new SubscriptionHandle(
			"report",
			[name],
			(fetched) => void sent.push(fetched),
		);

	publication.changed();
	await settle();

	expect(sent).toEqual(["first", "last"]);
});

test("`onError` takes the error with its subscription and reason instead of the console", async () => {
	const reported: unknown[][] = [];
	const publication = new Publication("report", {
		fetch: () => Promise.reject(failure),
		onError: (...args) => void reported.push(args),
	});
	const subscription = new SubscriptionHandle("report", [], ignore);

	publication.changed("why");
	await settle();

	expect(reported).toEqual([[failure, subscription, "why"]]);
	expect(consoleError).not.toHaveBeenCalled();
});

test("an `onError` that throws or rejects is reported too", async () => {
	const onErrorFailure = new Error("onError failed");
	const publication = new Publication("report", {
		fetch: () => Promise.reject(failure),
		onError: () => {
			throw onErrorFailure;
		},
	});

	new SubscriptionHandle("report", [], ignore);
	publication.changed();
	await settle();

	publication.onError = () => Promise.reject(onErrorFailure);
	publication.changed();
	await settle();

	expect(consoleError.mock.calls.map((args: unknown[]) => args[1])).toEqual([
		failure,
		onErrorFailure,
		failure,
		onErrorFailure,
	]);
});

test("a handler that throws is reported", async () => {
	new Publication("report", { fetch: () => 1n });
	new SubscriptionHandle(
		"report",
		[],
		(fetched) => void JSON.stringify(fetched),
		true,
	);
	await settle();

	expect(consoleError).toHaveBeenCalledTimes(1);
});

test("a subscription whose `onSubscribe` throws does not stay subscribed", async () => {
	let isFailing = true;
	const publication = new Publication("report", {
		fetch: () => "data",
		onSubscribe: () => {
			if (isFailing) throw failure;
		},
	});

	expect(() => new SubscriptionHandle("report", [], ignore, true)).toThrow(
		failure,
	);
	expect(publication.subscriptions.size).toBe(0);

	isFailing = false;
	const sent: unknown[] = [];
	const subscription = new SubscriptionHandle(
		"report",
		[],
		(fetched) => void sent.push(fetched),
	);

	isFailing = true;
	await subscription.renew();

	expect(sent).toEqual([]);
	expect(publication.subscriptions.size).toBe(0);

	isFailing = false;
	await subscription.renew();

	expect(sent).toEqual(["data"]);
});

test("a map whose initial query fails sends no changes without their set, and recovers on the next one", async () => {
	const { collection, state, insert } = makeCollection([
		{ _id: "a", title: "A" },
	]);
	const publication = new CollectionMapPublication(collection, "items", {
		query: {},
	});
	const sent: unknown[] = [];

	state.failing = true;
	new CollectionMapSubscriptionHandle(
		"items",
		[],
		(fetched) => void sent.push(fetched),
		true,
	);
	await settle();

	insert({ _id: "b", title: "B" });
	await settle();

	expect(sent).toEqual([]);

	state.failing = false;
	const recovery = publication.changed(null);

	insert({ _id: "c", title: "C" });
	await recovery;
	await settle();

	/* `b` is not replayed: a real query would have it in the set. `c` came during the query and follows the set */
	expect(sent).toEqual([
		[["i", [{ _id: "a", title: "A" }], null]],
		[["c", { _id: "c", title: "C" }]],
	]);
});

test("`flushInitial` reports a failed query and recovers on the next one", async () => {
	const { collection, state, insert } = makeCollection([]);
	const publication = new CollectionMapPublication(collection, "items", {
		query: {},
	});
	const sent: unknown[] = [];

	new CollectionMapSubscriptionHandle(
		"items",
		[],
		(fetched) => void sent.push(fetched),
	);
	state.failing = true;
	await publication.flushInitial();

	expect(consoleError.mock.calls.map((args: unknown[]) => args[1])).toEqual([
		failure,
	]);

	state.failing = false;
	const recovery = publication.flushInitial();

	insert({ _id: "a", title: "A" });
	await recovery;
	await settle();

	expect(sent).toEqual([[["i", [], null]], [["c", { _id: "a", title: "A" }]]]);
});

test("a change whose `transform` throws does not hold back the changes around it", async () => {
	const { collection, insert } = makeCollection([]);
	const sent: unknown[] = [];

	new CollectionMapPublication(collection, "items", { query: {} }, (doc) => {
		if (doc._id === "broken") throw failure;
	});
	new CollectionMapSubscriptionHandle(
		"items",
		[],
		(fetched) => void sent.push(fetched),
		true,
	);
	await settle();
	sent.length = 0;

	insert({ _id: "b", title: "B" });
	insert({ _id: "broken", title: "" });
	await settle();

	expect(sent).toEqual([[["c", { _id: "b", title: "B" }]]]);
});

test("a throwing handler does not lose the process or repeat its updates", async () => {
	const { collection, insert } = makeCollection([]);
	const sent: unknown[] = [];
	let isFailing = false;

	new CollectionMapPublication(collection, "items", { query: {} });
	new CollectionMapSubscriptionHandle(
		"items",
		[],
		(fetched) => {
			if (isFailing) throw failure;

			sent.push(fetched);
		},
		true,
	);
	await settle();
	sent.length = 0;

	isFailing = true;
	insert({ _id: "b", title: "B" });
	await settle();

	isFailing = false;
	insert({ _id: "c", title: "C" });
	await settle();

	expect(sent).toEqual([[["c", { _id: "c", title: "C" }]]]);
});
