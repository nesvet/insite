import { beforeEach, expect, spyOn, test } from "bun:test";
import { once } from "node:events";
import { createServer } from "node:http";
import { type AddressInfo, connect } from "node:net";
import {
	type Collections,
	MongoClient,
	type WatchedCollection,
} from "insite-db";
import { InSite } from "../src";

/* A client comes back the moment the port opens. Whoever is let in before the sessions are read is anonymous until the page is reloaded */

const documents: Record<string, { _id: string }[]> = {
	users: [
		{
			_id: "user",
			email: "a@b.c",
			name: { first: "A", middle: "", last: "B" },
			roles: ["root"],
			org: null,
			job: "",
			meta: {},
			createdAt: 0,
		} as { _id: string },
	],
	sessions: [
		{ _id: "session", user: "user", meta: {}, createdAt: 0 } as {
			_id: string;
		},
	],
};

/** A database that hands out its sessions only when told to */
function makeDatabase() {
	const asked = Promise.withResolvers<void>();
	const allowed = Promise.withResolvers<void>();

	const ensure = async (name: string) =>
		({
			ensureIndexes: async () => [],
			countDocuments: async () => 1,
			updateOne: async () => ({}),
			updateMany: async () => ({}),
			bulkWrite: async () => ({}),
			insertOne: async () => ({}),
			onChange: () => undefined,
			async *find() {
				if (name === "sessions") {
					asked.resolve();
					await allowed.promise;
				}

				yield* structuredClone(documents[name] ?? []);
			},
		}) as unknown as WatchedCollection<{ _id: string }>;

	return {
		sessionsAsked: asked.promise,
		allowSessions: allowed.resolve,
		onConnect: async (collections: Collections) =>
			void Object.assign(collections, { ensure }),
	};
}

async function findFreePort() {
	const server = createServer().listen(0);
	await once(server, "listening");
	const { port } = server.address() as AddressInfo;
	server.close();
	await once(server, "close");

	return port;
}

async function isOpen(port: number) {
	const socket = connect(port, "127.0.0.1");

	try {
		await once(socket, "connect");

		return true;
	} catch {
		return false;
	} finally {
		socket.destroy();
	}
}

beforeEach(() => {
	spyOn(MongoClient.prototype, "connect").mockImplementation(async function (
		this: MongoClient,
	) {
		return this;
	});
	spyOn(console, "info").mockImplementation(() => undefined);
});

/** Starts a server, checks that nobody is let in while the sessions are being read, and comes in right after */
async function comeIn(
	makeOptions: (port: number) => {
		port?: number;
		wss: { port?: number };
		http?: true;
	},
) {
	const { sessionsAsked, allowSessions, onConnect } = makeDatabase();
	const port = await findFreePort();

	const inSite = new InSite({
		db: { url: "mongodb://127.0.0.1:1", name: "test", onConnect },
		users: { abilities: [] },
		...makeOptions(port),
	});

	await sessionsAsked;

	expect(await isOpen(port)).toBe(false);

	allowSessions();

	const { wss } = await inSite.whenReady();
	const connected = once(wss, "client-connect");

	if (!wss.server.listening) await once(wss.server, "listening");

	const socket = new WebSocket(`ws://127.0.0.1:${port}/`, {
		headers: { cookie: "sessionId=session" },
	});

	try {
		const [client] = await connected;

		return client as { user?: { _id: string } };
	} finally {
		socket.terminate();
		wss.server.close();
	}
}

test("the port opens after the sessions are read, and the first client is known by its cookie", async () => {
	const client = await comeIn((port) => ({ port, wss: {}, http: true }));

	expect(client.user?._id).toBe("user");
});

test("a port of the socket alone opens after the sessions are read", async () => {
	const client = await comeIn((port) => ({ wss: { port } }));

	expect(client).toBeDefined();
});
