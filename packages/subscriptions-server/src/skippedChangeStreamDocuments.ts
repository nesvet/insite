import type { ChangeStreamDocument } from "insite-db";

export const skippedChangeStreamDocuments = new WeakSet<ChangeStreamDocument>();
