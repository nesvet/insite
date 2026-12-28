// biome-ignore-all lint/style/noNonNullAssertion: `init` is a field of this class, and `collections` come with the options that have no ready `users`

import type { Err } from "@nesvet/n";
import type { AbilitiesSchema } from "insite-common";
import { type Session, type User, Users } from "insite-users-server";
import { setupHandlers } from "./handlers";
import { LoginLimit } from "./LoginLimit";
import {
	AbilitiesPublication,
	OrgsExtendedPublication,
	OrgsPublication,
	RolesPublication,
	SessionsPublication,
	UserPublication,
	UsersExtendedPublication,
	UsersPublication,
} from "./publications";
import type { OmitRedundant, Options } from "./types";
import type { WSSCWithUser } from "./WSSCWithUser";

export class UsersServer<Schema extends AbilitiesSchema> {
	constructor(options: Options<Schema>) {
		this.#initPromise = this.init!(options);
	}

	#userWsMap = new WeakMap<User<Schema>, Set<WSSCWithUser<Schema>>>();
	#sessionsWsMap = new WeakMap<Session<Schema>, Set<WSSCWithUser<Schema>>>();

	#loginLimit!: LoginLimit;

	wss!: Options<Schema>["wss"];
	users!: Users<Schema>;
	incomingTransport!: Options<Schema>["incomingTransport"];

	abilitiesPublication!: AbilitiesPublication<Schema>;
	rolesPublication!: RolesPublication<Schema>;
	usersPublication!: UsersPublication<Schema>;
	usersExtendedPublication!: UsersExtendedPublication<Schema>;
	userPublication!: UserPublication<Schema>;
	orgsPublication!: OrgsPublication<Schema>;
	orgsExtendedPublication!: OrgsExtendedPublication<Schema>;
	sessionsPublication!: SessionsPublication<Schema>;

	init? = async (options: Options<Schema>) => {
		const {
			wss,
			collections,
			users,
			public: isPublic,
			publication: publicationOptions,
			extendedPublication: extendedPublicationOptions,
			userPublication: userPublicationOptions,
			roles: rolesOptions = {},
			orgs: orgsOptions = {},
			incomingTransport,
			loginLimit,
		} = options;

		const { publication: rolesPublicationOptions } = rolesOptions;

		const {
			publication: orgsPublicationOptions,
			extendedPublication: orgsExtendedPublicationOptions,
		} = orgsOptions;

		this.wss = wss;
		this.users =
			users instanceof Users ? users : await Users.init(collections!, users);
		this.incomingTransport = incomingTransport;
		this.#loginLimit = new LoginLimit(loginLimit);

		for (const user of this.users.values()) this.#handleUserCreate(user);

		if (!isPublic) {
			this.abilitiesPublication = new AbilitiesPublication<Schema>(
				this.users.abilities,
			);
			this.rolesPublication = new RolesPublication<Schema>(
				this.users.roles,
				rolesPublicationOptions,
			);
			this.usersPublication = new UsersPublication<Schema>(
				this.users,
				publicationOptions,
			);
			this.usersExtendedPublication = new UsersExtendedPublication<Schema>(
				this.users,
				extendedPublicationOptions,
			);
			this.orgsPublication = new OrgsPublication<Schema>(
				this.users.orgs,
				orgsPublicationOptions,
			);
			this.orgsExtendedPublication = new OrgsExtendedPublication<Schema>(
				this.users.orgs,
				orgsExtendedPublicationOptions,
			);
			this.sessionsPublication = new SessionsPublication<Schema>(
				this.users.sessions,
			);

			this.users.on("user-is-online", this.#handleUserIsOnline);

			setupHandlers<Schema>(this);
		}

		this.userPublication = new UserPublication<Schema>(this.users, {
			public: isPublic,
			...userPublicationOptions,
		});

		this.users.on("user-create", this.#handleUserCreate);
		this.users.on("session-delete", this.#handleSessionDelete);
		this.users.on("user-permissions-change", this.#handleUserPermissionsChange);

		this.wss.onRequest("login", this.#handleClientRequestLogin);
		this.wss.onRequest("logout", this.#handleClientRequestLogout);
		this.wss.on("client-close", this.#handleClientClosed);

		return this;
	};

	#initPromise;

	whenReady() {
		return this.#initPromise;
	}

	#makeSessionProps({
		userAgent,
		remoteAddress,
		sessionProps,
	}: WSSCWithUser<Schema>) {
		return {
			userAgent,
			remoteAddress,
			...sessionProps,
			isOnline: true,
		};
	}

	setSession(
		wssc: WSSCWithUser<Schema>,
		sessionOrId: Session<Schema> | string | null | undefined,
		shouldProlong?: boolean,
	) {
		const session =
			typeof sessionOrId === "string"
				? this.users.sessions.get(sessionOrId)
				: (sessionOrId ?? undefined);

		if (wssc.session !== session) {
			if (wssc.session) this.#sessionsWsMap.get(wssc.session)?.delete(wssc);

			if (session && !wssc.isRejected) {
				wssc.session = session;
				wssc.user = session.user;
				wssc.lastUserId = session.user._id;

				this.#userWsMap.get(session.user)?.add(wssc);

				const sockets =
					this.#sessionsWsMap.get(session) ?? new Set<WSSCWithUser<Schema>>();
				sockets.add(wssc);
				this.#sessionsWsMap.set(session, sockets);

				if (shouldProlong) void session.prolong(this.#makeSessionProps(wssc));
			} else {
				const { user } = wssc;

				delete wssc.session;
				delete wssc.user;

				if (user) this.#userWsMap.get(user)?.delete(wssc);
			}

			this.wss.emit("client-session", wssc, shouldProlong);
		}
	}

	#handleUserCreate = (user: User<Schema>) =>
		this.#userWsMap.set(user, new Set<WSSCWithUser<Schema>>());

	#handleUserIsOnline = ({ _id, isOnline }: User<Schema>) => {
		const updates = { _id, isOnline };

		for (const usersSubscription of this.usersPublication.subscriptions) {
			const [wssc] = usersSubscription.args;
			if (wssc.user && wssc.user._id !== _id)
				usersSubscription.handler([["u" /* update */, updates, true]]);
		}
	};

	#handleSessionDelete = (session: Session<Schema>) => {
		const sockets = this.#sessionsWsMap.get(session);

		if (sockets) for (const wssc of sockets) this.setSession(wssc, null);
	};

	#handleUserPermissionsChange = (user: User<Schema>) => {
		const webSockets = this.#userWsMap.get(user);

		if (webSockets)
			this.wss.emit("should-renew-subscriptions", [...webSockets]);
	};

	#handleClientRequestLogin = async (
		wssc: WSSCWithUser<Schema>,
		email: string,
		password: string,
	) => {
		if (!wssc.isRejected) {
			const takeBack = this.#loginLimit.take(wssc.remoteAddress, email);

			const session = await this.users
				.login(email, password, this.#makeSessionProps(wssc))
				.catch((error: Partial<Err>) => {
					if (error.tag !== "incorrectpassword") takeBack();

					throw error;
				});

			takeBack();

			if (session) this.setSession(wssc, session);
		}
	};

	#handleClientRequestLogout = async (wssc: WSSCWithUser<Schema>) => {
		if (wssc.session) {
			await this.users.logout(wssc.session);

			this.setSession(wssc, null);
		}
	};

	#handleClientClosed = async (wssc: WSSCWithUser<Schema>) => {
		await wssc.session?.offline();
		this.setSession(wssc, null);
	};

	static init<
		InitSchema extends AbilitiesSchema,
		InitOptions extends Options<InitSchema>,
		InitUsersServer extends UsersServer<InitSchema>,
	>(
		options: InitOptions,
	): Promise<OmitRedundant<InitUsersServer, InitOptions>> {
		const usersServer = new UsersServer(options) as InitUsersServer;

		return usersServer.whenReady();
	}
}
