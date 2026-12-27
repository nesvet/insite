// biome-ignore-all lint/suspicious/noExplicitAny: the options of any app fit here, whatever its schema of abilities

import type { AnyProp, ExtendsOrOmit } from "@nesvet/n";
import type { AbilitiesSchema } from "insite-common";
import type { Config, Schema as ConfigSchema } from "insite-config";
import type {
	CookieMiddlewareOptions,
	Options as CookieSetterOptions,
} from "insite-cookie/server";
import type { Options as DBOptions } from "insite-db";
import type {
	GenericMiddleware,
	Options as HTTPServerOptions,
	StaticMiddlewareOptions,
	TemplateMiddlewareOptions,
} from "insite-http";
import type {
	WithPublish,
	WithPublishCollection,
} from "insite-subscriptions-server/ws";
import type { Options as UsersOptions } from "insite-users-server";
import type {
	UsersServerWithActualProps as USWAP,
	Options as UsersServerOptions,
	WSSCWithUser,
} from "insite-users-server-ws";
import type {
	WSServer,
	WSServerClient,
	Options as WSServerOptions,
} from "insite-ws/server";
import type {
	IncomingTransportOptions,
	WithOnTransfer,
	WithTransfer,
} from "insite-ws-transfers";

type Db = DBOptions;
type WSSSubscriptions = true;
type WSSIncomingTransport = IncomingTransportOptions | true;
type WSSOutgoingTransport = true;
type Wss<Schema extends AbilitiesSchema> = WSServerOptions<
	WSSCWithUser<Schema>
> & {
	subscriptions?: WSSSubscriptions | null;
	incomingTransport?: WSSIncomingTransport | null;
	outgoingTransport?: WSSOutgoingTransport | null;
};
type UsersServer<Schema extends AbilitiesSchema> = Omit<
	UsersServerOptions<Schema>,
	"collections" | "incomingTransport" | "users" | "wss"
>;
type Users<Schema extends AbilitiesSchema> = UsersOptions<Schema> & {
	server?: UsersServer<Schema>;
};
type Cookie<Schema extends AbilitiesSchema> = Omit<
	CookieSetterOptions<Schema>,
	"usersServer"
> & {
	middleware?: CookieMiddlewareOptions;
};
type Http =
	| (HTTPServerOptions & {
			static?: StaticMiddlewareOptions | null;
			template?: TemplateMiddlewareOptions | null;
			middlewares?: (GenericMiddleware | false | null | undefined)[];
	  })
	| true;

export type Options<Schema extends AbilitiesSchema> = {
	db?: Db;
	config?: ConfigSchema | null;
	ssl?: {
		cert: string;
		key: string;
	};
	port?: number | string;
	wss?: Wss<Schema>;
	users?: Users<Schema>;
	cookie?: Cookie<Schema> | null;
	http?: Http;

	/** Is server public */
	public?: boolean;

	/**
	 * Open the port as the last step of `init`. With `false` it stays closed until `listen()` is called:
	 * an app calls it after its own publications and request listeners are registered
	 * @default true
	 */
	listen?: boolean;
};

type OptionsWithDB = AnyProp & { db: Db };
type OptionsWithConfig = OptionsWithDB & { config: ConfigSchema };
type OptionsWithWSS = AnyProp & { wss: Wss<any> };
type OptionsWithWSSSubscriptionHandler = AnyProp & {
	wss: AnyProp & { subscriptions?: WSSSubscriptions };
};
type OptionsWithWSSIncomingTransport = (
	| (OptionsWithUsers & {
			wss: AnyProp & { incomingTransport?: WSSIncomingTransport };
	  })
	| { wss: AnyProp & { incomingTransport: WSSIncomingTransport } }
) &
	AnyProp;
type OptionsWithWSSOutgoingTransport = AnyProp & {
	wss: AnyProp & { outgoingTransport: WSSOutgoingTransport };
};
type OptionsWithUsers = AnyProp & OptionsWithDB & { users: Users<any> };
type OptionsWithUsersServer = OptionsWithDB &
	OptionsWithUsers &
	OptionsWithWSSSubscriptionHandler;
type OptionsWithHTTP = AnyProp & { http: Http };
type OptionsWithCookie = OptionsWithHTTP &
	OptionsWithUsersServer & { cookie?: Cookie<any> };

export type OmitRedundant<I, O> = ExtendsOrOmit<
	O,
	OptionsWithDB,
	"collections" | "db" | "mongoClient",
	ExtendsOrOmit<
		O,
		OptionsWithConfig,
		"config",
		ExtendsOrOmit<
			O,
			OptionsWithWSS,
			"wss",
			ExtendsOrOmit<
				O,
				OptionsWithWSSSubscriptionHandler,
				"subscriptionHandler",
				ExtendsOrOmit<
					O,
					OptionsWithWSSIncomingTransport,
					"incomingTransport",
					ExtendsOrOmit<
						O,
						OptionsWithWSSOutgoingTransport,
						"outgoingTransport",
						ExtendsOrOmit<
							O,
							OptionsWithUsers,
							"users",
							ExtendsOrOmit<
								O,
								OptionsWithUsersServer,
								"usersServer",
								ExtendsOrOmit<
									O,
									OptionsWithHTTP,
									"http",
									ExtendsOrOmit<O, OptionsWithCookie, "cookie", I>
								>
							>
						>
					>
				>
			>
		>
	>
>;

export type ServerConfig<O extends Options<any>> = Config<
	O["config"] extends ConfigSchema ? O["config"] : never
>;

type OptionalPublish<
	O,
	Schema extends AbilitiesSchema,
	W,
> = O extends OptionsWithWSSSubscriptionHandler
	? O extends OptionsWithDB
		? WithPublishCollection<W, Schema>
		: WithPublish<W, Schema>
	: W;

type OptionalTransfer<
	O,
	Client extends WSServerClient,
	W,
> = O extends OptionsWithWSSOutgoingTransport ? WithTransfer<W, Client> : W;

type OptionalOnTransfer<
	O,
	Client extends WSServerClient,
	W,
> = O extends OptionsWithWSSIncomingTransport ? WithOnTransfer<W, Client> : W;

export type WSServerWithActualProps<
	Schema extends AbilitiesSchema,
	O,
	Client extends WSServerClient = WSSCWithUser<Schema>,
> = OptionalPublish<
	O,
	Schema,
	OptionalTransfer<O, Client, OptionalOnTransfer<O, Client, WSServer<Client>>>
>;

export type UsersServerWithActualProps<
	Schema extends AbilitiesSchema,
	O extends Options<Schema>,
> = USWAP<
	Schema,
	O extends OptionsWithUsersServer
		? (O["public"] extends boolean
				? {
						public: O["public"];
					}
				: object) &
				O["users"]["server"] & {
					wss: WSServerWithActualProps<Schema, O>;
					users: Omit<O["users"], "server">;
				}
		: never
>;
