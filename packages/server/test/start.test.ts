import { beforeEach, expect, spyOn, test } from "bun:test";
import { once } from "node:events";
import { createServer } from "node:http";
import { type AddressInfo, connect } from "node:net";
import {
	type Collections,
	MongoClient,
	type WatchedCollection,
} from "insite-db";
import {
	type AbilitiesSchema,
	type HTTPServer,
	InSite,
	type Options,
	type WSServer,
} from "../src";

/* A client comes back the moment the port opens. Let in before the sessions are read, it is anonymous until the page is reloaded. Let in before the publications of the app are registered, it gets no data */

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

const close = ({ wss, http }: { wss?: WSServer; http?: HTTPServer }) =>
	(wss ?? http)?.server.close();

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

const WAYS_TO_LISTEN: Record<
	string,
	(port: number) => Pick<Options<AbilitiesSchema>, "http" | "port" | "wss">
> = {
	"a shared port": (port) => ({ port, wss: {}, http: true }),
	"a port of the socket alone": (port) => ({ wss: { port } }),
	"a port of HTTP alone": (port) => ({ http: { port } }),
};

for (const [way, makeOptions] of Object.entries(WAYS_TO_LISTEN)) {
	test(`${way} is open when the server is ready`, async () => {
		const port = await findFreePort();
		const inSite = await new InSite(makeOptions(port)).whenReady();

		try {
			expect(await isOpen(port)).toBe(true);
		} finally {
			close(inSite);
		}
	});

	test(`${way} stays closed until the app asks, if it chose so`, async () => {
		const port = await findFreePort();
		const inSite = await new InSite({
			...makeOptions(port),
			listen: false,
		}).whenReady();

		expect(await isOpen(port)).toBe(false);

		await inSite.listen();

		try {
			expect(await isOpen(port)).toBe(true);
		} finally {
			close(inSite);
		}
	});

	test(`${way} that is taken is an error of the start`, async () => {
		const port = await findFreePort();
		const occupant = createServer().listen(port);
		await once(occupant, "listening");
		spyOn(console, "error").mockImplementation(() => undefined);

		try {
			const inSite = await new InSite({
				...makeOptions(port),
				listen: false,
			}).whenReady();

			await expect(inSite.listen()).rejects.toMatchObject({
				code: "EADDRINUSE",
			});
			await expect(InSite.init(makeOptions(port))).rejects.toMatchObject({
				code: "EADDRINUSE",
			});
		} finally {
			occupant.close();
		}
	});
}

/** An app that awaits a promise which never settles neither works nor stops */
test("a start without a database fails for the one who awaits it", async () => {
	spyOn(MongoClient.prototype, "connect").mockRejectedValue(
		new Error("no database"),
	);

	await expect(
		InSite.init({ db: { url: "mongodb://127.0.0.1:1", name: "test" } }),
	).rejects.toThrow("no database");
});

test("a start whose users cannot be read fails for the one who awaits it", async () => {
	const { onConnect } = makeDatabase();

	await expect(
		InSite.init({
			db: {
				url: "mongodb://127.0.0.1:1",
				name: "test",
				onConnect: async (collections: Collections) => {
					await onConnect(collections);
					spyOn(collections, "ensure").mockRejectedValue(
						new Error("no collection"),
					);
				},
			},
			users: { abilities: [] },
		}),
	).rejects.toThrow("no collection");
});

test("the first client gets the data of a publication registered before `listen()`", async () => {
	const port = await findFreePort();
	const inSite = await InSite.init({ port, wss: {}, listen: false });

	inSite.wss.publish("greeting", { fetch: () => "hello" });

	await inSite.listen();

	const socket = new WebSocket(`ws://127.0.0.1:${port}/`);

	try {
		await once(socket, "open");

		const answered = once(socket, "message");
		socket.send(JSON.stringify(["s-s", "object", "greeting", 0, [], true]));
		const [{ data }] = await answered;

		expect(JSON.parse(data)).toEqual(["s-c", 0, "hello"]);
	} finally {
		socket.terminate();
		inSite.wss.server.close();
	}
});
