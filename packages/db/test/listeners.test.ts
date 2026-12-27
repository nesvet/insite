import type { Readable } from "node:stream";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { MongoClient, type Document } from "mongodb";
import "../src/extensions";
import { Collections } from "../src/Collections";
import type { ChangeStreamListener, DB, WatchedCollection } from "../src";

/* Every subscription of every client listens to the change stream of its collection. The change stream here is the driver's own: nothing answers on the port, and nothing has to */

type Listener = ChangeStreamListener<Document>;

const CLIENTS_NUMBER = 50;

let client: MongoClient;
let collection: WatchedCollection;
let warnings: Error[];

const handleWarning = (warning: Error) => warnings.push(warning);

function countErrorListeners() {
	const { cursorStream } = collection.changeStream as unknown as {
		cursorStream?: Readable;
	};

	return cursorStream?.listenerCount("error") ?? 0;
}

const newListener = () =>
	(() => {
		// Nothing to do with a change
	}) as Listener;

beforeEach(async () => {
	warnings = [];
	process.on("warning", handleWarning);

	client = new MongoClient("mongodb://127.0.0.1:1", {
		serverSelectionTimeoutMS: 60_000,
	});

	const db = client.db("test");

	collection = await new Collections({
		listCollections: () => ({ toArray: () => Promise.resolve([{}]) }),
		collection: (name: string) => db.collection(name),
	} as unknown as DB).ensure("users");
});

afterEach(async () => {
	process.off("warning", handleWarning);

	await collection.changeStream.close();
	await client.close();
});

const methods = [
	"onChange",
	"prependChange",
	"onceChange",
	"prependOnceChange",
] as const;

test.each(methods)(
	"%s: clients that come and go one by one leave no listeners in the driver",
	(method) => {
		const firstListener = newListener();

		collection[method](firstListener);

		const errorListenersNumber = countErrorListeners();

		collection.removeChangeListener(firstListener);

		for (let i = 0; i < CLIENTS_NUMBER; i++) {
			const listener = newListener();

			collection[method](listener);
			collection.removeChangeListener(listener);
		}

		expect(errorListenersNumber).toBeGreaterThan(0);
		expect(countErrorListeners()).toBe(errorListenersNumber);
	},
);

test.each(methods)(
	"%s: many clients at once are not reported as a leak",
	async (method) => {
		for (let i = 0; i < CLIENTS_NUMBER; i++) collection[method](newListener());

		await new Promise((resolve) => {
			setImmediate(resolve);
		});

		expect(warnings).toEqual([]);
	},
);

test("a collection without listeners is not read", () => {
	expect(countErrorListeners()).toBe(0);
});
