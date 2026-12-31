import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, isSecureServer, resolveSSL } from "../src/backend";

/* Whoever gives a certificate expects encryption: it is either used or an error, never silence */

type Ssl = NonNullable<Parameters<typeof resolveSSL>[0]>;

const CERT =
	"-----BEGIN CERTIFICATE-----\nY2VydA==\n-----END CERTIFICATE-----\n";
const KEY = "-----BEGIN PRIVATE KEY-----\na2V5\n-----END PRIVATE KEY-----\n";

const directory = mkdtempSync(join(tmpdir(), "insite-ssl-"));
const certPath = join(directory, "cert.pem");
const keyPath = join(directory, "key.pem");

writeFileSync(certPath, CERT);
writeFileSync(keyPath, KEY);
process.on("exit", () => rmSync(directory, { recursive: true }));

/** What a JavaScript app, or one that trusts its environment, may give */
const UNUSABLE: Record<string, { cert?: string; key?: string }> = {
	"no key": { cert: CERT },
	"no certificate": { key: KEY },
	"an empty key": { cert: CERT, key: "" },
	"an empty certificate": { cert: "", key: KEY },
	"a key file that is absent": { cert: CERT, key: join(directory, "no.pem") },
	"a certificate file that is absent": {
		cert: join(directory, "no.pem"),
		key: KEY,
	},
	"a directory for a file": { cert: directory, key: KEY },
};

const USABLE: Record<string, Ssl> = {
	"two PEMs": { cert: CERT, key: KEY },
	"two buffers": { cert: Buffer.from(CERT), key: Buffer.from(KEY) },
	"two paths": { cert: certPath, key: keyPath },
	"PEMs after a blank line": { cert: `\n${CERT}`, key: `\n${KEY}` },
	"a PEM after the attributes that openssl prints": {
		cert: `Bag Attributes\n    friendlyName: test\n${CERT}`,
		key: KEY,
	},
};

const { INSITE_SSL_CERT, INSITE_SSL_KEY } = process.env;

function setEnvironment(ssl: { cert?: string; key?: string }) {
	for (const [name, value] of [
		["INSITE_SSL_CERT", ssl.cert],
		["INSITE_SSL_KEY", ssl.key],
	] as const)
		if (value === undefined) delete process.env[name];
		else process.env[name] = value;
}

afterEach(() => setEnvironment({ cert: INSITE_SSL_CERT, key: INSITE_SSL_KEY }));

describe("a certificate that cannot be used is an error", () => {
	for (const [name, ssl] of Object.entries(UNUSABLE)) {
		test(`${name}, in the option`, () => {
			setEnvironment({});

			expect(() => resolveSSL(ssl as Ssl)).toThrow(/SSL/);
		});

		test(`${name}, in the environment`, () => {
			setEnvironment(ssl);

			expect(() => resolveSSL()).toThrow(/SSL/);
		});
	}

	test("the option with neither of the two", () => {
		setEnvironment({});

		expect(() => resolveSSL({ cert: "", key: "" })).toThrow(/SSL/);
	});
});

test("the error of a damaged key does not print it", () => {
	const key = "MIIEvQIBADANBgkqhkiG9w0BAQEFAASC";

	try {
		resolveSSL({ cert: CERT, key });
		expect.unreachable();
	} catch (error) {
		expect(Bun.inspect(error)).toContain("`key` of SSL");
		expect((error as Error).message).not.toContain(key);
		expect((error as Error).cause).toBeUndefined();
	}
});

describe("a certificate that can be used is resolved", () => {
	for (const [name, ssl] of Object.entries(USABLE))
		test(name, () => {
			const resolved = resolveSSL(ssl);

			expect(`${resolved?.cert}`).toContain(CERT);
			expect(`${resolved?.key}`).toContain(KEY);
		});

	test("from the environment, when the option is not given", () => {
		setEnvironment({ cert: certPath, key: keyPath });

		expect(`${resolveSSL()?.cert}`).toBe(CERT);
	});

	test("without a change in what was given", () => {
		const ssl = { cert: certPath, key: keyPath };
		resolveSSL(ssl);

		expect(ssl).toEqual({ cert: certPath, key: keyPath });
	});

	test("with the options beside it, such as the passphrase of the key", () => {
		const ssl = { cert: CERT, key: KEY, passphrase: "secret" };

		expect(resolveSSL(ssl)).toEqual(ssl);
	});
});

test("a server is not encrypted only when nobody asked", () => {
	setEnvironment({});

	expect(resolveSSL()).toBeUndefined();

	setEnvironment({ cert: "", key: "" });

	expect(resolveSSL()).toBeUndefined();
	expect(isSecureServer(createServer({}))).toBe(false);
});

test("`createServer` encrypts also without a certificate of its own, when `SNICallback` picks one", () => {
	expect(isSecureServer(createServer({ SNICallback: () => undefined }))).toBe(
		true,
	);
});
