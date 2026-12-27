// biome-ignore-all lint/style/noNonNullAssertion: the value is there by the order of the calls, which the types do not show

import type {
	ChangeStreamDocument,
	Document,
	Filter,
	Sort,
	WatchedCollection,
} from "insite-db";
import sift from "sift";
import { CollectionMapSubscriptionHandle } from "./CollectionMapSubscriptionHandle";
import { Publication } from "./Publication";
import type { SubscriptionHandle } from "./SubscriptionHandle";
import { skippedChangeStreamDocuments } from "./skippedChangeStreamDocuments";
import type {
	PartialWithId,
	Projection,
	SubscriptionArgs,
	TransformableDoc,
} from "./types";

function projectDocument<D extends Document>(
	document: D,
	projection: null,
	isInclusive?: boolean,
	isTop?: boolean,
): D;
function projectDocument<D extends Document>(
	document: D,
	projection: Projection,
	isInclusive?: boolean,
	isTop?: boolean,
): Partial<D>;
function projectDocument<D extends Document>(
	document: D,
	projection: Projection | null,
	isInclusive?: boolean,
	isTop?: boolean,
): D | Partial<D>;
function projectDocument<D extends Document>(
	document: D,
	projection: Projection | null,
	isInclusive = true,
	isTop = true,
) {
	if (projection)
		if (isInclusive) {
			const projected: Record<string, unknown> = {};

			for (const key in projection) {
				const subprojection = projection[key];
				const subdocument = document[key];

				projected[key] =
					subdocument &&
					typeof subprojection === "object" &&
					typeof subdocument === "object"
						? Array.isArray(subdocument)
							? subdocument.map((item: Document) =>
									projectDocument(item, subprojection, true, false),
								)
							: projectDocument(subdocument, subprojection, true, false)
						: subdocument;
			}

			if (isTop && projection._id === 0) delete projected._id;

			return projected as Partial<D>;
		} else {
			const projected = { ...document } as Record<string, unknown>;
			for (const key in projection) {
				const subprojection = projection[key];
				if (typeof subprojection === "object")
					projected[key] = Array.isArray(document[key])
						? document[key].map((item: Document) =>
								projectDocument(item, subprojection, false, false),
							)
						: projectDocument(document[key], subprojection, false, false);
				else delete projected[key];
			}

			return projected as Partial<D>;
		}

	return document;
}

type QueryProps<D extends Document> = {
	query?: Filter<D>;
	projection?: Projection;
	sort?: Sort;
	triggers?: string[];
};

export class CollectionMapPublication<
	D extends Document = Document,
	Args extends SubscriptionArgs = SubscriptionArgs,
> extends Publication<Args> {
	constructor(
		collection: WatchedCollection<D>,
		name: string,
		queryProps?: // biome-ignore lint/suspicious/noConfusingVoidType: the function may have no `return`
			| ((...args: Args) => QueryProps<D> | false | null | void)
			| QueryProps<D>
			| false
			| null,
		transform?: (doc: TransformableDoc<D>, args: Args) => void,
	) {
		super(name);

		this.collection = collection;
		this.queryProps = queryProps;
		this.transform = transform;
	}

	type = "map";

	collection;
	declare subscriptions: Set<CollectionMapSubscriptionHandle<D, Args>>;
	queryProps;
	transform;

	skip(next: ChangeStreamDocument<D>) {
		skippedChangeStreamDocuments.add(next);
	}

	makeQueryProps(args: Args) {
		const {
			query = null,
			projection = null,
			sort = null,
			triggers,
		} = (typeof this.queryProps === "function"
			? this.queryProps(...args)
			: this.queryProps) || {};

		let isProjectionInclusive = false;
		let fields: Set<string> | null = null;
		if (projection) {
			for (const key in projection) {
				isProjectionInclusive = !!projection[key];
				if (key !== "_id") break;
			}
			if (isProjectionInclusive) {
				fields = new Set([
					...Object.keys(query ?? {}),
					...Object.keys(projection),
					...(triggers ?? []),
				]);
				fields.delete("_id");
				if (projection._id !== 0) projection._id = 1;
			}
		}

		return { query, projection, isProjectionInclusive, fields, sort, args };
	}

	async fetchSubscription(
		subscription: SubscriptionHandle<Args>,
		next: ChangeStreamDocument<D> | null,
	) {
		if (
			subscription instanceof CollectionMapSubscriptionHandle &&
			subscription.query
		) {
			if (next && "documentKey" in next) {
				const _id = next.documentKey._id as unknown as string;

				if (
					next.operationType === "insert" ||
					(next.operationType !== "delete" &&
						subscription.match!(next.fullDocument))
				) {
					const doc = projectDocument(
						next.fullDocument!,
						subscription.projection,
						subscription.isProjectionInclusive,
					);
					this.transform?.(doc as TransformableDoc<D>, subscription.args);
					if (subscription.ids.has(_id)) {
						const updatedFields =
							"updateDescription" in next
								? [
										...Object.keys(next.updateDescription.updatedFields ?? {}),
										...(next.updateDescription.removedFields ?? []),
									]
								: null;

						return [
							"u" /* update */,
							doc,
							updatedFields
								? updatedFields.length
									? updatedFields
									: true
								: undefined,
						];
					}

					subscription.ids.add(_id);

					return ["c" /* create */, doc];
				}
				subscription.ids.delete(_id);

				return ["d" /* delete */, _id];
			}
			const cursor = this.collection.find(subscription.query);

			if (subscription.projection) cursor.project(subscription.projection);

			if (subscription.sort) cursor.sort(subscription.sort);

			const array = (await cursor.toArray()) as unknown as PartialWithId<D>[];

			if (subscription.ids) {
				subscription.ids.clear();
				if (this.transform)
					for (const item of array) {
						subscription.ids.add(item._id);
						this.transform(item, subscription.args);
					}
				else for (const item of array) subscription.ids.add(item._id);
			} else if (this.transform)
				for (const item of array) this.transform(item, subscription.args);

			return ["i" /* initial */, array, subscription.sort];
		}

		return null;
	}

	changed(reason: ChangeStreamDocument<D> | null) {
		return Promise.all(
			[...this.subscriptions].map((subscription) =>
				subscription.changed(reason),
			),
		);
	}

	onSubscribe = (subscription: SubscriptionHandle<Args>) => {
		if (subscription instanceof CollectionMapSubscriptionHandle) {
			Object.assign(subscription, this.makeQueryProps(subscription.args));

			if (subscription.query) {
				subscription.match = sift(subscription.query);
				subscription.beginInitial();
				this.collection.onChange(subscription.collectionChangeListener);
			}
		}
	};

	flushInitial() {
		return Promise.all(
			[...this.subscriptions].map(async (subscription) => {
				subscription.expectInitial();

				try {
					const fetched = await this.fetchSubscription(subscription, null);
					subscription.handler([fetched]);
					subscription.updates = [];
					subscription.releaseQueuedChanges();
				} catch (error) {
					subscription.abandonInitial();
					this.handleError(error, subscription, null);
				}
			}),
		);
	}

	onUnsubscribe = (subscription: SubscriptionHandle<Args>) => {
		if (
			subscription instanceof CollectionMapSubscriptionHandle &&
			subscription.query
		)
			this.collection.removeChangeListener(
				subscription.collectionChangeListener,
			);
	};
}
