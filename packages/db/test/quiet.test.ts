import { EventEmitter } from "node:events";
import {
	afterEach,
	beforeEach,
	expect,
	spyOn,
	test
} from "bun:test";
import { Collections } from "../src/Collections";
import type { DB } from "../src";


/* A change is printed with its document: it may hold a name, a key, or a session. It is for debugging, when asked for */


const { NODE_ENV } = process.env;

const changeStreams: EventEmitter[] = [];

let printed: ReturnType<typeof spyOn>[];

const isAnythingPrinted = () => printed.some(spy => spy.mock.calls.length);

function ignore() {
	// Nothing to do with what it gets
}

beforeEach(() => {
	printed = ([ "log", "info", "warn", "debug", "error" ] as const).map(method => spyOn(console, method).mockImplementation(ignore));
	
});

afterEach(() => {
	for (const spy of printed)
		spy.mockRestore();
	
	process.env.NODE_ENV = NODE_ENV;
	changeStreams.length = 0;
	
});

const db = {
	listCollections: () => ({ toArray: () => Promise.resolve([ {} ]) }),
	collection: () => ({
		watch() {
			const changeStream = Object.assign(new EventEmitter(), { parent: { collectionName: "users" } });
			changeStreams.push(changeStream);
			
			return changeStream;
		}
	})
} as unknown as DB;

for (const environment of [ "development", "production" ])
	for (const [ options, isPrinted ] of [
		[ undefined, false ],
		[ {}, false ],
		[ { quiet: undefined }, false ],
		[ { quiet: true }, false ],
		[ { quiet: false }, true ]
	] as const)
		test(`in ${environment} with ${JSON.stringify(options) ?? "no options"}: a change is ${isPrinted ? "" : "not "}printed`, async () => {
			process.env.NODE_ENV = environment;
			
			await new Collections(db).ensure("users", options);
			
			changeStreams[0].emit("change", {
				operationType: "insert",
				ns: { db: "test", coll: "users" },
				documentKey: { _id: "1" },
				fullDocument: { _id: "1", name: "Ann" }
			});
			
			expect(isAnythingPrinted()).toBe(isPrinted);
		});
