import { readFileSync } from "node:fs";

type Ssl = {
	cert: Buffer | string;
	key: Buffer | string;
};

/** Takes a PEM as it is, and reads the file when it gets a path */
function readPEM(name: keyof Ssl, pemOrPath: Buffer | string) {
	if (typeof pemOrPath !== "string" || /-{5}BEGIN /.test(pemOrPath))
		return pemOrPath;

	try {
		return readFileSync(pemOrPath);
	} catch (error) {
		// biome-ignore lint/style/useErrorCause: a damaged key is taken for a path, and the error of the file system would print it
		throw new Error(
			`\`${name}\` of SSL is neither a PEM nor a path to a file that can be read (${(error as NodeJS.ErrnoException).code})`,
		);
	}
}

/**
 * The certificate given, or the one named in the environment. Whoever gives one expects encryption, so anything that
 * makes it unusable is an error: a server that starts without encryption would hide it.
 */
export function resolveSSL(ssl?: Ssl) {
	const { cert, key } = ssl ?? {
		cert: process.env.INSITE_SSL_CERT,
		key: process.env.INSITE_SSL_KEY,
	};

	if (!ssl && !cert && !key) return undefined;

	if (!cert || !key)
		throw new Error(`SSL has no \`${cert ? "key" : "cert"}\`: it needs both`);

	return { ...ssl, cert: readPEM("cert", cert), key: readPEM("key", key) };
}
