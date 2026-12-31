import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { rm, utimes, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { StaticServer } from "../src";
import { defaultExtensions } from "../src/middlewares/Static/extensions";
import { openServer } from "./serve";

/* A browser keeps a static file and asks whether it is still the same, so a new release is seen at once */

const content = "the first release\n".repeat(100);

const directory = mkdtempSync(join(tmpdir(), "insite-static-"));

const servers: StaticServer[] = [];

let consoleInfo: ReturnType<typeof spyOn>;

beforeAll(() => {
	consoleInfo = spyOn(console, "info").mockImplementation(() => undefined);
});

afterAll(async () => {
	for (const { server } of servers) {
		server.closeAllConnections();
		server.close();
	}

	consoleInfo.mockRestore();
	await rm(directory, { recursive: true });
});

/** Starts a server over the directory and returns a function that requests a file of it */
async function serve(preloaded: string[] | null) {
	const staticServer = new StaticServer(
		{ src: directory, preloaded },
		{ server: openServer() },
	);

	const { server } = staticServer;

	servers.push(staticServer);

	if (!server.listening)
		await new Promise((resolve) => void server.once("listening", resolve));

	const { port } = server.address() as AddressInfo;

	return (name: string, headers: Record<string, string> = {}) =>
		fetch(`http://127.0.0.1:${port}/${name}`, { headers });
}

/** The tag of the answer: a request without one would prove nothing */
function getTag(response: Response) {
	const tag = response.headers.get("etag");

	if (!tag) throw new Error("The answer has no ETag");

	return tag;
}

test("the kinds of files are found", () => {
	expect(defaultExtensions.map(([extension]) => extension)).toContain("js");
});

test.each(defaultExtensions)(
	".%s goes out with the type the rest of the world gives it",
	(extension, { mimeType }) => {
		/* Bun has a table of its own */
		expect(Bun.file(`file.${extension}`).type.split(";")[0]).toBe(mimeType);
	},
);

for (const isPreloaded of [true, false])
	for (const [extension, { mimeType }] of defaultExtensions)
		for (const encoding of ["br", "gzip"])
			test(`${isPreloaded ? "a preloaded" : "a"} .${extension} for a browser that takes ${encoding}: the whole file once, then 304`, async () => {
				const name = `${isPreloaded}-${encoding}.${extension}`;

				await writeFile(join(directory, name), content);

				const request = await serve(isPreloaded ? [name] : null);
				const first = await request(name, { "Accept-Encoding": encoding });

				expect(first.status).toBe(200);
				expect(first.headers.get("content-type")).toStartWith(mimeType);
				expect(first.headers.get("cache-control")).toBe("no-cache");
				expect(await first.text()).toBe(content);

				const second = await request(name, {
					"Accept-Encoding": encoding,
					"If-None-Match": getTag(first),
				});

				expect(second.status).toBe(304);
				expect(second.headers.get("etag")).toBe(getTag(first));
				expect(second.headers.get("cache-control")).toBe("no-cache");
				expect(await second.text()).toBe("");
			});

test("a compressed file names the header its encoding depends on, a picture does not", async () => {
	await writeFile(join(directory, "vary.js"), content);
	await writeFile(join(directory, "vary.png"), content);

	const request = await serve(null);

	expect((await request("vary.js")).headers.get("vary")).toBe(
		"Accept-Encoding",
	);
	expect((await request("vary.png")).headers.get("vary")).toBeNull();
});

test("a file of the same size written later is sent again", async () => {
	const path = join(directory, "changed.js");

	await writeFile(path, "first");
	await utimes(path, new Date(1_000_000), new Date(1_000_000));

	const request = await serve(null);
	const tag = getTag(await request("changed.js"));

	await writeFile(path, "after");

	const response = await request("changed.js", { "If-None-Match": tag });

	expect(response.status).toBe(200);
	expect(await response.text()).toBe("after");
	expect(getTag(response)).not.toBe(tag);
});

test("a preloaded file written after the start: the tag stays with the content that is served", async () => {
	const path = join(directory, "kept.js");

	await writeFile(path, "first");
	await utimes(path, new Date(1_000_000), new Date(1_000_000));

	const request = await serve(["kept.js"]);
	const tag = getTag(await request("kept.js"));

	await writeFile(path, "after");

	const response = await request("kept.js");

	expect(await response.text()).toBe("first");
	expect(getTag(response)).toBe(tag);

	const restarted = await serve(["kept.js"]);
	const afterRestart = await restarted("kept.js", { "If-None-Match": tag });

	expect(afterRestart.status).toBe(200);
	expect(await afterRestart.text()).toBe("after");
});

test("If-None-Match: the tag is found in a list, without its weak mark and by *, and no other passes", async () => {
	await writeFile(join(directory, "match.js"), content);

	const request = await serve(null);
	const tag = getTag(await request("match.js"));

	for (const [value, status] of [
		[`"other", ${tag}`, 304],
		[tag.replace("W/", ""), 304],
		["*", 304],
		['"other"', 200],
		["", 200],
	] as const)
		expect([
			value,
			(await request("match.js", { "If-None-Match": value })).status,
		]).toEqual([value, status]);
});

test("a directory and a file that is not there: 404 without a tag", async () => {
	await Bun.write(join(directory, "folder.js/inside.js"), content);

	const request = await serve(null);

	for (const name of ["folder.js", "missing.js"]) {
		const response = await request(name);

		expect(response.status).toBe(404);
		expect(response.headers.get("etag")).toBeNull();
	}
});

test("the type of a file does not depend on the case of its name, and an unknown one is just bytes", async () => {
	await writeFile(join(directory, "PHOTO.PNG"), content);
	await writeFile(join(directory, "index.js.map"), content);
	await writeFile(join(directory, "archive.tea"), content);

	const request = await serve(null);

	for (const [name, type] of [
		["PHOTO.PNG", "image/png"],
		["index.js.map", "application/json; charset=utf-8"],
		["archive.tea", "application/octet-stream"],
	] as const)
		expect((await request(name)).headers.get("content-type")).toBe(type);
});

test("a name no file can have: 404 and nothing for the log", async () => {
	const consoleError = spyOn(console, "error").mockImplementation(
		() => undefined,
	);

	try {
		const request = await serve(null);

		for (const name of [
			"a%00.js",
			`${"a".repeat(300)}.js`,
			`${"a/".repeat(5000)}a.js`,
			"%FF.js",
		])
			expect((await request(name)).status).toBe(404);

		expect(consoleError).not.toHaveBeenCalled();
	} finally {
		consoleError.mockRestore();
	}
});

test("the signs in `root` stand for themselves", async () => {
	await writeFile(join(directory, "rooted.js"), content);

	const staticServer = new StaticServer(
		{ src: directory, root: "/c++.v1", preloaded: null },
		{ server: openServer() },
	);
	const { server } = staticServer;

	servers.push(staticServer);

	if (!server.listening)
		await new Promise((resolve) => void server.once("listening", resolve));

	const { port } = server.address() as AddressInfo;
	const getStatus = async (path: string) =>
		(await fetch(`http://127.0.0.1:${port}${path}`)).status;

	expect(await getStatus("/c++.v1/rooted.js")).toBe(200);
	expect(await getStatus("/cc-v1/rooted.js")).toBe(404);
});
