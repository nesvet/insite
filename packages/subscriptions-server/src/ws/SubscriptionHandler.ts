// biome-ignore-all lint/suspicious/noExplicitAny: the types of the arguments and of the documents are known to the app only

import type { AbilitiesSchema } from "insite-common";
import type { Document } from "insite-db";
import type { Session, User } from "insite-users-server";
import type { WSSCWithUser, WSServer } from "insite-ws/server";
import { publications } from "../Publication";
import { CollectionMapPublication } from "./CollectionMapPublication";
import { CollectionMapSubscriptionHandle } from "./CollectionMapSubscriptionHandle";
import { Publication } from "./Publication";
import { SubscriptionHandle } from "./SubscriptionHandle";
import { Subscriptions } from "./Subscriptions";
import {
	type CollectionMapPublicationArgs,
	isCollectionMapPublicationArgs,
	isPublicationCollectionMap,
	type PublicationArgs,
	type WSSubscriptionArgs,
} from "./types";

const TYPES = ["object", "map"] as const;

export class SubscriptionHandler<Schema extends AbilitiesSchema> {
	constructor(wss: WSServer, withCollections?: boolean) {
		wss.on("client-connect", this.#handleClientConnect);
		wss.on("client-session", this.#handleClientSession);
		wss.on(
			"client-message:s-s" /* subscription subscribe */,
			this.#handleClientSubscribe,
		);
		wss.on(
			"client-message:s-u" /* subscription unsubscribe */,
			this.#handleClientUnsubscribe,
		);
		wss.on("client-close", this.#handleClientClose);

		wss.on("should-renew-subscriptions", this.renewSubscriptionsFor);

		Object.assign(
			wss,
			withCollections
				? {
						publish<RestArgs extends any[], D extends Document>(
							...args:
								| CollectionMapPublicationArgs<
										Schema,
										D,
										RestArgs,
										User<Schema>,
										Session<Schema>
								  >
								| PublicationArgs<
										Schema,
										RestArgs,
										User<Schema>,
										Session<Schema>
								  >
						) {
							return isCollectionMapPublicationArgs(args)
								? new CollectionMapPublication<
										Schema,
										D,
										RestArgs,
										User<Schema>,
										Session<Schema>
									>(...args)
								: new Publication<
										Schema,
										RestArgs,
										User<Schema>,
										Session<Schema>
									>(...args);
						},
					}
				: {
						publish<RestArgs extends any[]>(
							...args: PublicationArgs<
								Schema,
								RestArgs,
								User<Schema>,
								Session<Schema>
							>
						) {
							return new Publication<
								Schema,
								RestArgs,
								User<Schema>,
								Session<Schema>
							>(...args);
						},
					},
		);
	}

	#wsSubscriptionMap = new WeakMap<
		WSSCWithUser<Schema, User<Schema>, Session<Schema>>,
		Subscriptions<Schema>
	>();

	renewSubscriptionsFor = (
		webSockets: WSSCWithUser<Schema, User<Schema>, Session<Schema>>[],
	) => {
		for (const wssc of webSockets)
			void this.#wsSubscriptionMap.get(wssc)?.renew();
	};

	#handleClientConnect = (
		wssc: WSSCWithUser<Schema, User<Schema>, Session<Schema>>,
	) => this.#wsSubscriptionMap.set(wssc, new Subscriptions());

	#handleClientSession = (
		wssc: WSSCWithUser<Schema, User<Schema>, Session<Schema>>,
	) => this.#wsSubscriptionMap.get(wssc)?.renew();

	#handleClientSubscribe = (
		wssc: WSSCWithUser<Schema, User<Schema>, Session<Schema>>,
		subscriptionType: (typeof TYPES)[number],
		publicationName: string,
		i: number | string,
		restArgs: unknown[],
		immediately?: boolean,
	) => {
		if (TYPES.includes(subscriptionType)) {
			const publication = publications.get(publicationName) as
				| CollectionMapPublication<
						Schema,
						Document,
						unknown[],
						User<Schema>,
						Session<Schema>
				  >
				| Publication<Schema, unknown[], User<Schema>, Session<Schema>>
				| undefined;

			if (publication?.type === subscriptionType) {
				const subscriptionHandleArgs = [
					publicationName,
					[wssc, ...restArgs] as WSSubscriptionArgs<
						Schema,
						unknown[],
						User<Schema>,
						Session<Schema>
					>,
					(data: unknown) =>
						wssc.sendMessage("s-c" /* subscription changed */, i, data),
					immediately,
				] as const;

				this.#wsSubscriptionMap
					.get(wssc)
					?.subscribe(
						i,
						isPublicationCollectionMap(publication)
							? new CollectionMapSubscriptionHandle<
									Schema,
									Document,
									unknown[],
									User<Schema>,
									Session<Schema>
								>(...subscriptionHandleArgs)
							: new SubscriptionHandle<
									Schema,
									unknown[],
									User<Schema>,
									Session<Schema>
								>(...subscriptionHandleArgs),
					);
			} else if (process.env.NODE_ENV === "development")
				console.error(
					"Unknown publication",
					publicationName,
					`of type "${subscriptionType}"`,
				);
		}
	};

	#handleClientUnsubscribe = (
		wssc: WSSCWithUser<Schema, User<Schema>, Session<Schema>>,
		i: number | string,
	) => this.#wsSubscriptionMap.get(wssc)?.cancel(i);

	#handleClientClose = (
		wssc: WSSCWithUser<Schema, User<Schema>, Session<Schema>>,
	) => {
		const subscriptions = this.#wsSubscriptionMap.get(wssc);

		if (!subscriptions) return;

		for (const subscription of subscriptions.values()) subscription.cancel();

		this.#wsSubscriptionMap.delete(wssc);
	};
}
