import type { SubscriptionHandle } from "./SubscriptionHandle";
import type { PublicationProps, SubscriptionArgs } from "./types";


declare global {
	var __insite_publications: Map<string, Publication>;// eslint-disable-line @typescript-eslint/naming-convention, camelcase
}

export const publications =
	globalThis.__insite_publications ??=// eslint-disable-line camelcase
		new Map();

export class Publication<SA extends SubscriptionArgs = SubscriptionArgs> {
	constructor(name: string, props?: PublicationProps<SA>) {
		this.name = name;
		
		if (props)
			Object.assign(this, props);
		
		publications.set(name, this as Publication);
		
	}
	
	readonly name;
	onSubscribe?: PublicationProps<SA>["onSubscribe"];
	onUnsubscribe?: PublicationProps<SA>["onUnsubscribe"];
	onError?: PublicationProps<SA>["onError"];
	
	type = "object";
	
	subscriptions = new Set<SubscriptionHandle<SA>>();
	
	fetch?(...args: SA): unknown;
	
	fetchSubscription(subscription: SubscriptionHandle<SA>, _reason?: any) { // eslint-disable-line @typescript-eslint/no-explicit-any
		return this.fetch?.(...subscription.args);
	}
	
	subscribe(subscription: SubscriptionHandle<SA>) {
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
	
	unsubscribe(subscription: SubscriptionHandle<SA>) {
		this.onUnsubscribe?.(subscription);
		this.subscriptions.delete(subscription);
		
	}
	
	/**
	 * Takes every failure of an update: nobody awaits one, so a rejection would end the process.
	 * Never throws. Goes to `onError`, or to the console without it.
	 */
	handleError(error: unknown, subscription: SubscriptionHandle<SA>, reason?: unknown) {
		const { onError } = this;
		
		if (!onError) {
			this.#printError(error);
			
			return;
		}
		
		void (async () => await onError.call(this, error, subscription, reason))().catch((onErrorError: unknown) => {
			this.#printError(error);
			this.#printError(onErrorError);
			
		});
		
	}
	
	#printError(error: unknown) {
		console.error(`📡❗️ Publication "${this.name}":`, error);
		
	}
	
	
	static publications = publications;
	
}
