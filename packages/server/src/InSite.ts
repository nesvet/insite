// biome-ignore-all lint/suspicious/noExplicitAny: the options of any app fit here, whatever its schema of abilities

import { StatefulPromise } from "@nesvet/n";
import { type AbilitiesSchema, createServer } from "insite-common/backend";
import { init as initConfig } from "insite-config";
import { CookieMiddleware, CookieSetter } from "insite-cookie/server";
import {
	type Collections,
	connect,
	type DB,
	type MongoClient,
} from "insite-db";
import {
	type ClassMiddleware,
	HTTPServer,
	StaticMiddleware,
	TemplateMiddleware,
} from "insite-http";
import { SubscriptionHandler } from "insite-subscriptions-server/ws";
import { Users } from "insite-users-server";
import { UsersServer, type WSSCWithUser } from "insite-users-server-ws";
import { WSServer } from "insite-ws/server";
import { IncomingTransport, OutgoingTransport } from "insite-ws-transfers/node";
import type {
	OmitRedundant,
	Options,
	ServerConfig,
	UsersServerWithActualProps,
	WSServerWithActualProps,
} from "./types";

export class InSite<
	O extends Options<any>,
	Schema extends AbilitiesSchema = O extends Options<infer A> ? A : never,
> {
	constructor(options?: O) {
		if (options) void this.init(options);
	}

	mongoClient!: MongoClient;
	db!: DB;
	config!: ServerConfig<O>;
	collections!: Collections;
	wss!: WSServerWithActualProps<Schema, O>;
	incomingTransport!: IncomingTransport<WSSCWithUser<Schema>>;
	outgoingTransport!: OutgoingTransport<WSSCWithUser<Schema>>;
	subscriptionHandler!: SubscriptionHandler<Schema>;
	usersServer!: UsersServerWithActualProps<Schema, O>;
	users!: Users<Schema>;
	cookie!: CookieSetter<Schema>;
	http!: HTTPServer;

	#isInited = false;

	protected async init(options: O) {
		if (!this.#isInited) {
			this.#isInited = true;

			const {
				db: dbOptions,
				config: configSchema,
				ssl,
				port,
				wss: wssWithOtherOptions,
				users: usersWithServerOptions,
				cookie: cookieWithMiddlewareOptions,
				http: httpWithMiddlewareOptions,
				public: isPublic,
			} = options;

			if (dbOptions)
				({
					client: this.mongoClient,
					db: this.db,
					collections: this.collections,
				} = await connect(dbOptions));

			if (this.collections && configSchema)
				this.config = (await initConfig(
					this.collections,
					configSchema,
				)) as ServerConfig<O>;

			/* All reading of the database comes before the port opens, and nothing below waits for it. A client let in earlier would stay anonymous, and an HTTP request would get no answer */
			if (usersWithServerOptions && this.collections) {
				const { server: _, ...usersOptions } = usersWithServerOptions;

				this.users = await Users.init(this.collections, usersOptions);
			}

			const server =
				port && (wssWithOtherOptions || httpWithMiddlewareOptions)
					? await createServer(
							{
								...(wssWithOtherOptions &&
									WSServer.makeProps({ ...wssWithOtherOptions, ssl })),
								...(httpWithMiddlewareOptions &&
									HTTPServer.makeProps({
										...(typeof httpWithMiddlewareOptions === "object"
											? httpWithMiddlewareOptions
											: {}),
										ssl,
									})),
							},
							port,
						)
					: undefined;

			if (wssWithOtherOptions) {
				const {
					subscriptions,
					incomingTransport: incomingTransportOptions,
					outgoingTransport,
					...wssOptions
				} = wssWithOtherOptions;

				this.wss = new WSServer<WSSCWithUser<Schema>>({
					server,
					...wssOptions,
				}) as WSServerWithActualProps<Schema, O>;

				if (subscriptions !== null)
					this.subscriptionHandler = new SubscriptionHandler(
						this.wss,
						!!this.collections,
					);

				if (
					incomingTransportOptions !== null &&
					(incomingTransportOptions ||
						(this.collections && usersWithServerOptions))
				)
					this.incomingTransport = new IncomingTransport(
						this.wss,
						!incomingTransportOptions || incomingTransportOptions === true
							? {}
							: incomingTransportOptions,
					);

				if (outgoingTransport)
					this.outgoingTransport = new OutgoingTransport(this.wss);
			}

			if (this.users && this.wss && this.subscriptionHandler)
				this.usersServer = (await UsersServer.init({
					public: isPublic,
					...usersWithServerOptions?.server,
					users: this.users,
					wss: this.wss,
					incomingTransport: this.incomingTransport,
				})) as NonNullable<UsersServerWithActualProps<Schema, O>>;

			if (httpWithMiddlewareOptions) {
				const {
					static: staticMiddlewareOptions = undefined,
					middlewares = undefined,
					template: templateMiddlewareOptions = undefined,
					...httpOptions
				} = typeof httpWithMiddlewareOptions === "object"
					? httpWithMiddlewareOptions
					: {};

				this.http = new HTTPServer(
					{
						server,
						...httpOptions,
					},
					[
						...(middlewares ?? []),
						cookieWithMiddlewareOptions !== null &&
							new CookieMiddleware(
								cookieWithMiddlewareOptions?.middleware ?? {},
							),
						staticMiddlewareOptions !== null &&
							new StaticMiddleware(staticMiddlewareOptions ?? {}),
						templateMiddlewareOptions !== null &&
							new TemplateMiddleware(templateMiddlewareOptions ?? {}),
					].filter(Boolean) as ClassMiddleware[],
				);
			}

			if (
				cookieWithMiddlewareOptions !== null &&
				this.usersServer &&
				this.http
			) {
				const { middleware: _, ...cookieOptions } =
					cookieWithMiddlewareOptions ?? {};

				this.cookie = new CookieSetter<Schema>({
					...cookieOptions,
					usersServer: this.usersServer as UsersServer<Schema>,
				});
			}

			this.#initPromise.resolve(this);
		}
	}

	#initPromise = new StatefulPromise<this>();

	whenReady() {
		return this.#initPromise;
	}

	static init<
		InitOptions extends Options<any>,
		InitInSite extends InSite<InitOptions>,
	>(
		options: InitOptions,
		asPromise?: true,
	): Promise<OmitRedundant<InitInSite, InitOptions>>;
	static init<
		InitOptions extends Options<any>,
		InitInSite extends InSite<InitOptions>,
	>(
		options: InitOptions,
		asPromise: false,
	): OmitRedundant<InitInSite, InitOptions>;
	static init<
		InitOptions extends Options<any>,
		InitInSite extends InSite<InitOptions>,
	>(options: InitOptions, asPromise = true) {
		const inSite = new InSite(options) as InitInSite;

		return asPromise ? inSite.whenReady() : inSite;
	}
}
