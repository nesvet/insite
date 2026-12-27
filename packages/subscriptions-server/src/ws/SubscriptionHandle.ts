// biome-ignore-all lint/suspicious/noExplicitAny: the types of the arguments and of the documents are known to the app only

import type { AbilitiesSchema } from "insite-common";
import { SubscriptionHandle as GenericSubscriptionHandle } from "../SubscriptionHandle";
import type { WSSubscriptionArgs } from "./types";

export class SubscriptionHandle<
	Schema extends AbilitiesSchema = AbilitiesSchema,
	RestArgs extends any[] = any[],
	U = unknown,
	S = unknown,
> extends GenericSubscriptionHandle<
	WSSubscriptionArgs<Schema, RestArgs, U, S>
> {
	constructor(
		...args: ConstructorParameters<
			typeof GenericSubscriptionHandle<
				WSSubscriptionArgs<Schema, RestArgs, U, S>
			>
		>
	) {
		super(...args);
	}
}
