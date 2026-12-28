// biome-ignore-all lint/suspicious/noExplicitAny: the arguments of a message are known to the app only

import type { ServerOptions } from "ws";
import type { WSServerClient } from "./WSServerClient";

export type Options<Client extends WSServerClient> = Omit<
	ServerOptions<typeof WSServerClient>,
	"port"
> & {
	/**
	 * Icon for console logs
	 * @default "🔌"
	 */
	icon?: string;

	/**
	 * Name
	 * @default "WS"
	 */
	name?: string;

	ssl?: {
		cert: Buffer | string;
		key: Buffer | string;
	};
	port?: number | string;
	WebSocket?: typeof WSServerClient & {
		new (...args: any[]): Client;
	};
	quiet?: boolean;

	/**
	 * The header in which the proxy in front of the server writes the address of the client, such as `x-forwarded-for`.
	 * Without it `remoteAddress` comes from any of the known headers, and a client can send those itself
	 */
	remoteAddressHeader?: string;
};

export type RequestListener<Client extends WSServerClient> = (
	wscc: Client,
	...args: any[]
) => any;

export type CompatibleListener = () => void;
