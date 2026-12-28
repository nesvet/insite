import type { IncomingMessage } from "node:http";

const headersThatMayContainRemoteAddress = [
	"forwarded",
	"x-forwarded",
	"forwarded-for",
	"x-forwarded-for",
	"x-real-ip",
	"cf-connecting-ip",
	"do-connecting-ip",
	"x-appengine-user-ip",
	"true-client-ip",
	"fastly-client-ip",
	"client-ip",
	"x-client-ip",
	"x-proxyuser-ip",
	"x-cluster-client-ip",
] as const;

const remoteAddressRegExp = /^.*?((?:\d{1,3}\.){3}\d{1,3}).*$/;
const ipv6AddressRegExp = /^(?:[\dA-Fa-f]{0,4}:){2,7}[\dA-Fa-f]{0,4}$/;

function ipv4From(value: string) {
	return remoteAddressRegExp.exec(value)?.[1];
}

function ipv6From(value: string) {
	if (!value.includes(":")) return;

	const stripped = value.replaceAll("[", "").replaceAll("]", "");

	for (const token of stripped.split(/[^\d%:A-Fa-f]+/)) {
		const [address] = token.split("%", 1);

		if (address && ipv6AddressRegExp.test(address)) return address;
	}
}

function addressFrom(value: string | undefined) {
	if (!value) return;

	return ipv4From(value) ?? ipv6From(value);
}

/**
 * The address of the client.
 *
 * `trustedHeader` is the one header that the proxy in front of the server writes, and its last value is taken: a proxy
 * adds the address it sees to the end. Without the header the address of the connection is taken.
 *
 * With no `trustedHeader` it is the first address in any of the known headers. A client can send those itself, so that
 * address is good for a note about the client, and not for a limit.
 */
export function getRemoteAddress(
	request: IncomingMessage,
	trustedHeader?: string,
) {
	if (trustedHeader) {
		const header = request.headers[trustedHeader.toLowerCase()];
		const lastValue = header?.toString().split(",").at(-1);

		return (
			addressFrom(lastValue) ??
			addressFrom(request.socket?.remoteAddress) ??
			"127.0.0.1"
		);
	}

	for (const headerName of headersThatMayContainRemoteAddress) {
		const header = request.headers[headerName];

		if (typeof header === "string") {
			const address = addressFrom(header);

			if (address) return address;
		}
	}

	return addressFrom(request.socket?.remoteAddress) ?? "127.0.0.1";
}
