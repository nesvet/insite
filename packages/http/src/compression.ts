import type { OutgoingHttpHeaders } from "node:http";
import zlib, { type InputType } from "node:zlib";
import type { Request } from "./Request";
import type { Response } from "./Response";

const brotliPreloadOptions = {
	params: {
		[zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
		/* The server waits for it at the start. 11 takes 30 times longer than 9 and saves a tenth of the size */
		[zlib.constants.BROTLI_PARAM_QUALITY]: 9,
	},
};

const brotliRuntimeOptions = {
	params: {
		[zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
		[zlib.constants.BROTLI_PARAM_QUALITY]: 4,
	},
};

const gzipPreloadOptions = {
	level: 9,
};

const gzipRuntimeOptions = {
	level: 3,
};

/* The better one first */
const encodings = ["br", "gzip"] as const;

export type Encoding = (typeof encodings)[number];

/** What the client can read, by its `Accept-Encoding`. `null` when it asks for neither: then the text goes out as it is */
export function chooseEncoding({ headers }: Request): Encoding | null {
	const accepted = new Set(
		(headers["accept-encoding"] ?? "")
			.toLowerCase()
			.split(",")
			.map((item) => item.split(";").map((part) => part.trim()))
			.filter(([, quality = ""]) => !/^q=0(?:\.0*)?$/.test(quality))
			.map(([name]) => name),
	);

	return encodings.find((encoding) => accepted.has(encoding)) ?? null;
}

export function brotliPreloadSync(data: InputType) {
	return zlib.brotliCompressSync(data, brotliPreloadOptions);
}

export function gzipPreloadSync(data: InputType) {
	return zlib.gzipSync(data, gzipPreloadOptions);
}

export function getCompressionStreamByEncoding(contentEncoding: Encoding) {
	return contentEncoding === "br"
		? zlib.createBrotliCompress(brotliRuntimeOptions)
		: zlib.createGzip(gzipRuntimeOptions);
}

export function handleRequestCompressed(
	request: Request,
	response: Response,
	headers: OutgoingHttpHeaders,
	data: string,
) {
	const encoding = chooseEncoding(request);

	response
		.writeHead(200, {
			...headers,
			...(encoding && { "Content-Encoding": encoding }),
			Vary: "Accept-Encoding",
		})
		.end(
			encoding === "br"
				? zlib.brotliCompressSync(data, brotliRuntimeOptions)
				: encoding === "gzip"
					? zlib.gzipSync(data, gzipRuntimeOptions)
					: data,
		);
}
