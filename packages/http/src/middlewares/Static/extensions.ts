import type { Extension } from "./types";

/** A text goes out in UTF-8, and compressed */
const texts = {
	js: "text/javascript",
	mjs: "text/javascript",
	css: "text/css",
	html: "text/html",
	txt: "text/plain",
	json: "application/json",
	map: "application/json",
	webmanifest: "application/manifest+json",
	xml: "application/xml",
	svg: "image/svg+xml",
};

const binaries = {
	ico: "image/x-icon",
	png: "image/png",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	gif: "image/gif",
	webp: "image/webp",
	avif: "image/avif",
	woff: "font/woff",
	woff2: "font/woff2",
	ttf: "font/ttf",
	otf: "font/otf",
	mp3: "audio/mpeg",
	mp4: "video/mp4",
	webm: "video/webm",
	pdf: "application/pdf",
	wasm: "application/wasm",
};

export const defaultExtensions: Extension[] = [
	...Object.entries(texts).map(
		([name, mimeType]): Extension => [name, { isText: true, mimeType }],
	),
	...Object.entries(binaries).map(
		([name, mimeType]): Extension => [name, { mimeType }],
	),
];
