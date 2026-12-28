import { expect, test } from "bun:test";
import type { IncomingMessage } from "node:http";
import { getRemoteAddress } from "../src/backend/server/getRemoteAddress";

/* A limit by address holds only when the client cannot choose the address */

const request = (
	headers: Record<string, string>,
	remoteAddress = "172.18.0.2",
) => ({ headers, socket: { remoteAddress } }) as unknown as IncomingMessage;

test("a trusted header is read alone, and its last address is the one the proxy saw", () => {
	const headers = {
		forwarded: "for=198.51.100.1",
		"x-forwarded-for": "198.51.100.2, 203.0.113.9",
		"cf-connecting-ip": "198.51.100.3",
	};

	expect(getRemoteAddress(request(headers), "X-Forwarded-For")).toBe(
		"203.0.113.9",
	);
});

test("an IPv6 address comes from a trusted header too", () => {
	expect(
		getRemoteAddress(
			request({ "x-forwarded-for": "198.51.100.2, 2001:db8::7" }),
			"x-forwarded-for",
		),
	).toBe("2001:db8::7");
});

test("without the trusted header it is the address of the connection, not of another header", () => {
	const headers = {
		forwarded: "for=198.51.100.1",
		"x-real-ip": "198.51.100.2",
	};

	expect(getRemoteAddress(request(headers), "x-forwarded-for")).toBe(
		"172.18.0.2",
	);
	expect(
		getRemoteAddress(
			request({ ...headers, "x-forwarded-for": "unknown" }),
			"x-forwarded-for",
		),
	).toBe("172.18.0.2");
});

test("with no header named, any known one is read as before", () => {
	expect(getRemoteAddress(request({ "x-real-ip": "198.51.100.2" }))).toBe(
		"198.51.100.2",
	);
	expect(getRemoteAddress(request({}))).toBe("172.18.0.2");
});
