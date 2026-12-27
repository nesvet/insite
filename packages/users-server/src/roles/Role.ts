import type { Abilities, AbilitiesSchema } from "insite-common";
import type { Roles } from "./Roles";
import type { RoleDoc } from "./types";

const snapshots = new WeakMap();

export class Role<Schema extends AbilitiesSchema> {
	constructor(roles: Roles<Schema>, roleDoc: RoleDoc) {
		this.#roles = roles;

		this._id = roleDoc._id;
		roles.set(this._id, this);

		void this.update(roleDoc);
	}

	#roles;

	_id;
	ownInvolveIds!: string[];
	ownAbilities!: Abilities<Schema>;
	title = "";
	displayTitle = "";
	_o = 0;

	ownInvolves: Role<Schema>[] = [];
	involves = new Set<Role<Schema>>();
	abilities: Abilities<Schema> = {};
	inheritedAbilities: Abilities<Schema> = {};

	update({
		_id,
		involves: ownInvolveIds,
		abilities: ownAbilities,
		title,
		...restProps
	}: Partial<RoleDoc>) {
		Object.assign(this, restProps);

		if (ownInvolveIds) this.ownInvolveIds = ownInvolveIds;

		if (ownAbilities)
			this.ownAbilities =
				typeof ownAbilities === "object"
					? this.#roles.abilities.adjust(ownAbilities)
					: (ownAbilities as Abilities<Schema>);

		if (title !== undefined) {
			this.title = title;
			this.displayTitle = title || this._id;
		}

		if (ownInvolveIds || ownAbilities) {
			const snapshot = [
				this.ownInvolveIds.join(","),
				JSON.stringify(this.ownAbilities),
			].join("\n");

			if (snapshot !== snapshots.get(this)) {
				snapshots.set(this, snapshot);

				if (this.#roles.users.isInited) this.#roles.update();
			}
		}
	}

	delete() {
		this.#roles.delete(this._id);

		snapshots.delete(this);

		this.#roles.update();
	}
}
