import type { WS } from "insite-ws/client";
import type { WSServer, WSServerClient } from "insite-ws/server";
import { headers } from "./common";
import { OutgoingTransfer } from "./OutgoingTransfer";
import type {
	OutgoingTransferHandles,
	OutgoingTransferProps,
	TransferTypes,
} from "./types";

type ConfirmArgs = [id: string, confirmResponse: string];
type ProgressArgs = [id: string, progress: number];
type CompletedArgs = [id: string];
type ErrorArgs = [id: string, errorMessage: string];

export class OutgoingTransport<
	Socket extends WS | WSServerClient,
	T extends OutgoingTransfer<Socket>,
	Types extends TransferTypes = TransferTypes,
> {
	constructor(ws: WS | WSServer<Exclude<Socket, WS>>) {
		if (ws.isWebSocketServer) {
			ws.on(
				`client-message:${headers.confirm}`,
				(wssc: Exclude<Socket, WS>, ...args: ConfirmArgs) =>
					this.#handleConfirm(wssc, ...args),
			);
			ws.on(
				`client-message:${headers.progress}`,
				(wssc: Exclude<Socket, WS>, ...args: ProgressArgs) =>
					this.#handleProgress(wssc, ...args),
			);
			ws.on(
				`client-message:${headers.completed}`,
				(wssc: Exclude<Socket, WS>, ...args: CompletedArgs) =>
					this.#handleCompleted(wssc, ...args),
			);
			ws.on(
				`client-message:${headers.error}`,
				(wssc: Exclude<Socket, WS>, ...args: ErrorArgs) =>
					this.#handleError(wssc, ...args),
			);

			Object.assign(ws, {
				transfer: (
					wssc: Exclude<Socket, WS>,
					kind: string,
					props: OutgoingTransferProps<Socket, T, Types>,
				) => this.transfer(wssc, kind, props),
			});
		} else {
			ws.on(`message:${headers.confirm}`, (...args: ConfirmArgs) =>
				this.#handleConfirm(ws as Socket, ...args),
			);
			ws.on(`message:${headers.progress}`, (...args: ProgressArgs) =>
				this.#handleProgress(ws as Socket, ...args),
			);
			ws.on(`message:${headers.completed}`, (...args: CompletedArgs) =>
				this.#handleCompleted(ws as Socket, ...args),
			);
			ws.on(`message:${headers.error}`, (...args: ErrorArgs) =>
				this.#handleError(ws as Socket, ...args),
			);

			Object.assign(ws, {
				transfer: (
					kind: string,
					props: OutgoingTransferProps<Socket, T, Types>,
				) => this.transfer(ws as Socket, kind, props),
			});
		}
	}

	#transfers = new Map<string, T>();

	#transferHandles: OutgoingTransferHandles = {
		delete: (id: string) => this.#transfers.delete(id),
	};

	transfer(
		ws: Socket,
		kind: string,
		props: OutgoingTransferProps<Socket, T, Types>,
	) {
		const { Transfer } = this.constructor as typeof OutgoingTransport;

		const transfer = new Transfer(ws, kind, props, this.#transferHandles);

		this.#transfers.set(transfer.id, transfer as T);

		return transfer;
	}

	async #handleConfirm(ws: Socket, id: string, confirmResponse: string) {
		const transfer = this.#transfers.get(id);

		if (!transfer || transfer.ws !== ws) return;

		await transfer.handleConfirm(confirmResponse);
	}

	#handleProgress(ws: Socket, id: string, progress: number) {
		const transfer = this.#transfers.get(id);

		if (!transfer || transfer.ws !== ws) return;

		transfer.handleProgress(progress);
	}

	async #handleCompleted(ws: Socket, id: string) {
		const transfer = this.#transfers.get(id);

		if (!transfer || transfer.ws !== ws) return;

		await transfer.handleCompleted();
	}

	#handleError(ws: Socket, id: string, errorMessage: string) {
		const transfer = this.#transfers.get(id);

		if (!transfer || transfer.ws !== ws) return;

		transfer.throw(errorMessage);
	}

	// biome-ignore lint/style/useNamingConvention: it holds a class
	static Transfer = OutgoingTransfer;
}
