import type { CollectionOptions as CommonCollectionOptions } from "insite-db";
import { updatedAtKey, updatedAtSymbol } from "./symbols";

export type Schema = Record<
	string,
	Record<string, boolean | number | string | null>
>;

export type CollectionOptions = Omit<
	CommonCollectionOptions,
	"fullDocument" | "watch"
>;

export type ConfigItemID<S extends Schema> = NonNullable<
	Exclude<
		Extract<keyof S, string>,
		"addListener" | "off" | "on" | "removeListener" | "update"
	>
>;

export type Listener<Item extends Config<Schema>[ConfigItemID<Schema>]> = (
	this: Item,
	updatedFields: Partial<Item>,
	prevFields: Partial<Item>,
) => Promise<void> | void;

export type Updates<Item extends Config<Schema>[ConfigItemID<Schema>]> =
	Partial<Omit<Item, typeof updatedAtKey> & { [updatedAtSymbol]: number }>;

type AddListener<S extends Schema> = <ItemID extends ConfigItemID<S>>(
	_id: ItemID,
	listener: Listener<Config<S>[ItemID]>,
	immediately?: boolean,
) => void;

type RemoveListener<S extends Schema> = <ItemID extends ConfigItemID<S>>(
	_id: ItemID,
	listener: Listener<Config<S>[ItemID]>,
) => void;

export type Config<S extends Schema> = {
	[ItemID in ConfigItemID<S>]: Readonly<
		S[ItemID] & {
			[updatedAtKey]: number;
		}
	>;
} & {
	addListener: AddListener<S>;
	on: AddListener<S>;

	removeListener: RemoveListener<S>;
	off: RemoveListener<S>;

	update<ItemID extends ConfigItemID<S>>(
		_id: ItemID,
		updates: Updates<Config<S>[ItemID]>,
	): Promise<Config<S>[ItemID]>;
};
