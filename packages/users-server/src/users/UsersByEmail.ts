import type { AbilitiesSchema } from "insite-common";
import type { User } from "./User";

const keyOf = (email: string) => email.trim().toLowerCase();

/** One mailbox is one user, however its address is typed: `Ann@Example.com` finds the user of `ann@example.com` */
export class UsersByEmail<Schema extends AbilitiesSchema> extends Map<
	string,
	User<Schema>
> {
	override get(email: string) {
		return typeof email === "string" ? super.get(keyOf(email)) : undefined;
	}

	override has(email: string) {
		return this.get(email) !== undefined;
	}

	/** Of two users with one address, which the index of the database allows when only the case differs, the first stays */
	override set(email: string, user: User<Schema>) {
		const holder = this.get(email);

		if (holder && holder !== user)
			console.warn(
				`[insite-users-server] Users ${holder._id} and ${user._id} have the same email in different case. Only the first can log in`,
			);
		else super.set(keyOf(email), user);

		return this;
	}

	/** Forgets the address if it is of this user */
	deleteOf(user: User<Schema>) {
		return this.get(user.email) === user && super.delete(keyOf(user.email));
	}

	override delete(email: string) {
		return super.delete(keyOf(email));
	}
}
