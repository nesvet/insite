// biome-ignore-all lint/style/noNonNullAssertion: every update event has the updated fields

import {
	isEmpty,
	pick,
	typeSafeObjectEntries,
	typeSafeObjectFromEntries,
} from "@nesvet/n";
import type { Collections } from "insite-db";
import { updatedAtKey, updatedAtSymbol } from "./symbols";
import type {
	CollectionOptions,
	Config,
	ConfigItemID,
	Listener,
	Schema,
	Updates,
} from "./types";

export class UnknownConfigItemError extends Error {
	constructor(_id: string) {
		super(`Unknown Config item "${_id}"`);
	}

	name = "UnknownConfigItemError";
}

let initedConfig: Config<Schema>;

export async function init<S extends Schema>(
	collections: Collections,
	schema: S,
	collectionOptions?: CollectionOptions,
) {
	if (!initedConfig) {
		type ItemID = ConfigItemID<S>;
		type Item = Config<S>[ItemID];

		const updateListeners = new Map<Item, Set<Listener<Item>>>();

		type ItemDoc = Item & { _id: ItemID };
		const collection = await collections.ensure<ItemDoc>(
			"config",
			collectionOptions,
		);

		const config: Config<S> = {
			addListener(_id, listener: Listener<Item>, immediately) {
				const item = this[_id];

				if (item) {
					if (immediately) void listener.call(item, item, { ...item });

					const itemListeners = updateListeners.get(item);

					if (itemListeners) itemListeners.add(listener);
					else updateListeners.set(item, new Set([listener]));
				} else throw new UnknownConfigItemError(_id);
			},

			removeListener(_id, listener: Listener<Item>) {
				const item = this[_id];

				if (item) updateListeners.get(item)?.delete(listener);
				else throw new UnknownConfigItemError(_id);
			},

			async update(_id, { [updatedAtSymbol]: updatedAt, ...updates }) {
				const item = this[_id] as Item;

				if (updatedAtKey in updates) delete updates[updatedAtKey];

				if (item) {
					if (
						!isEmpty(updates) &&
						(!updatedAt || item[updatedAtKey] < updatedAt)
					) {
						const updatedFields: Partial<Item> = {};

						for (const [key, value] of Object.entries(updates) as [
							keyof Item,
							Item[keyof Item],
						][])
							if (key in item && item[key] !== value)
								updatedFields[key] = value;

						if (!isEmpty(updatedFields)) {
							if (!updatedAt) {
								Object.assign(updatedFields, { [updatedAtKey]: Date.now() });
								void collection.updateOne(
									{ _id },
									{ $set: updatedFields as Partial<ItemDoc> },
								);
							}

							const prevFields = pick(
								item,
								Object.keys(updatedFields),
							) as Partial<Item>;

							Object.assign(item, updatedFields);

							for (const listener of updateListeners.get(item) ?? [])
								await listener.call(item, updatedFields, prevFields);
						}
					}

					return item;
				}

				throw new UnknownConfigItemError(_id);
			},
		} as Config<S>;

		config.on = config.addListener;
		config.off = config.removeListener;

		initedConfig = config;

		const collectionMap = new Map(
			(await collection.find().toArray()).map(({ _id, ...props }) => [
				_id as ItemID,
				props as Item,
			]),
		);

		const itemsMap = new Map<ItemID, Item>();

		const initialUpdatedAt = Date.now();

		for (const [_id, props] of Object.entries(schema) as [
			ItemID,
			S[keyof S],
		][]) {
			const collectionItem = collectionMap.get(_id);

			const item = {
				...typeSafeObjectFromEntries(
					typeSafeObjectEntries(props).map(([key, value]) => [
						key,
						collectionItem?.[key] ?? value,
					]),
				),
				[updatedAtKey]: collectionItem?.[updatedAtKey] ?? initialUpdatedAt,
			} as Item;

			config[_id] = item;

			itemsMap.set(_id, item);
		}

		await collection.bulkWrite([
			...[...itemsMap].map(([_id, item]) => ({
				replaceOne: {
					filter: { _id },
					replacement: { _id, ...item },
					upsert: true,
				},
			})),
			...[...collectionMap.keys()]
				.filter((_id) => !schema[_id])
				.map((_id) => ({ deleteOne: { filter: { _id } } })),
		]);

		collection.onChange((next) => {
			switch (next.operationType) {
				case "update":
				case "replace": {
					const {
						_id: _,
						[updatedAtKey]: updatedAt = Date.now(),
						...restProps
					} = next.operationType === "replace"
						? next.fullDocument
						: next.updateDescription.updatedFields!;

					void config.update(
						next.documentKey._id as unknown as ItemID,
						{
							...restProps,
							[updatedAtSymbol]: updatedAt,
						} as Updates<Item>,
					);
				}
			}
		});
	}

	return initedConfig as Config<S>;
}
