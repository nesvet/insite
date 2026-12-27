// biome-ignore-all lint/suspicious/noExplicitAny: the types of the arguments and of the documents are known to the app only

import type { AbilitiesSchema } from "insite-common";
import type { Document } from "insite-db";
import type { CollectionMapSubscriptionHandle } from "./CollectionMapSubscriptionHandle";
import type { SubscriptionHandle } from "./SubscriptionHandle";

export class Subscriptions<Schema extends AbilitiesSchema> extends Map<
	number | string,
	| CollectionMapSubscriptionHandle<Schema, Document, any[], any, any>
	| SubscriptionHandle<Schema, any[], any, any>
> {
	subscribe = this.set;

	renew() {
		return Promise.all(
			[...this.values()].map((subscription) => subscription.renew()),
		);
	}

	cancel(key: number | string) {
		this.get(key)?.cancel();
		this.delete(key);
	}
}
