// biome-ignore-all lint/suspicious/noExplicitAny: the types of the arguments and of the abilities are known to the app only
// biome-ignore-all lint/style/noNonNullAssertion: the value is there by the order of the calls: the options until `init` ends, the fields in every update

import { randomUUID } from "node:crypto";
import {
	_ids,
	deleteProps,
	Err,
	removeAll,
	StatefulPromise,
	without,
} from "@nesvet/n";
import { hash, verify } from "@node-rs/argon2";
import { EventEmitter } from "eventemitter3";
import type { AbilitiesSchema } from "insite-common";
import {
	type ChangeStreamDocument,
	type CollectionIndexes,
	type Collections,
	newObjectIdString,
	type WatchedCollection,
} from "insite-db";
import { AbilitiesMap } from "../abilities";
import { regexps } from "../lib";
import { Orgs } from "../orgs";
import { Org } from "../orgs/Org";
import { Roles } from "../roles";
import { Sessions } from "../sessions";
import type { Session } from "../sessions/Session";
import type { SessionDoc } from "../sessions/types";
import { Avatars } from "./avatars";
import { basisSchema } from "./schema";
import type { NewUser, Options, UserDoc } from "./types";
import { User } from "./User";
import { UsersByEmail } from "./UsersByEmail";

const indexes: CollectionIndexes = [
	[{ email: 1 }, { unique: true }],
	[{ org: 1 }],
];

let unknownUserPasswordHash: Promise<string> | undefined;

export class Users<Schema extends AbilitiesSchema> extends Map<
	string,
	User<Schema>
> {
	constructor(collections: Collections, options: Options<Schema>) {
		super();

		const eventEmitter = new EventEmitter() as EventEmitter & {
			_events: Record<string, object>;
			_eventsCount: number;
		};
		this.#eventEmitter = eventEmitter;
		this._events = eventEmitter._events;
		this._eventsCount = eventEmitter._eventsCount;
		this.emit = eventEmitter.emit;
		this.on = eventEmitter.on as unknown as (...args: unknown[]) => this;
		this.once = eventEmitter.once;
		this.addListener = eventEmitter.addListener;
		this.off = eventEmitter.off;
		this.removeListener = eventEmitter.removeListener;

		this.collections = collections;

		this.abilities = new AbilitiesMap<Schema>(options.abilities);

		this.#initOptions = options;

		this.init().catch(this.#initPromise.reject);
	}

	#eventEmitter;
	_events;
	_eventsCount;
	emit;

	on(
		event: "user-create" | "user-is-online" | "user-permissions-change",
		callback: (user: User<Schema>) => void,
	): this;
	on(
		event: "session-delete",
		callback: (session: Session<Schema>) => void,
	): this;
	on<T extends string | symbol>(
		event: T,
		callback: (...args: any[]) => void,
		context?: unknown,
	) {
		this.#eventEmitter.on(event, callback, context);

		return this;
	}

	once;
	addListener;
	off;
	removeListener;

	#initOptions?;

	collections;
	abilities;

	collection!: WatchedCollection<UserDoc>;
	roles!: Roles<Schema>;
	sessions!: Sessions<Schema>;
	orgs!: Orgs<Schema>;
	avatars!: Avatars;

	byEmail = new UsersByEmail<Schema>();
	bySessionId = new Map();
	sorted: User<Schema>[] = [];

	isSortRequired = true;

	#isPreinited = false;

	async preinit() {
		if (!this.#isPreinited) {
			this.#isPreinited = true;

			const {
				indexes: customIndexes,
				schema: customSchema,
				initialRoot: initialRootProps,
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

			this.collection = await this.collections.ensure<UserDoc>("users", {
				...collectionOptions,
				schema,
			});

			await this.collection.ensureIndexes([
				...indexes,
				...(customIndexes ?? []),
			]);

			if (!(await this.collection.countDocuments({ roles: "root" })))
				await this.create({
					email: process.env.INSITE_ROOT_EMAIL ?? "insite@root.email",
					password: process.env.INSITE_ROOT_PASSWORD ?? "inSiteRootPassword",
					name: { first: "Root" },
					job: "Root",
					...initialRootProps,
					roles: ["root"],
					org: null,
					meta: {},
				});

			await this.#maintain();

			for await (const userDoc of this.collection.find()) this.load(userDoc);
		}
	}

	async #maintain() {
		await this.collection.updateMany(
			{ meta: { $exists: false } },
			{ $set: { meta: {} } },
		);
	}

	isInited = false;

	protected async init() {
		if (!this.isInited) {
			const {
				roles: rolesOptions,
				orgs: orgsOptions,
				sessions: sessionsOptions,
				avatars: avatarsOptions,
				collection: { quiet } = {},
			} = this.#initOptions!;

			this.roles = new Roles<Schema>(this, {
				...rolesOptions,
				collection: { quiet, ...rolesOptions?.collection },
			});
			this.orgs = new Orgs<Schema>(this, {
				...orgsOptions,
				collection: { quiet, ...orgsOptions?.collection },
			});
			this.sessions = new Sessions<Schema>(this, {
				...sessionsOptions,
				collection: { quiet, ...sessionsOptions?.collection },
			});
			this.avatars = new Avatars(this, {
				...avatarsOptions,
				collection: { quiet, ...avatarsOptions?.collection },
			});

			await this.roles.init();
			await this.orgs.preinit();
			await this.preinit();
			this.orgs.init();
			await this.avatars.init();

			this.update(true);

			this.collection.onChange(this.#handleCollectionChange);

			await this.sessions.init();

			this.#initOptions = undefined;

			this.isInited = true;

			this.#initPromise.resolve(this);
		}
	}

	#handleCollectionChange = (next: ChangeStreamDocument<UserDoc>) => {
		switch (next.operationType) {
			case "insert":
				this.load(next.fullDocument);
				break;

			case "replace":
				void this.get(next.documentKey._id)?.update(next.fullDocument);
				break;

			case "update":
				void this.get(next.documentKey._id)?.update(
					next.updateDescription.updatedFields!,
				);
				break;

			case "delete":
				void this.get(next.documentKey._id)?.delete();
				break;

			default:
			/* No other event of the stream changes one document */
		}
	};

	load(userDoc: UserDoc) {
		// biome-ignore lint/correctness/noUnusedInstantiation: the constructor adds the instance to this map
		new User<Schema>(this, userDoc);
	}

	sort() {
		this.isSortRequired = false;

		this.sorted = [...this.values()].sort((a, b) =>
			a.name.last > b.name.last ? 1 : a.name.last < b.name.last ? -1 : 0,
		);
	}

	update(shouldUpdateRoles?: boolean) {
		if (shouldUpdateRoles) for (const user of this.values()) user.updateRoles();

		for (const user of this.values()) user.updatePermissions();

		if (this.isSortRequired) this.sort();
	}

	#initPromise = new StatefulPromise<this>();

	whenReady() {
		return this.#initPromise;
	}

	async create({
		email,
		password,
		roles,
		name,
		org,
		job,
		...restProps
	}: NewUser) {
		if (this.byEmail.has(email)) throw new Err("User exists", "userexists");

		const _id = newObjectIdString();

		await this.collection.insertOne({
			_id,
			email,
			password: await hash(password),
			roles: this.isInited ? this.roles.cleanUpIds(roles) : roles,
			name: {
				first: name.first ?? "",
				middle: name.middle ?? "",
				last: name.last ?? "",
			},
			org: org ?? null,
			job: job ?? "",
			meta: {},
			...deleteProps(restProps, ["_id"]),
			createdAt: Date.now(),
		});

		return _id;
	}

	async updateUser(
		_id: string,
		updates: Partial<Omit<UserDoc, "_id" | "createdAt">>,
		byUser?: User<Schema>,
	) {
		const user = this.get(_id);

		if (!user) return false;

		if (
			updates.email !== undefined &&
			(this.byEmail.get(updates.email) ?? user) !== user
		)
			throw new Err("User exists", "userexists");

		if (updates.roles)
			updates.roles = user.isRoot
				? ["root"]
				: this.roles.cleanUpIds(
						byUser
							? without(user.ownRoleIds, byUser.slaveRoleIds).concat(
									updates.roles,
								)
							: updates.roles,
					);

		let nextPassword: string | undefined;
		let nextUpdates = updates;

		if (updates.password !== undefined) {
			if (typeof updates.password !== "string" || updates.password === "")
				throw new Err("emptypasswordisnotallowed", "emptypasswordisnotallowed");

			nextPassword = regexps.argon2.test(updates.password)
				? updates.password
				: await hash(updates.password);
			nextUpdates = { ...updates, password: nextPassword };
		}

		const writes: Promise<unknown>[] = [
			this.collection.updateOne({ _id }, { $set: nextUpdates }),
		];

		if (
			nextPassword !== undefined &&
			nextPassword !== (user as { password?: string }).password
		)
			writes.push(this.sessions.collection.deleteMany({ user: _id }));

		await Promise.all(writes);

		return true;
	}

	/** Whether this is the password of the user. `false` for an unknown user too */
	async verifyPassword(_id: string, password: string) {
		const user = this.get(_id) as { password?: string } | undefined;

		return !!user?.password && (await verify(user.password, password));
	}

	/** Ends every session of the user, except `keepSessionId`: the one in which the password is changed */
	async changePassword(
		_id: string,
		newPassword: string,
		{ keepSessionId }: { keepSessionId?: string } = {},
	) {
		if (!this.has(_id)) throw new Err("usernotfound", "usernotfound");

		if (!newPassword)
			throw new Err("emptypasswordisnotallowed", "emptypasswordisnotallowed");

		const password = await hash(newPassword);

		await Promise.all([
			this.collection.updateOne({ _id }, { $set: { password } }),
			this.sessions.collection.deleteMany({
				user: _id,
				...(keepSessionId !== undefined && { _id: { $ne: keepSessionId } }),
			}),
		]);
	}

	async login(
		email: string,
		password: string,
		sessionProps: Partial<SessionDoc>,
	) {
		const user = this.byEmail.get(email);
		const passwordHash = (user as { password?: string } | undefined)?.password;

		/* An unknown email takes as long as a known one and gets the same answer: neither tells who has an account */
		unknownUserPasswordHash ??= hash(randomUUID());

		const isCorrect =
			typeof password === "string" &&
			(await verify(passwordHash || (await unknownUserPasswordHash), password));

		if (!user || !passwordHash || !isCorrect)
			throw new Err("incorrectpassword", "incorrectpassword");

		if (!user.abilities.login)
			throw new Err("userisnotabletologin", "userisnotabletologin");

		return this.sessions.create(user, sessionProps);
	}

	logout(session: Session<Schema>) {
		session.delete();

		return this.sessions.collection.deleteOne({ _id: session._id });
	}

	#sortUsersAndOrgs(
		a: Org<Schema> | User<Schema>,
		b: Org<Schema> | User<Schema>,
	) {
		return a instanceof User && b instanceof User
			? a.name.last && b.name.last
				? a.name.last > b.name.last
					? 1
					: a.name.last < b.name.last
						? -1
						: 0
				: !a.name.last && !b.name.last
					? a.displayLabel > b.displayLabel
						? 1
						: a.displayLabel < b.displayLabel
							? -1
							: 0
					: a.name.last
						? -1
						: 1
			: a instanceof Org && b instanceof Org
				? a.title > b.title
					? 1
					: a.title < b.title
						? -1
						: 0
				: a instanceof Org
					? -1
					: 1;
	}

	sortIds(ids: string[]) {
		return _ids(
			(
				ids
					.map((_id) => this.get(_id) || this.orgs.get(_id))
					.filter(Boolean) as (Org<Schema> | User<Schema>)[]
			).sort(this.#sortUsersAndOrgs),
		);
	}

	replaceMap = new Map<string, string>();

	replaceHandlers = new Set<
		(fromId: string, toId: string | null) => Promise<void> | void
	>();

	async replace(fromId: string) {
		const toId = this.replaceMap.get(fromId) ?? null;
		if (toId) this.replaceMap.delete(fromId);

		for (const handler of this.replaceHandlers) await handler(fromId, toId);
	}

	async deleteUser(_id: string) {
		const { deletedCount } = await this.collection.deleteOne({ _id });

		return Boolean(deletedCount);
	}

	static init<InitSchema extends AbilitiesSchema>(
		collections: Collections,
		options: Options<InitSchema>,
	) {
		const users = new Users(collections, options);

		return users.whenReady();
	}
}
