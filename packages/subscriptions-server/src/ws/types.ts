// biome-ignore-all lint/suspicious/noExplicitAny: the types of the arguments and of the documents are known to the app only

import type { AbilitiesSchema } from "insite-common";
import {
	Collection,
	type Document,
	type Filter,
	type Sort,
	type WatchedCollection,
} from "insite-db";
import type { WSSCWithUser } from "insite-ws/server";
import type { Projection, PublicationProps, TransformableDoc } from "../types";
import type { CollectionMapPublication } from "./CollectionMapPublication";
import type { Publication } from "./Publication";

export type WSSubscriptionArgs<
	Schema extends AbilitiesSchema,
	RestArgs extends any[] = any[],
	U = unknown,
	S = unknown,
> = [WSSCWithUser<Schema, U, S>, ...RestArgs];

export type PublicationArgs<
	Schema extends AbilitiesSchema,
	RestArgs extends any[] = any[],
	U = unknown,
	S = unknown,
> = [
	name: string,
	props?: PublicationProps<WSSubscriptionArgs<Schema, RestArgs, U, S>>,
];

export type WithPublish<T, Schema extends AbilitiesSchema> = T & {
	publish<RestArgs extends any[], U = unknown, S = unknown>(
		...args: PublicationArgs<Schema, RestArgs, U, S>
	): Publication<Schema, RestArgs, U, S>;
};

type QueryProps<D extends Document> = {
	query?: Filter<D>;
	projection?: Projection;
	sort?: Sort;
	triggers?: string[];
};

export type CollectionMapPublicationArgs<
	Schema extends AbilitiesSchema,
	D extends Document,
	RestArgs extends any[] = any[],
	U = unknown,
	S = unknown,
> = [
	collection: WatchedCollection<D>,
	name: string,
	queryProps?:
		| ((
				...args: WSSubscriptionArgs<Schema, RestArgs, U, S>
				// biome-ignore lint/suspicious/noConfusingVoidType: the function may have no `return`
		  ) => QueryProps<D> | false | null | void)
		| QueryProps<D>
		| false
		| null,
	transform?: (
		doc: TransformableDoc<D>,
		args: WSSubscriptionArgs<Schema, RestArgs, U, S>,
	) => void,
];

export type WithPublishCollection<T, Schema extends AbilitiesSchema> = T &
	WithPublish<T, Schema> & {
		publish<
			RestArgs extends any[],
			D extends Document,
			U = unknown,
			S = unknown,
		>(
			...args: CollectionMapPublicationArgs<Schema, D, RestArgs, U, S>
		): CollectionMapPublication<Schema, D, RestArgs, U, S>;
	};

export function isPublicationCollectionMap<
	Schema extends AbilitiesSchema,
	D extends Document,
	RestArgs extends any[] = any[],
	U = unknown,
	S = unknown,
>(
	publication:
		| CollectionMapPublication<Schema, D, RestArgs, U, S>
		| Publication<Schema, RestArgs, U, S>,
): publication is CollectionMapPublication<Schema, D, RestArgs, U, S> {
	return publication.type === "map";
}

export function isCollectionMapPublicationArgs<
	Schema extends AbilitiesSchema,
	D extends Document,
	RestArgs extends any[] = any[],
	U = unknown,
	S = unknown,
>(
	args:
		| CollectionMapPublicationArgs<Schema, D, RestArgs, U, S>
		| PublicationArgs<Schema, RestArgs, U, S>,
): args is CollectionMapPublicationArgs<Schema, D, RestArgs, U, S> {
	return args[0] instanceof Collection;
}
