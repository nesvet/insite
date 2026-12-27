import { beforeEach, expect, spyOn, test } from "bun:test";
import { once } from "node:events";
import { connect } from "node:tls";
import { type AbilitiesSchema, InSite, type Options } from "../src";

/* A certificate that is given and not used is the worst outcome: the server works, and nobody learns that it does not encrypt */

function makeCertificate(name: string) {
	const { stdout, success } = Bun.spawnSync(
		[
			...["openssl", "req", "-x509", "-nodes", "-days", "1"],
			...["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1"],
			...["-subj", `/CN=${name}`, "-keyout", "-", "-out", "-"],
		],
		{ stderr: "ignore" },
	);

	if (!success) throw new Error("openssl made no certificate");

	const [key] =
		/-+BEGIN PRIVATE KEY[\s\S]+END PRIVATE KEY-+/.exec(`${stdout}`) ?? [];
	const [cert] =
		/-+BEGIN CERTIFICATE[\s\S]+END CERTIFICATE-+/.exec(`${stdout}`) ?? [];

	if (!key || !cert) throw new Error("openssl printed no certificate");

	return { key, cert };
}

const ofInstance = makeCertificate("instance");
const ofWSS = makeCertificate("wss");
const ofHTTP = makeCertificate("http");

/** A port for the options, which do not take 0 */
function findFreePort() {
	const server = Bun.listen({
		hostname: "127.0.0.1",
		port: 0,
		socket: { data: () => undefined },
	});
	const { port } = server;
	server.stop(true);

	return port;
}

const CASES: [
	name: string,
	makeOptions: (port: number) => Options<AbilitiesSchema>,
	certificate: string,
][] = [
	[
		"a shared port takes the certificate of the instance",
		(port) => ({ port, ssl: ofInstance, wss: {}, http: true }),
		"instance",
	],
	[
		"a shared port takes the certificate of the instance before the others",
		(port) => ({
			port,
			ssl: ofInstance,
			wss: { ssl: ofWSS },
			http: { ssl: ofHTTP },
		}),
		"instance",
	],
	[
		"a shared port takes the certificate in `wss`",
		(port) => ({ port, wss: { ssl: ofWSS }, http: true }),
		"wss",
	],
	[
		"a shared port takes the certificate in `http`",
		(port) => ({ port, wss: {}, http: { ssl: ofHTTP } }),
		"http",
	],
	[
		"a port in `wss` takes the certificate of the instance",
		(port) => ({ ssl: ofInstance, wss: { port } }),
		"instance",
	],
	[
		"a port in `wss` takes the certificate beside it first",
		(port) => ({ ssl: ofInstance, wss: { port, ssl: ofWSS } }),
		"wss",
	],
	[
		"a port in `http` takes the certificate of the instance",
		(port) => ({ ssl: ofInstance, http: { port } }),
		"instance",
	],
	[
		"a port in `http` takes the certificate beside it first",
		(port) => ({ ssl: ofInstance, http: { port, ssl: ofHTTP } }),
		"http",
	],
];

/** The name in the certificate that the port shows */
async function getCertificateName(port: number) {
	const socket = connect({
		host: "127.0.0.1",
		port,
		rejectUnauthorized: false,
	});

	try {
		await once(socket, "secureConnect");

		return socket.getPeerCertificate().subject.CN;
	} finally {
		socket.destroy();
	}
}

beforeEach(() => {
	spyOn(console, "info").mockImplementation(() => undefined);
});

for (const [name, makeOptions, certificate] of CASES)
	test(name, async () => {
		const port = findFreePort();
		const { wss, http } = await new InSite(makeOptions(port)).whenReady();

		try {
			expect(await getCertificateName(port)).toBe(certificate);
		} finally {
			(wss ?? http).server.close();
		}
	});

test("servers without a port encrypt with the certificate of the instance", async () => {
	const { wss, http } = await InSite.init({
		ssl: ofInstance,
		wss: {},
		http: true,
		listen: false,
	});

	expect([wss.isS, http.isS]).toEqual([true, true]);
});
