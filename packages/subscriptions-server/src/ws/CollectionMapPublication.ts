// biome-ignore-all lint/suspicious/noExplicitAny: the types of the arguments and of the documents are known to the app only

import type { AbilitiesSchema } from "insite-common";
import type { Document, WatchedCollection } from "insite-db";
import { CollectionMapPublication as GenericCollectionMapPublication } from "../CollectionMapPublication";
import type { WSSubscriptionArgs } from "./types";

type ConstructorRestArgs<
	Schema extends AbilitiesSchema = AbilitiesSchema,
	D extends Document = Document,
	RestArgs extends any[] = any[],
	U = unknown,
	S = unknown,
	T extends abstract new (
		...args: any
	) => unknown = typeof GenericCollectionMapPublication<
		D,
		WSSubscriptionArgs<Schema, RestArgs, U, S>
	>,
> = T extends abstract new (
	first: any,
	...rest: infer R
) => unknown
	? R
	: never;

export class CollectionMapPublication<
	Schema extends AbilitiesSchema = AbilitiesSchema,
	D extends Document = Document,
	RestArgs extends any[] = any[],
	U = unknown,
	S = unknown,
> extends GenericCollectionMapPublication<
	D,
	WSSubscriptionArgs<Schema, RestArgs, U, S>
> {
	constructor(
		collection: WatchedCollection<D>,
		...restArgs: ConstructorRestArgs<Schema, D, RestArgs, U, S>
	) {
		super(collection, ...restArgs);
	}
}
