import { expect, test } from "bun:test";
import type { ChangeStreamDocument, WatchedCollection } from "insite-db";
import { CollectionMapPublication, skippedChangeStreamDocuments } from "../src";

test("a change passed to `skip` is in the set the package exports", () => {
	const collection = {} as WatchedCollection<{ _id: string }>;
	const publication = new CollectionMapPublication(collection, "skipped");
	const change = {} as ChangeStreamDocument<{ _id: string }>;

	expect(skippedChangeStreamDocuments.has(change)).toBe(false);

	publication.skip(change);

	expect(skippedChangeStreamDocuments.has(change)).toBe(true);
});
