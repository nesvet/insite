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
};

export type RequestListener<Client extends WSServerClient> = (
	wscc: Client,
	...args: any[]
) => any;

export type CompatibleListener = () => void;
