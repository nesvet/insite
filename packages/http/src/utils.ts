import type { RequestParams, RequestQueryParams } from "./types";

const pathRegExp = /\/(?:(\*)|:([^/?]+)(\?(.*))?)/g;

function subPathToRegExpSource(path: string, firstIndex = 0): string {
	let index = firstIndex;

	return path.replaceAll(
		pathRegExp,
		(_, wildcard, param, optional, subPath) => {
			if (wildcard) return `/(?<__${index++}>.*?)`;

			const group = `/(?<${param}>[^/]+)`;

			return optional
				? `(?:${group}${subPath ? subPathToRegExpSource(subPath, index) : ""})?`
				: group;
		},
	);
}

export function pathToRegExp(path: string) {
	return new RegExp(
		`^${path.startsWith("/") ? "" : "/"}${subPathToRegExpSource(path)}/?$`,
	);
}

const wildcardKeyRegExp = /^__/;

/** A value that is not encoded properly stays as it came */
function decode(value: string | undefined) {
	try {
		return value && decodeURIComponent(value);
	} catch {
		return value;
	}
}

export function extractUrlParams(match: RegExpExecArray | undefined) {
	const params = [undefined, ...(match?.slice(1).map(decode) ?? [])];

	return Object.assign(
		params,
		Object.fromEntries(
			Object.entries(match?.groups ?? {}).map(([key, value]) => [
				key.replace(wildcardKeyRegExp, ""),
				decode(value),
			]),
		),
	) as RequestParams;
}

export function extractQueryParams(querystring: string): RequestQueryParams {
	return Object.fromEntries(new URLSearchParams(querystring));
}

const bearerRegExp = /^Bearer +(.+)$/i;

export function extractBearerToken(authorization: string | undefined) {
	return bearerRegExp.exec(authorization ?? "")?.[1] ?? null;
}
