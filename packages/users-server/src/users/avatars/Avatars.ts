// biome-ignore-all lint/suspicious/noExplicitAny: the types of the arguments and of the abilities are known to the app only
// biome-ignore-all lint/style/noNonNullAssertion: `init` runs after the constructor has set the options

import { Err } from "@nesvet/n";
import { Binary, type WatchedCollection } from "insite-db";
import type { Users } from "../Users";
import { schema } from "./schema";
import type { AvatarDoc, AvatarsOptions } from "./types";

export class Avatars {
	constructor(users: Users<any>, options: AvatarsOptions = {}) {
		this.#users = users;
		this.collections = users.collections;

		this.#initOptions = options;
	}

	// biome-ignore lint/style/useNamingConvention: a public name of the package
	readonly TYPES_ACCEPTED = ["image/webp"];
	// biome-ignore lint/style/useNamingConvention: a public name of the package
	readonly MAX_SIZE = 1024 * 512;

	#users;
	collections;

	collection!: WatchedCollection<AvatarDoc>;

	#initOptions?;

	async init() {
		if (!this.#users.isInited) {
			const { collection: collectionOptions } = this.#initOptions!;

			this.collection = await this.collections.ensure<AvatarDoc>(
				"users.avatars",
				{ ...collectionOptions, schema },
			);

			await this.#maintain();
		}
	}

	async #maintain() {
		await this.collection.updateMany(
			{ meta: { $exists: false } },
			{ $set: { meta: {} } },
		);
	}

	async save(_id: string, type: string, data: string) {
		const binaryData = Binary.createFromBase64(data.slice(data.indexOf(",")));

		if (!this.TYPES_ACCEPTED.includes(type))
			throw new Err("avatar.unacceptable-format", "avatar.unacceptable-format");

		if (binaryData.length() > this.MAX_SIZE)
			throw new Err("avatar.size-exceeds-limit", "avatar.size-exceeds-limit");

		const ts = Date.now().toString(36);

		await Promise.all([
			this.collection.replaceOne(
				{ _id },
				{
					type,
					size: binaryData.length(),
					ts,
					data: binaryData,
					meta: {},
				},
				{ upsert: true },
			),
			this.#users.collection.updateOne({ _id }, { $set: { avatar: ts } }),
		]);
	}

	async deleteAvatar(_id: string) {
		const [{ deletedCount }] = await Promise.all([
			this.collection.deleteOne({ _id }),
			this.#users.collection.updateOne({ _id }, { $set: { avatar: null } }),
		]);

		return Boolean(deletedCount);
	}
}
