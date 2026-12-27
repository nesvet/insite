// biome-ignore-all lint/suspicious/noExplicitAny: the types of the arguments and of the documents are known to the app only

import type { AbilitiesSchema } from "insite-common";
import { Publication as GenericPublication } from "../Publication";
import type { WSSubscriptionArgs } from "./types";

export class Publication<
	Schema extends AbilitiesSchema = AbilitiesSchema,
	RestArgs extends any[] = any[],
	U = unknown,
	S = unknown,
> extends GenericPublication<WSSubscriptionArgs<Schema, RestArgs, U, S>> {
	constructor(
		...args: ConstructorParameters<
			typeof GenericPublication<WSSubscriptionArgs<Schema, RestArgs, U, S>>
		>
	) {
		super(...args);
	}
}
