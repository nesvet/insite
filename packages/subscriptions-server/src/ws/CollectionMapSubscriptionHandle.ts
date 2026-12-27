// biome-ignore-all lint/suspicious/noExplicitAny: the types of the arguments and of the documents are known to the app only

import type { AbilitiesSchema } from "insite-common";
import type { Document } from "insite-db";
import { CollectionMapSubscriptionHandle as GenericCollectionMapSubscriptionHandle } from "../CollectionMapSubscriptionHandle";
import type { WSSubscriptionArgs } from "./types";

export class CollectionMapSubscriptionHandle<
	Schema extends AbilitiesSchema = AbilitiesSchema,
	D extends Document = Document,
	RestArgs extends any[] = any[],
	U = unknown,
	S = unknown,
> extends GenericCollectionMapSubscriptionHandle<
	D,
	WSSubscriptionArgs<Schema, RestArgs, U, S>
> {
	constructor(
		...args: ConstructorParameters<
			typeof GenericCollectionMapSubscriptionHandle<
				D,
				WSSubscriptionArgs<Schema, RestArgs, U, S>
			>
		>
	) {
		super(...args);
	}
}
