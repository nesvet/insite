# insite-common

[![npm](https://img.shields.io/npm/v/insite-common)](https://www.npmjs.com/package/insite-common)

Shared types and backend utilities for the inSite ecosystem. Defines ability schema for RBAC and configuration, plus server helpers for HTTP(S), SSL, and client IP resolution.

Part of [inSite](../../README.md) — used by all inSite packages.

## Installation

```sh
npm install insite-common
```

Or:

```sh
bun add insite-common
```

## Entry Points

| Import                   | Use case                                  |
| ------------------------ | ----------------------------------------- |
| `insite-common`          | Full access — types and backend utilities |
| `insite-common/frontend` | Client-side — types only                  |
| `insite-common/backend`  | Server-side — types and server utilities  |

## Quick Start

```ts
import type { AbilitiesSchema, Abilities } from "insite-common/frontend";

const abilities: AbilitiesSchema = [
	{ _id: "users", top: true, abilities: [{ _id: "edit" }, { _id: "view" }] },
];
```

## API Reference

### Exports

**Types** (from `insite-common`, `insite-common/frontend`, `insite-common/backend`):

| Export                                   | Description                                                                                                              |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `AbilityParamItemSchema`                 | Base schema for items in `items`-type parameter. Fields: `_id`, `title?`, `description?`                                 |
| `AbilityParamSchema`                     | Union: Items (`type: "items"`, `items`, `isInheritable?`) or Number (`type: "number"`, `min?`, `max?`, `isInheritable?`) |
| `AbilitySchema`                          | Schema for single ability. Fields: `params?`, `abilities?`, `isInheritable?`, `top?`                                     |
| `AbilitiesSchema`                        | `readonly AbilitySchema[]`                                                                                               |
| `ScanAbilitySchemas<AS, ForceTopLevel?>` | Builds `Partial` object from ability schemas                                                                             |
| `Abilities<AS>`                          | Full abilities type; includes `login` and `inSite` plus your top-level abilities                                         |

**Backend** (from `insite-common` or `insite-common/backend`):

| Export                       | Signature                                                         | Description                                                                             |
| ---------------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `createServer`               | `(options, port?) => http.Server \| https.Server \| Promise<...>` | Creates HTTP/HTTPS server. HTTPS when `cert`, `key`, `pfx`, or `SNICallback` is present |
| `showServerListeningMessage` | `(server: { icon, name, protocol, server }) => void`              | Logs server address to console                                                          |
| `resolveSSL`                 | `(ssl?: { cert, key }) => { cert, key } \| undefined`             | Resolves SSL from PEMs, paths, or env (`INSITE_SSL_CERT`, `INSITE_SSL_KEY`)             |
| `getRemoteAddress`           | `(request: IncomingMessage, trustedHeader?: string) => string`    | Client IP from proxy headers or `socket.remoteAddress`                                  |

### createServer

| Parameter | Type                                          | Description                                                 |
| --------- | --------------------------------------------- | ----------------------------------------------------------- |
| `options` | `http.ServerOptions` \| `https.ServerOptions` | Node.js server options                                      |
| `port`    | `number` \| `string`                          | Optional. If provided, starts listening and returns Promise |

### resolveSSL

| Parameter | Type                                                | Description                                                                        |
| --------- | --------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `ssl`     | `{ cert: Buffer \| string; key: Buffer \| string }` | PEMs or paths to them. Defaults to `INSITE_SSL_CERT` and `INSITE_SSL_KEY` env vars |

Returns `undefined`, for a server without encryption, only when `ssl` is not given and neither variable is set. Throws when one of the two is missing or a file cannot be read.

### getRemoteAddress

With `trustedHeader`, the one header that your proxy writes, it takes the last address in it, and without the header the one of the socket.

Without `trustedHeader` it is the first address in any of the known headers. A client can send those itself, so do not limit or block anyone by it.

Checks forwarding headers before `socket.remoteAddress`. A later request with the same `Host` and no forwarding header does not throw. An IPv4 value, including an IPv4 embedded in `::ffff:x.x.x.x`, is returned as four octets. A pure IPv6 address is returned as IPv6 without a zone id, not as `127.0.0.1`.

## Related

- [insite-server](../server/README.md), [insite-users-server](../users-server/README.md), [insite-http](../http/README.md), and all inSite packages use insite-common

## License

MIT
