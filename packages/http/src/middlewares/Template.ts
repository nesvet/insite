import { isEmpty } from "@nesvet/n";
import { handleRequestCompressed } from "../compression";
import { ClassMiddleware } from "../Middleware";
import type { Request } from "../Request";
import type { Handler } from "../types";

const { INSITE_STATIC_ROOT = "", INSITE_TITLE } = process.env;

const envGlobals: Record<string, unknown> = {};
for (const key in process.env)
	if (key.startsWith("INSITE_CLIENT_"))
		envGlobals[key.replace(/INSITE_CLIENT_/, "").toLowerCase()] =
			process.env[key];

const headers = { "Content-Type": "text/html; charset=utf-8" };

type HeadLink = {
	rel: string;
	href: string;
	type?: string;
	sizes?: string;
};

type HeadMeta = {
	name?: string;
	property?: string;
	content: string;
};

type Head = {
	links?: HeadLink[];
	meta?: HeadMeta[];
};

/** What a page has of its own */
export type TemplatePage = {
	title?: string;
	head?: Head;
};

type Options = {
	path?: RegExp;
	globals?: Record<string, unknown>;
	title?: string;
	css?: string[] | string;
	rootId?: string;
	lang?: string;
	head?: Head;

	/**
	 * Called for every request the template answers. What it gives is put over `title` and `head` for this answer only,
	 * and without it the page is as the options say
	 */
	getPage?: (
		request: Request,
	) =>
		| Promise<TemplatePage | null | undefined>
		| TemplatePage
		| null
		| undefined;
};

export type { Options as TemplateMiddlewareOptions };

function escapeAttribute(value: string) {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll('"', "&quot;");
}

function escapeText(value: string) {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;");
}

function resolveHref(href: string) {
	if (href.startsWith("http://") || href.startsWith("https://")) return href;

	if (href.startsWith("/")) return `${INSITE_STATIC_ROOT}${href}`;

	return href;
}

const getMetaKey = ({ name, property }: HeadMeta) => property ?? name;

/** The meta of a page takes the place of the common one of the same name: of two nobody knows which will be read */
function mergeHeads(common: Head, own: Head = {}): Head {
	const ownKeys = new Set(own.meta?.map(getMetaKey));

	return {
		links: [...(common.links ?? []), ...(own.links ?? [])],
		meta: [
			...(common.meta ?? []).filter((item) => !ownKeys.has(getMetaKey(item))),
			...(own.meta ?? []),
		],
	};
}

function renderHead(head: Head) {
	const links = (head.links ?? []).map((link) => {
		const attributes = [
			`rel="${escapeAttribute(link.rel)}"`,
			`href="${escapeAttribute(resolveHref(link.href))}"`,
		];

		if (link.type) attributes.push(`type="${escapeAttribute(link.type)}"`);

		if (link.sizes) attributes.push(`sizes="${escapeAttribute(link.sizes)}"`);

		return `<link ${attributes.join(" ")}>`;
	});

	const meta = (head.meta ?? []).map((item) => {
		const attributes: string[] = [];

		if (item.name) attributes.push(`name="${escapeAttribute(item.name)}"`);

		if (item.property)
			attributes.push(`property="${escapeAttribute(item.property)}"`);

		attributes.push(`content="${escapeAttribute(item.content)}"`);

		return `<meta ${attributes.join(" ")} />`;
	});

	return [...links, ...meta].join("");
}

export class TemplateMiddleware extends ClassMiddleware {
	constructor({
		path = /.*/,
		globals = {},
		title = INSITE_TITLE ?? "inSite",
		css = [],
		rootId = "root",
		lang = "en",
		head = {},
		getPage,
	}: Options = {}) {
		super();

		this.listeners = {
			GET: [[path, this.#handler]],
		};

		const allGlobals = { ...globals, ...envGlobals };
		const staticRoot = escapeAttribute(INSITE_STATIC_ROOT);
		const cssFiles = Array.isArray(css) ? css : [css];

		const start =
			"<!DOCTYPE html>" +
			`<html lang="${escapeAttribute(lang)}">` +
			"<head>" +
			'<meta charset="utf-8" />' +
			'<meta name="viewport" content="minimum-scale=1, initial-scale=1, width=device-width" />';
		const end =
			`${cssFiles.map((fileName) => `<link rel="stylesheet" href="${staticRoot}/${escapeAttribute(fileName)}" />`).join("")}` +
			`${isEmpty(allGlobals) ? "" : `<script>globalThis.__insite=${JSON.stringify(allGlobals).replaceAll("<", String.raw`\u003c`)};</script>`}` +
			`<script type="text/javascript" src="${staticRoot}/index.js" defer></script>` +
			"</head>" +
			"<body>" +
			`<div id="${escapeAttribute(rootId)}">` +
			"</div>" +
			"</body>" +
			"</html>";

		this.#getPage = getPage;
		this.#render = (page = {}) =>
			start +
			`<title>${escapeText(page.title ?? title)}</title>` +
			`<link rel="icon" type="image/x-icon" href="${staticRoot}/favicon.ico">` +
			renderHead(mergeHeads(head, page.head)) +
			end;
		this.#html = this.#render();
	}

	priority = -1000;

	#getPage;
	#render: (page?: TemplatePage) => string;
	#html;

	#handler: Handler = async (request, response) => {
		const page = await this.#getPage?.(request);

		handleRequestCompressed(
			request,
			response,
			headers,
			page ? this.#render(page) : this.#html,
		);
	};
}
