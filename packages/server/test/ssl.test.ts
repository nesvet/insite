import { beforeEach, expect, spyOn, test } from "bun:test";
import { once } from "node:events";
import { connect } from "node:tls";
import { type AbilitiesSchema, InSite, type Options } from "../src";
import { findFreePort } from "./findFreePort";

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
		const port = await findFreePort();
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

test.each([
	["with a certificate", { ssl: ofInstance }, 443],
	["without a certificate", {}, 80],
] as const)(
	"servers %s and without a port open the usual one",
	async (_, options, usualPort) => {
		const inSite = await InSite.init({
			...options,
			wss: {},
			http: true,
			listen: false,
		});
		const servers = [inSite.wss.server, inSite.http.server];
		const ports: unknown[] = [];

		/* The port itself may be taken, or not be allowed to be opened */
		for (const server of servers) {
			const listen = server.listen.bind(server);

			spyOn(server, "listen").mockImplementation((port: unknown) => {
				ports.push(port);

				return listen(0, "127.0.0.1");
			});
		}

		await inSite.listen();

		try {
			expect(ports).toEqual([usualPort, usualPort]);
		} finally {
			for (const server of servers) server.close();
		}
	},
);
