import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import type { AddressInfo } from "node:net";
import {
	HTTPServer,
	TemplateMiddleware,
	type TemplateMiddlewareOptions,
} from "../src";
import { openServer } from "./serve";

/* The page the browser starts from: one for all addresses, but for what `getPage` says of an address */

const options = {
	title: "Shop",
	head: {
		links: [{ rel: "manifest", href: "/manifest.webmanifest" }],
		meta: [
			{ name: "description", content: "All there is" },
			{ property: "og:title", content: "Shop" },
			{ property: "og:type", content: "website" },
		],
	},
} satisfies TemplateMiddlewareOptions;

const servers: HTTPServer[] = [];

let consoleError: ReturnType<typeof spyOn>;
let consoleInfo: ReturnType<typeof spyOn>;

beforeEach(() => {
	consoleError = spyOn(console, "error").mockImplementation(() => undefined);
	consoleInfo = spyOn(console, "info").mockImplementation(() => undefined);
});

afterEach(() => {
	consoleError.mockRestore();
	consoleInfo.mockRestore();

	for (const { server } of servers.splice(0)) {
		server.closeAllConnections();
		server.close();
	}
});

/** Starts a server with the template and returns a function that reads a page as a messenger does, without running it */
async function serve(getPage?: TemplateMiddlewareOptions["getPage"]) {
	const httpServer = new HTTPServer({ server: openServer() }, [
		{ "/known": (_, response) => response.text("known") },
		new TemplateMiddleware({ ...options, getPage }),
	]);
	const { server } = httpServer;

	servers.push(httpServer);

	if (!server.listening)
		await new Promise((resolve) => void server.once("listening", resolve));

	const { port } = server.address() as AddressInfo;

	return async (address: string) => {
		const response = await fetch(`http://127.0.0.1:${port}${address}`);
		const titles: string[] = [];
		const meta: [string | null, string | null][] = [];
		const links: (string | null)[] = [];
		const html = await response.text();

		new HTMLRewriter()
			.on("title", { text: ({ text }) => void (text && titles.push(text)) })
			.on("meta[content]", {
				element: (element) =>
					void meta.push([
						element.getAttribute("property") ?? element.getAttribute("name"),
						element.getAttribute("content"),
					]),
			})
			.on("link", {
				element: (element) => void links.push(element.getAttribute("rel")),
			})
			.transform(html);

		return {
			status: response.status,
			html,
			title: titles.join(""),
			links,
			/* That of the viewport is of the template itself */
			meta: meta.filter(([name]) => name !== "viewport"),
		};
	};
}

const commonMeta = [
	["description", "All there is"],
	["og:title", "Shop"],
	["og:type", "website"],
];

test("without `getPage` every address has the page of the options", async () => {
	const read = await serve();
	const page = await read("/");

	expect(page).toMatchObject({
		status: 200,
		title: "Shop",
		links: ["icon", "manifest"],
		meta: commonMeta,
	});
	expect((await read("/tea?size=big")).html).toBe(page.html);
});

test("what `getPage` gives takes the place of the common, and the rest stays", async () => {
	const read = await serve(({ path, query }) => ({
		title: `${path} ${query.size}`,
		head: {
			links: [{ rel: "canonical", href: "https://shop.example/tea" }],
			meta: [
				{ property: "og:title", content: "Tea" },
				{ name: "description", content: "Green" },
			],
		},
	}));

	expect(await read("/tea?size=big")).toMatchObject({
		status: 200,
		title: "/tea big",
		links: ["icon", "manifest", "canonical"],
		meta: [
			["og:type", "website"],
			["og:title", "Tea"],
			["description", "Green"],
		],
	});
});

test("a page with a title alone keeps the common head", async () => {
	const read = await serve(() => Promise.resolve({ title: "Tea" }));

	expect(await read("/tea")).toMatchObject({
		title: "Tea",
		meta: commonMeta,
	});
});

test("a page with nothing of its own is the common one, also after another", async () => {
	const pages: Record<string, { title: string } | null> = {
		"/tea": { title: "Tea" },
		"/null": null,
	};
	const read = await serve(({ path }) => pages[path]);

	for (const [address, title] of [
		["/null", "Shop"],
		["/tea", "Tea"],
		["/null", "Shop"],
		["/undefined", "Shop"],
	] as const)
		expect([address, (await read(address)).title]).toEqual([address, title]);
});

test("the texts of a page do not become its code", async () => {
	const text = `</title><script>alert("1")</script>`;
	const read = await serve(({ path }) =>
		path === "/tea"
			? {
					title: text,
					head: { meta: [{ property: "og:title", content: text }] },
				}
			: null,
	);
	const countScripts = ({ html }: { html: string }) =>
		html.split("<script").length;
	const { html, meta } = await read("/tea");

	expect(meta).toHaveLength(commonMeta.length);
	expect(html).toContain("alert(");
	expect(countScripts({ html })).toBe(countScripts(await read("/")));
});

test("`getPage` is not asked about what another handler answers", async () => {
	const asked: string[] = [];
	const read = await serve(({ path }) => {
		asked.push(path);

		return null;
	});

	expect((await read("/known")).html).toBe("known");
	await read("/tea");

	expect(asked).toEqual(["/tea"]);
});

test("an error of `getPage` is an error of a handler: 500 and the log", async () => {
	const failure = new Error("no database");
	const read = await serve(() => Promise.reject(failure));

	expect(await read("/tea")).toMatchObject({
		status: 500,
		html: "Internal Server Error",
	});
	expect(consoleError.mock.calls.map((args: unknown[]) => args.at(-1))).toEqual(
		[failure],
	);
});

test("the globals of the options stay as the app wrote them", async () => {
	const { INSITE_CLIENT_SHOP } = process.env;

	expect(INSITE_CLIENT_SHOP).toBeUndefined();

	const globals = Object.freeze({ currency: "GEL" });
	const template = new TemplateMiddleware({ globals });

	expect(template).toBeInstanceOf(TemplateMiddleware);
	expect(globals).toEqual({ currency: "GEL" });
});
