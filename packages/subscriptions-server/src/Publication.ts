import type { SubscriptionHandle } from "./SubscriptionHandle";
import type { PublicationProps, SubscriptionArgs } from "./types";

declare global {
	var __insite_publications: Map<string, Publication>;
}

globalThis.__insite_publications ??= new Map();

export const publications = globalThis.__insite_publications;

export class Publication<Args extends SubscriptionArgs = SubscriptionArgs> {
	constructor(name: string, props?: PublicationProps<Args>) {
		this.name = name;

		if (props) Object.assign(this, props);

		publications.set(name, this as Publication);
	}

	readonly name;
	onSubscribe?: PublicationProps<Args>["onSubscribe"];
	onUnsubscribe?: PublicationProps<Args>["onUnsubscribe"];
	onError?: PublicationProps<Args>["onError"];

	type = "object";

	subscriptions = new Set<SubscriptionHandle<Args>>();

	fetch?(...args: Args): unknown;

	fetchSubscription(subscription: SubscriptionHandle<Args>, _reason?: unknown) {
		return this.fetch?.(...subscription.args);
	}

	subscribe(subscription: SubscriptionHandle<Args>) {
		this.subscriptions.add(subscription);

		try {
			this.onSubscribe?.(subscription);
		} catch (error) {
			this.subscriptions.delete(subscription);

			throw error;
		}
	}

	changed(reason?: unknown) {
		for (const subscription of this.subscriptions)
			void subscription.changed(reason);
	}

	unsubscribe(subscription: SubscriptionHandle<Args>) {
		this.onUnsubscribe?.(subscription);
		this.subscriptions.delete(subscription);
	}

	/**
	 * Takes every failure of an update: nobody awaits one, so a rejection would end the process.
	 * Never throws. Goes to `onError`, or to the console without it.
	 */
	handleError(
		error: unknown,
		subscription: SubscriptionHandle<Args>,
		reason?: unknown,
	) {
		const { onError } = this;

		if (!onError) {
			this.#printError(error);

			return;
		}

		void (async () =>
			await onError.call(this, error, subscription, reason))().catch(
			(onErrorError: unknown) => {
				this.#printError(error);
				this.#printError(onErrorError);
			},
		);
	}

	#printError(error: unknown) {
		console.error(`📡❗️ Publication "${this.name}":`, error);
	}

	static publications = publications;
}
