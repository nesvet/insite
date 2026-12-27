import type { WSServerClient } from "insite-ws/server";
import type {
	IncomingTransferListener,
	IncomingTransferListenerOptions,
	OutgoingTransferProps,
	TransferTypes,
} from "../types";
import type { IncomingTransfer, IncomingTransport } from "./incoming";
import type { OutgoingTransfer } from "./outgoing";

export type NodeTransferTypes = TransferTypes;

type Transfer<Client extends WSServerClient> = {
	transfer: <
		T extends OutgoingTransfer<Client>,
		Types extends NodeTransferTypes,
	>(
		wssc: Client,
		kind: string,
		props: OutgoingTransferProps<Client, T, Types>,
	) => T;
};

export type WithTransfer<W, Client extends WSServerClient> = Transfer<Client> &
	W;

export type WithOptionalTransfer<W, Client extends WSServerClient> = Partial<
	Transfer<Client>
> &
	W;

type OnTransfer<Client extends WSServerClient> = {
	onTransfer: <T extends IncomingTransfer<Client>>(
		kind: string,
		listener: IncomingTransferListener<Client, T>,
		options?: IncomingTransferListenerOptions,
	) => IncomingTransport<Client>;
	onceTransfer: <T extends IncomingTransfer<Client>>(
		kind: string,
		listener: IncomingTransferListener<Client, T>,
		listenerOptions?: Omit<IncomingTransferListenerOptions, "once">,
	) => IncomingTransport<Client>;
};

export type WithOnTransfer<
	W,
	Client extends WSServerClient,
> = OnTransfer<Client> & W;

export type WithOptionalOnTransfer<W, Client extends WSServerClient> = Partial<
	OnTransfer<Client>
> &
	W;
