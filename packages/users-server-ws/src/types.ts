import type { AnyProp, ExtendsOrOmit } from "@nesvet/n";
import type { AbilitiesSchema } from "insite-common";
import type { Collections } from "insite-db";
import type { Users, Options as UsersOptions } from "insite-users-server";
import type { WSServer } from "insite-ws/server";
import type {
	IncomingTransport,
	WithOptionalOnTransfer,
} from "insite-ws-transfers/node";
import type { LoginLimitOptions } from "./LoginLimit";
import type {
	OrgsExtendedPublicationOptions,
	OrgsPublicationOptions,
	RolesPublicationOptions,
	UserPublicationOptions,
	UsersExtendedPublicationOptions,
	UsersPublicationOptions,
} from "./publications";
import type { UsersServer } from "./UsersServer";
import type { WSSCWithUser } from "./WSSCWithUser";

export type Options<Schema extends AbilitiesSchema> = {
	wss: WithOptionalOnTransfer<
		WSServer<WSSCWithUser<Schema>>,
		WSSCWithUser<Schema>
	>;
	collections?: Collections;

	/** Is server public  */
	public?: boolean;

	users: Users<Schema> | UsersOptions<Schema>;
	publication?: UsersPublicationOptions;
	extendedPublication?: UsersExtendedPublicationOptions;
	userPublication?: UserPublicationOptions;
	roles?: {
		publication?: RolesPublicationOptions;
	};
	orgs?: {
		publication?: OrgsPublicationOptions;
		extendedPublication?: OrgsExtendedPublicationOptions;
	};
	incomingTransport?: IncomingTransport<WSSCWithUser<Schema>>;

	/** How many wrong passwords one address of the network may try */
	loginLimit?: LoginLimitOptions;
};

type OptionsWithoutPublicOnly = AnyProp & { public?: false };

export type OmitRedundant<Instance, O> = ExtendsOrOmit<
	O,
	OptionsWithoutPublicOnly,
	| "abilitiesPublication"
	| "orgsExtendedPublication"
	| "orgsPublication"
	| "rolesPublication"
	| "sessionsPublication"
	| "usersExtendedPublication"
	| "usersPublication",
	Instance
>;

export type UsersServerWithActualProps<
	Schema extends AbilitiesSchema,
	O extends Options<Schema>,
> = OmitRedundant<UsersServer<Schema>, O>;
