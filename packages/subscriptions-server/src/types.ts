// biome-ignore-all lint/suspicious/noExplicitAny: the types of the arguments and of the documents are known to the app only

import type { Document } from "insite-db";
import type { SubscriptionHandle } from "./SubscriptionHandle";

export type PartialWithId<D extends Document> = Partial<D> & { _id: string };

export type TransformableDoc<D extends Document> = PartialWithId<D> & {
	[key: string]: any;
};

export type PublicationProps<Args extends SubscriptionArgs> = {
	type?: "array" | "map" | "object";
	fetch?: (...args: Args) => unknown;
	fetchSubscription?: (
		subscription: SubscriptionHandle<Args>,
		reason?: any,
	) => unknown;
	onSubscribe?: (subscription: SubscriptionHandle<Args>) => void;
	onUnsubscribe?: (subscription: SubscriptionHandle<Args>) => void;
	onError?: (
		error: unknown,
		subscription: SubscriptionHandle<Args>,
		reason?: unknown,
	) => Promise<void> | void;
};

export type SubscriptionArgs = unknown[];

export type SubscriptionHandler = (fetched: unknown, reason?: unknown) => void;

export type Projection = {
	[key: string]: Projection | boolean | number;
};
