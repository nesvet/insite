// biome-ignore-all lint/style/noNonNullAssertion: the value is there by the order of the calls, which the types do not show

import type { ChangeStreamDocument, Document, Filter, Sort } from "insite-db";
import { SubscriptionHandle } from "./SubscriptionHandle";
import { skippedChangeStreamDocuments } from "./skippedChangeStreamDocuments";
import type { Projection, SubscriptionArgs } from "./types";

export class CollectionMapSubscriptionHandle<
	D extends Document = Document,
	Args extends SubscriptionArgs = SubscriptionArgs,
> extends SubscriptionHandle<Args> {
	constructor(
		publicationName: string,
		args: Args,
		handler: (fetched: unknown) => void,
		immediately?: boolean,
	) {
		super(publicationName, args, handler, immediately, true);

		if (this.publication) {
			this.publication.subscribe(this);

			if (immediately) void this.changed(null);
		}
	}

	ids = new Set<string>();

	query: Filter<D> | null = null;
	projection: Projection | null = null;
	isProjectionInclusive = false;
	fields: Set<string> | null = null;
	sort: Sort | null = null;

	match?: (doc: D) => boolean;

	changed(next: ChangeStreamDocument<D> | null) {
		return super.changed(next);
	}

	protected async deliver(next: ChangeStreamDocument<D> | null) {
		if (next !== null) {
			this.handler([await this.publication.fetchSubscription(this, next)]);

			return;
		}

		this.expectInitial();

		try {
			this.handler([await this.publication.fetchSubscription(this, null)]);
		} catch (error) {
			this.abandonInitial();

			throw error;
		}

		this.releaseQueuedChanges();
	}

	updates: unknown[] = [];
	#flushTimeout?: ReturnType<typeof setTimeout>;
	#awaitingInitial = true;
	/** Changes that wait for the initial set. `null` after it failed: the next one will have them, so none are kept */
	#queuedChanges: ChangeStreamDocument<D>[] | null = [];
	#isCancelled = false;

	beginInitial() {
		this.#isCancelled = false;
		this.#awaitingInitial = true;
		this.#queuedChanges = [];
	}

	expectInitial() {
		this.#queuedChanges ??= [];
	}

	abandonInitial() {
		if (this.#awaitingInitial) this.#queuedChanges = null;
	}

	releaseQueuedChanges() {
		if (this.#isCancelled) return;

		this.#awaitingInitial = false;

		const queuedChanges = this.#queuedChanges ?? [];
		this.#queuedChanges = [];

		for (const next of queuedChanges) {
			if (this.#isCancelled) return;

			void this.collectionChangeListener(next);
		}
	}

	flushUpdates = () => {
		if (this.updates.length) {
			const { updates } = this;
			this.updates = [];

			try {
				this.handler(updates);
			} catch (error) {
				this.publication.handleError(error, this);
			}
		}
	};

	collectionChangeListener = async (next: ChangeStreamDocument<D>) => {
		try {
			await this.#handleCollectionChange(next);
		} catch (error) {
			this.publication.handleError(error, this, next);
		}
	};

	async #handleCollectionChange(next: ChangeStreamDocument<D>) {
		if (this.#awaitingInitial) {
			this.#queuedChanges?.push(next);

			return;
		}

		if (skippedChangeStreamDocuments.has(next) || !("documentKey" in next))
			return;

		if (this.ids.has(next.documentKey._id as unknown as string)) {
			if (next.operationType === "update" && this.fields) {
				const { fields } = this;

				let isRelevantUpdate = false;

				const { updatedFields } = next.updateDescription;

				if (updatedFields)
					for (const updatedField in updatedFields) {
						if (fields.has(updatedField)) {
							isRelevantUpdate = true;
							break;
						}

						const dotIndex = updatedField.indexOf(".");

						if (
							dotIndex !== -1 &&
							fields.has(updatedField.slice(0, dotIndex))
						) {
							isRelevantUpdate = true;
							break;
						}
					}

				const { removedFields } = next.updateDescription;

				if (!isRelevantUpdate && removedFields?.length)
					for (const removedField of removedFields) {
						if (fields.has(removedField)) {
							isRelevantUpdate = true;
							break;
						}

						const dotIndex = removedField.indexOf(".");

						if (
							dotIndex !== -1 &&
							fields.has(removedField.slice(0, dotIndex))
						) {
							isRelevantUpdate = true;
							break;
						}
					}

				if (
					!isRelevantUpdate &&
					(!("fullDocument" in next) ||
						!next.fullDocument ||
						this.match!(next.fullDocument))
				)
					return;
			}
		} else if (!("fullDocument" in next) || !this.match!(next.fullDocument!))
			return;

		clearTimeout(this.#flushTimeout);

		try {
			this.updates.push(await this.publication.fetchSubscription(this, next));
		} finally {
			this.#flushTimeout = setTimeout(this.flushUpdates, 1);
		}
	}

	cancel() {
		this.#isCancelled = true;
		clearTimeout(this.#flushTimeout);
		this.#flushTimeout = undefined;
		this.updates = [];
		this.#queuedChanges = [];

		super.cancel();
	}
}
