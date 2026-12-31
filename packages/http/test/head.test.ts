import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import {
	HTTPServer,
	type RequestHandler,
	StaticMiddleware,
	TemplateMiddleware,
} from "../src";
import { getLogged, listen, openServer, useServers } from "./serve";

/* HEAD tells what GET would answer, without the body: robots and those who check that a site is up ask so */

useServers();

const directory = mkdtempSync(join(tmpdir(), "insite-head-"));

for (const name of ["preloaded.js", "read.js", "photo.png"])
	writeFileSync(join(directory, name), "content of a file\n".repeat(100));

afterAll(() => rm(directory, { recursive: true }));

const failure = new Error("no database");

const handlers: Record<string, RequestHandler> = {
	"/text": (_, response) => response.text("tea"),
	"/json": (_, response) => response.json({ tea: "green" }),
	"/url-encoded": (_, response) => response.urlEncoded({ tea: "green" }),
	"/stream": (_, response) =>
		response.stream(Readable.from(["tea"]), { "X-Tea": "green" }, 206),
	"/give": (_, response) => response.give("tea", { "X-Tea": "green" }, 203),
	"/written": (_, response) => {
		response.writeHead(200, { "X-Tea": "green" });
		response.write("te");
		response.end("a");
	},
	"/forbidden": (_, response) => response.forbidden(),
	"/fail": () => {
		throw failure;
	},
	"/passed": (_request, _response, next) => next(),
};

const serve = () =>
	listen(
		new HTTPServer({ server: openServer() }, [
			handlers,
			{ "/only-post": { POST: (_, response) => response.text("tea") } },
			new StaticMiddleware({ src: directory, preloaded: ["preloaded.js"] }),
			new TemplateMiddleware({ path: /^\/$/, title: "Shop" }),
		]),
	);

/** The status and the headers, but for the time and for how the body is cut */
function parse(answer: string) {
	const [head, ...rest] = answer.split("\r\n\r\n");
	const [status, ...headers] = head.split("\r\n");

	return {
		status,
		headers: headers
			.filter((line) => !/^(?:date|transfer-encoding):/i.test(line))
			.sort(),
		body: rest.join("\r\n\r\n"),
	};
}

for (const [path, status] of [
	["/text", 200],
	["/json", 200],
	["/url-encoded", 200],
	["/stream", 206],
	["/give", 203],
	["/written", 200],
	["/forbidden", 403],
	["/fail", 500],
	["/passed", 404],
	["/only-post", 404],
	["/nothing-here", 404],
	["/", 200],
	["/preloaded.js", 200],
	["/read.js", 200],
	["/photo.png", 200],
	["/missing.js", 404],
] as const)
	for (const encoding of ["identity", "br"])
		test(`HEAD ${path} for ${encoding}: ${status} and the headers of GET, without the body`, async () => {
			const { send } = await serve();
			const [head, get] = await Promise.all(
				["HEAD", "GET"].map(async (method) =>
					parse(
						await send(
							`${method} ${path} HTTP/1.1\r\nHost: shop.example\r\nConnection: close\r\nAccept-Encoding: ${encoding}\r\n\r\n`,
						),
					),
				),
			);

			expect(get.status).toStartWith(`HTTP/1.1 ${status} `);
			expect(get.body).not.toBe("");
			expect(head).toEqual({ ...get, body: "" });
		});

test("the next request of the connection is answered after HEAD", async () => {
	const { send } = await serve();
	const answer = await send(
		...["/text", "/read.js", "/stream", "/"].map(
			(path) => `HEAD ${path} HTTP/1.1\r\nHost: shop.example\r\n\r\n`,
		),
		"GET /text HTTP/1.1\r\nHost: shop.example\r\nConnection: close\r\n\r\n",
	);

	expect(answer.match(/HTTP\/1\.1 \d+/g)).toEqual([
		"HTTP/1.1 200",
		"HTTP/1.1 200",
		"HTTP/1.1 206",
		"HTTP/1.1 200",
		"HTTP/1.1 200",
	]);
	expect(answer).toEndWith("\r\n\r\ntea");
});

test("a stream without an end is closed at once, and one that cannot be opened does not end the process", async () => {
	const endless = new Readable({
		read() {
			setTimeout(() => this.push("tea"), 1);
		},
	});
	const { request } = await listen(
		new HTTPServer({ server: openServer() }, [
			{
				"/endless": (_, response) => response.stream(endless),
				"/broken": (_, response) =>
					response.stream(
						new Readable({
							construct: (callback) => void setTimeout(callback, 5, failure),
							read() {
								this.push(null);
							},
						}),
					),
			},
		]),
	);

	expect((await request("/endless", { method: "HEAD" })).status).toBe(200);
	expect(endless.destroyed).toBe(true);

	expect((await request("/broken", { method: "HEAD" })).status).toBe(200);
	await sleep(20);
	expect(getLogged()).toEqual([failure]);
});
