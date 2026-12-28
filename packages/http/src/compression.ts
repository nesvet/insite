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

export function brotliPreloadSync(data: InputType) {
	return zlib.brotliCompressSync(data, brotliPreloadOptions);
}

export function gzipPreloadSync(data: InputType) {
	return zlib.gzipSync(data, gzipPreloadOptions);
}

export function getCompressionStreamByEncoding(contentEncoding: "br" | "gzip") {
	return contentEncoding === "br"
		? zlib.createBrotliCompress(brotliRuntimeOptions)
		: zlib.createGzip(gzipRuntimeOptions);
}

export function handleRequestCompressed(
	request: Request,
	response: Response,
	headers: OutgoingHttpHeaders,
	data: InputType,
) {
	const isBrotliAccepted = /\bbr\b/.test(
		request.headers["accept-encoding"] as string,
	);
	headers["Content-Encoding"] = isBrotliAccepted ? "br" : "gzip";
	response
		.writeHead(200, headers)
		.end(
			isBrotliAccepted
				? zlib.brotliCompressSync(data, brotliRuntimeOptions)
				: zlib.gzipSync(data, gzipRuntimeOptions),
		);
}
