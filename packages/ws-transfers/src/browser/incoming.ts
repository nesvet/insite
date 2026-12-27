import type { WS } from "insite-ws/client";
import type { WSServerClient } from "insite-ws/server";
import { IncomingTransfer } from "../IncomingTransfer";
import { IncomingTransport } from "../IncomingTransport";
import type { IncomingTransferTypes } from "../types";
import type { BrowserTransferTypes } from "./types";

export type { IncomingTransportOptions } from "../types";

class BrowserIncomingTransfer<
	Socket extends WS | WSServerClient = WS,
> extends IncomingTransfer<Socket> {
	static types: IncomingTransferTypes<
		BrowserIncomingTransfer<WS>,
		BrowserTransferTypes
	> = {
		file: {
			setup() {
				if (this.collect) this.data = "";
			},

			collect(chunk) {
				this.data += chunk as string;
			},

			done() {
				if (this.collect && this.encoding === "utf8")
					this.data = atob(this.data as string);
			},
		},

		...IncomingTransfer.types,
	};
}

class BrowserIncomingTransport<
	Socket extends WS = WS,
> extends IncomingTransport<
	Socket,
	BrowserIncomingTransfer<Socket>,
	BrowserTransferTypes
> {
	// biome-ignore lint/style/useNamingConvention: it holds a class
	static Transfer = BrowserIncomingTransfer;
}

export {
	BrowserIncomingTransfer as IncomingTransfer,
	BrowserIncomingTransport as IncomingTransport,
};
