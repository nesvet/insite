import fs from "node:fs";
import path from "node:path";
import type { Readable } from "node:stream";
import {
	brotliPreloadSync,
	chooseEncoding,
	type Encoding,
	getCompressionStreamByEncoding,
	gzipPreloadSync,
} from "../../compression";
import { ClassMiddleware } from "../../Middleware";
import type { Handler } from "../../types";
import { defaultExtensions } from "./extensions";
import { defaultPreloaded } from "./preloaded";
import type { Extension, Options } from "./types";

const { INSITE_STATIC_ROOT = "" } = process.env;

const nullExtension: Extension[1] = {
	mimeType: "application/octet-stream",
};

/** Only a text is kept compressed too */
type PreloadedBody = Partial<Record<Encoding, Buffer>> & { plain: Buffer };

/** What the file system says of the file. Nothing when there is none, or when no file can have such a name */
function getStats(fileName: string) {
	try {
		return fs.statSync(fileName, { throwIfNoEntry: false });
	} catch (error) {
		const { code = "" } = error as NodeJS.ErrnoException;

		if (["ERR_INVALID_ARG_VALUE", "ENAMETOOLONG"].includes(code))
			return undefined;

		throw error;
	}
}

/** Weak: the same file goes out in more than one encoding */
const getETag = ({ mtimeMs, size }: fs.Stats) =>
	`W/"${size.toString(16)}-${Math.floor(mtimeMs).toString(16)}"`;

const escapeRegExp = (source: string) =>
	source.replaceAll(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`);

function isNotModified(ifNoneMatch: string | undefined, eTag: string) {
	if (!ifNoneMatch) return false;

	return ifNoneMatch.split(",").some((value) => {
		const candidate = value.trim();

		return (
			candidate === "*" ||
			candidate.replace(/^W\//, "") === eTag.replace(/^W\//, "")
		);
	});
}

export class StaticMiddleware extends ClassMiddleware {
	constructor({
		src = "public",
		root = INSITE_STATIC_ROOT,
		path: _path,
		extensions = defaultExtensions,
		resolved,
		restricted,
		preloaded = "default",
	}: Options = {}) {
		super();

		if (!path.isAbsolute(src)) {
			const [, entryPoint] = process.argv;
			src = path.resolve(
				fs.statSync(entryPoint).isDirectory()
					? entryPoint
					: path.dirname(entryPoint),
				src,
			);
		}

		this.#src = src;
		this.#root = path.join("/", root, "/");

		if (extensions)
			for (const extension of extensions)
				if (extension) this.#addExtension(...extension);

		if (resolved)
			for (const resolvee of resolved) if (resolvee) this.#resolve(...resolvee);

		if (restricted)
			for (const fileName of restricted) if (fileName) this.#restrict(fileName);

		if (preloaded) {
			if (preloaded === "default") preloaded = defaultPreloaded;

			for (const fileName of preloaded) if (fileName) this.#preload(fileName);
		}

		this.listeners = {
			GET: [
				[
					_path ??
						new RegExp(
							String.raw`^${escapeRegExp(this.#root)}(\w[^\/]*/)*[^\/]+\.[^\/]`,
						),
					this.#handler,
				],
			],
		};
	}

	priority = -900;

	#src;
	#root;

	#extensions = new Map<string, Extension[1]>();

	#resolved = new Map<string, string>();

	#restricted = new Set();

	/** With the tag of what was read: the file may change after the start, and what is served does not */
	#preloaded = new Map<string, { eTag: string; body: PreloadedBody }>();

	#getExtensionBy(fileName: string) {
		return (
			this.#extensions.get(path.extname(fileName).slice(1).toLowerCase()) ??
			nullExtension
		);
	}

	#addExtension(name: string, extension: Extension[1]) {
		this.#extensions.set(name.toLowerCase(), extension);
	}

	#resolve(url: string, fileName: string) {
		this.#resolved.set(
			url,
			path.isAbsolute(fileName) ? fileName : path.join(this.#src, fileName),
		);
	}

	#restrict(fileName: string) {
		this.#restricted.add(path.join(this.#src, fileName));
	}

	#preload(name: string) {
		const fileName = this.#resolved.get(name) ?? path.join(this.#src, name);

		try {
			const { isText } = this.#getExtensionBy(fileName);
			const eTag = getETag(fs.statSync(fileName));
			const fileData = fs.readFileSync(fileName);
			this.#preloaded.set(fileName, {
				eTag,
				body: isText
					? {
							br: brotliPreloadSync(fileData),
							gzip: gzipPreloadSync(fileData),
							plain: fileData,
						}
					: { plain: fileData },
			});
		} catch (error) {
			console.warn(
				`⚠️  inSite Static Server: Unable to preload ${fileName}`,
				"\n",
				error,
			);
		}
	}

	#handler: Handler = (request, response) => {
		let relativeKey: string;

		try {
			relativeKey = decodeURI(request.path);
		} catch {
			return response.notFound();
		}

		if (relativeKey.startsWith(this.#root))
			relativeKey = relativeKey.slice(this.#root.length);

		const resolvedFileName = this.#resolved.get(relativeKey);
		let fileName: string;

		if (resolvedFileName) fileName = resolvedFileName;
		else {
			fileName = path.resolve(this.#src, path.normalize(relativeKey));
			const srcPrefix = this.#src.endsWith(path.sep)
				? this.#src
				: `${this.#src}${path.sep}`;

			if (fileName !== this.#src && !fileName.startsWith(srcPrefix))
				return response.notFound();
		}

		if (this.#restricted.has(fileName)) return response.notFound();

		const stats = getStats(fileName);

		if (!stats?.isFile()) return response.notFound();

		const { mimeType, isText } = this.#getExtensionBy(fileName);
		const contentEncoding = isText ? chooseEncoding(request) : null;

		const preloaded = this.#preloaded.get(fileName);
		const eTag = preloaded?.eTag ?? getETag(stats);
		const cacheHeaders = {
			/* Keep the file, but ask each time whether it is still the same: its name does not change with its content */
			"Cache-Control": "no-cache",
			ETag: eTag,
			...(isText && { Vary: "Accept-Encoding" }),
		};

		if (isNotModified(request.headers["if-none-match"], eTag))
			return response.writeHead(304, cacheHeaders).end();

		response.writeHead(200, {
			"Content-Type": mimeType + (isText ? "; charset=utf-8" : ""),
			...(contentEncoding && { "Content-Encoding": contentEncoding }),
			...cacheHeaders,
		});

		if (request.method === "HEAD") return response.end();

		if (preloaded) {
			const { body } = preloaded;

			return response.end(body[contentEncoding ?? "plain"]);
		}

		return new Promise<boolean | undefined>((resolve) => {
			let settled = false;
			const fail = () => {
				if (settled) return;

				settled = true;
				response.destroy();
				resolve(false);
			};
			const fileStream = fs.createReadStream(fileName).on("error", fail);
			let stream: Readable = fileStream;

			if (contentEncoding)
				stream = fileStream
					.pipe(getCompressionStreamByEncoding(contentEncoding))
					.on("error", fail);

			stream.on("end", () => {
				if (!settled) resolve(undefined);
			});

			stream.pipe(response);
		});
	};
}
