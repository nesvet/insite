// biome-ignore-all lint/style/noNonNullAssertion: the value is there by the order of the calls: the options until `init` ends, the fields in every update

import { randomBytes } from "node:crypto";
import { deleteProps, removeAll } from "@nesvet/n";
import type { AbilitiesSchema } from "insite-common";
import {
	type ChangeStreamDocument,
	type CollectionIndexes,
	newObjectIdString,
	type WatchedCollection,
} from "insite-db";
import type { Users } from "../users";
import type { User } from "../users/User";
import { Session } from "./Session";
import { basisSchema } from "./schema";
import type { SessionDoc, SessionsOptions } from "./types";

const expireAfterSeconds = 3600 * 24 * 7;

const indexes: CollectionIndexes = [
	[{ user: 1 }],
	[{ expiresAt: 1 }, { expireAfterSeconds }],
];

export class Sessions<Schema extends AbilitiesSchema> extends Map<
	string,
	Session<Schema>
> {
	constructor(users: Users<Schema>, options: SessionsOptions = {}) {
		super();

		this.users = users;
		this.collections = users.collections;

		this.#initOptions = options;
	}

	users;
	collections;

	#initOptions?;

	collection!: WatchedCollection<SessionDoc> & {
		expireAfterSeconds: number;
	};

	async init() {
		if (!this.users.isInited) {
			const {
				schema: customSchema,
				indexes: customIndexes,
				collection: collectionOptions,
			} = this.#initOptions!;

			if (customSchema) {
				if (customSchema.required)
					removeAll(
						customSchema.required as string[],
						basisSchema.required as string[],
					);
				if (customSchema.properties)
					deleteProps(customSchema, Object.keys(basisSchema.properties!));
			}

			const schema = {
				...basisSchema,
				...customSchema,
				required: [
					...(basisSchema.required as string[]),
					...((customSchema?.required as string[]) ?? []),
				],
				properties: { ...basisSchema.properties, ...customSchema?.properties },
			};

			this.collection = Object.assign(
				await this.collections.ensure<SessionDoc>("sessions", {
					...collectionOptions,
					schema,
				}),
				{
					expireAfterSeconds,
				},
			);

			await this.collection.ensureIndexes([
				...indexes,
				...(customIndexes ?? []),
			]);

			await this.#maintain();

			for await (const sessionDoc of this.collection.find())
				this.load(sessionDoc);

			this.collection.onChange(this.#handleCollectionChange);

			this.#initOptions = undefined;
		}
	}

	async #maintain() {
		await this.collection.bulkWrite([
			{
				updateMany: {
					filter: { meta: { $exists: false } },
					update: { $set: { meta: {} } },
				},
			},
			{
				updateMany: {
					filter: { isOnline: true },
					update: { $set: { isOnline: false } },
				},
			},
		]);
	}

	#handleCollectionChange = (next: ChangeStreamDocument<SessionDoc>) => {
		switch (next.operationType) {
			case "insert":
				if (!this.has(next.documentKey._id)) this.load(next.fullDocument);

				void this.users.get(next.fullDocument.user)?.trimSessions();

				break;

			case "replace":
				this.get(next.documentKey._id)?.update(next.fullDocument);
				break;

			case "update":
				this.get(next.documentKey._id)?.update(
					next.updateDescription.updatedFields!,
				);
				break;

			case "delete":
				this.get(next.documentKey._id)?.delete();
				break;

			default:
			/* No other event of the stream changes one document */
		}
	};

	uid() {
		return `${newObjectIdString()}~${randomBytes(32).toString("base64url")}`;
	}

	load(sessionDoc: SessionDoc) {
		// biome-ignore lint/correctness/noUnusedInstantiation: the constructor adds the instance to this map
		new Session<Schema>(this, sessionDoc);
	}

	async create(user: User<Schema>, props: Partial<SessionDoc>) {
		const ts = Date.now();

		const sessionDoc: SessionDoc = {
			userAgent: "",
			remoteAddress: "127.0.0.1",
			isOnline: true,
			...props,
			_id: this.uid(),
			user: user._id,
			meta: {},
			createdAt: ts,
			prolongedAt: ts,
			expiresAt: new Date(ts + expireAfterSeconds * 1000),
		};

		/* new Session(…) before await insertOne(…) for avoid changeStream insert event to come earlier and create the session duplicate */
		const session = new Session<Schema>(this, sessionDoc);

		await this.collection.insertOne(sessionDoc);

		return session;
	}

	async destroySession(_id: string) {
		const { deletedCount } = await this.collection.deleteOne({ _id });

		return Boolean(deletedCount);
	}
}
