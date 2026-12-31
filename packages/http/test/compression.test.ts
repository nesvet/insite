import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { get, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { StaticServer, TemplateMiddleware } from "../src";
import { openServer } from "./serve";

/* Each client gets what it can read. `fetch` always asks for compression and undoes it, so the requests go without it */

const script = 'console.log("Привет");\n'.repeat(100);

const directory = mkdtempSync(join(tmpdir(), "insite-compression-"));

let consoleInfo: ReturnType<typeof spyOn>;
let staticServer: StaticServer;

beforeAll(async () => {
	consoleInfo = spyOn(console, "info").mockImplementation(() => undefined);

	await Promise.all(
		["preloaded.js", "read.js"].map((name) =>
			writeFile(join(directory, name), script),
		),
	);

	staticServer = new StaticServer(
		{ src: directory, preloaded: ["preloaded.js"] },
		{ server: openServer() },
		[new TemplateMiddleware({ title: "Магазин" })],
	);

	const { server } = staticServer;

	if (!server.listening)
		await new Promise((resolve) => void server.once("listening", resolve));
});

afterAll(async () => {
	staticServer.server.closeAllConnections();
	staticServer.server.close();
	consoleInfo.mockRestore();
	await rm(directory, { recursive: true });
});

async function request(path: string, acceptEncoding: string | undefined) {
	const { port } = staticServer.server.address() as AddressInfo;

	const response = await new Promise<IncomingMessage>((resolve, reject) => {
		get(
			{
				host: "127.0.0.1",
				port,
				path,
				headers: acceptEncoding ? { "Accept-Encoding": acceptEncoding } : {},
			},
			resolve,
		).on("error", reject);
	});

	return { headers: response.headers, body: await buffer(response) };
}

const decoders = {
	br: brotliDecompressSync,
	gzip: gunzipSync,
	none: (body: Buffer) => body,
};

const clients: [
	acceptEncoding: string | undefined,
	encoding: keyof typeof decoders,
][] = [
	[undefined, "none"],
	["identity", "none"],
	["deflate, zstd", "none"],
	["gzip;q=0, br;q=0.0", "none"],
	["gzip", "gzip"],
	["GZIP", "gzip"],
	["br;q=0, gzip", "gzip"],
	["br", "br"],
	["gzip, deflate, br, zstd", "br"],
	["gzip;q=1.0, br;q=0.5", "br"],
];

for (const [path, text] of [
	["/", "<title>Магазин</title>"],
	["/preloaded.js", script],
	["/read.js", script],
] as const)
	test.each(clients)(
		`${path} for a client that accepts %p is encoded as %p`,
		async (acceptEncoding, encoding) => {
			const { headers, body } = await request(path, acceptEncoding);

			expect(headers["content-encoding"] ?? "none").toBe(encoding);
			expect(headers.vary).toBe("Accept-Encoding");
			expect(decoders[encoding](body).toString()).toContain(text);
		},
	);
