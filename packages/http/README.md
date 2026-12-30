# insite-http

[![npm](https://img.shields.io/npm/v/insite-http)](https://www.npmjs.com/package/insite-http)

HTTP/HTTPS server for Node.js with middleware architecture, path-based routing, and built-in middlewares for static files and HTML templates.

Part of [inSite](../../README.md) — uses [insite-common](../common/README.md) for server creation.

## Installation

```sh
npm install insite-http
```

Or:

```sh
bun add insite-http
```

## Quick Start

```ts
import { HTTPServer } from "insite-http";

const server = new HTTPServer({ port: 3000 });

server.get("/", (request, response) => {
	response.json({ message: "Hello" });
});

server.get("/users/:id", (request, response) => {
	response.json({ id: request.params.id });
});
```

Path patterns: `:param` for named segments, `*` for wildcards. Examples: `/users/:id`, `/api/*`, `/files/:name?`

## API Reference

### Exports

| Export                                                                                                                                                                                                   | Type     | Description                                                            |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------- |
| `HTTPServer`                                                                                                                                                                                             | class    | HTTP/HTTPS server                                                      |
| `StaticServer`                                                                                                                                                                                           | class    | HTTPServer with StaticMiddleware pre-configured                        |
| `ClassMiddleware`                                                                                                                                                                                        | class    | Base for custom middlewares                                            |
| `StaticMiddleware`                                                                                                                                                                                       | class    | Serves static files                                                    |
| `TemplateMiddleware`                                                                                                                                                                                     | class    | HTML shell for SPAs                                                    |
| `isServerServer`                                                                                                                                                                                         | function | Whether the `server` option is a Node.js server, not options for one   |
| `RequestError`                                                                                                                                                                                           | class    | What the client sent cannot be used. `statusCode` is the answer for it |
| `Request`                                                                                                                                                                                                | type     | Extends IncomingMessage                                                |
| `Response`                                                                                                                                                                                               | type     | Extends ServerResponse                                                 |
| `RequestHandler`, `Next`, `RequestParams`, `RequestQueryParams`, `Middleware`, `TupleMiddleware`, `GenericMiddleware`, `Options`, `StaticMiddlewareOptions`, `TemplateMiddlewareOptions`, `TemplatePage` | types    | —                                                                      |

### HTTPServer

| Option      | Type                                                         | Default  | Description                                                     |
| ----------- | ------------------------------------------------------------ | -------- | --------------------------------------------------------------- |
| `icon`      | `string`                                                     | `"🕸️ "`  | Icon for console logs                                           |
| `name`      | `string`                                                     | `"HTTP"` | Server name                                                     |
| `port`      | `number \| string`                                           | 80/443   | Port                                                            |
| `ssl`       | `{ cert, key }`                                              | —        | SSL cert and key                                                |
| `listeners` | `Partial<Record<Method \| "ALL", Listener[]>>`               | —        | Pre-registered listeners                                        |
| `errors`    | `Partial<Record<"default" \| number, Partial<ErrorParams>>>` | —        | What takes the place of the usual error responses               |
| `bodyLimit` | `number`                                                     | 1 MiB    | The most bytes `request.body` reads. `Infinity` lifts the limit |
| `server`    | `http.Server \| https.Server \| ServerOptions`               | —        | Existing server or options                                      |

**Properties:** server, protocol, isS, bodyLimit

**Methods:** addRequestListener, addMiddleware, get, post, put, patch, delete, _throw

**Static:** makeProps

### Handlers

`handler(request, response, next)` answers the request, or passes it to the next matching handler with `return next()` or `await next()`.

- **Nobody answers.** If no handler matches, or every matching one calls `next()`, the client gets 404. A handler that does not call `next()` has to answer, and may do so after it returns.
- **HEAD.** The handlers of GET answer it, and the client gets their status and headers without the body. `response.stream()` closes the stream unread.
- **A handler throws or rejects.** The error goes to `console.error` and the client gets 500. The headers the handler had set are dropped. If the headers were already sent, the connection closes, so the client does not take a part of the body for the whole.
- **The error is a `RequestError`.** It is the fault of the client, so the client gets its `statusCode` and the log gets nothing. Reading of the body throws one: 413 over `bodyLimit`, 400 when `json()` gets something else.
- **A stream given to `response.stream()` fails.** The error goes to `console.error` and the connection closes. If the client leaves first, the stream is destroyed.

`errors` replaces the body, the headers or the handler of 404, 500, and other error responses. Such a handler answers with the status of the error unless it gives another. `default` is for all of them, as far as a status has nothing of its own:

```ts
new HTTPServer({
	errors: {
		404: { body: "Nothing here" },
		default: {
			handler: (request, response, { statusCode, body }) =>
				response.json({ error: body }, statusCode),
		},
	},
});
```

### ClassMiddleware

```ts
class ClassMiddleware {
	priority: number;
	listeners: Partial<Record<Method, [RegExpOrString, Handler, Priority?][]>>;
	bindTo?(server: HTTPServer): void;
}
```

### Request

| Property      | Type                     | Description                                                                                          |
| ------------- | ------------------------ | ---------------------------------------------------------------------------------------------------- |
| `path`        | `string`                 | Pathname                                                                                             |
| `querystring` | `string`                 | Query string as it came, empty when there is none                                                    |
| `ip`          | `string`                 | Client IPv4                                                                                          |
| `params`      | `Record<string, string>` | Decoded params of the path, by name and by number. After `next()` they are those of the next handler |
| `query`       | `Record<string, string>` | Decoded query. Of several values with one name it is the last                                        |
| `bearer`      | `string \| null`         | Authorization Bearer token                                                                           |
| `body`        | `RequestBody`            | stream(), text(), bytes(), arrayBuffer(), json(), urlEncoded()                                       |

The body is read once and may be asked for many times, in any form. `stream()` is the request itself: `bodyLimit` is not for it, and after it the other methods reject.

### Response

**Headers:** status(code), set(header, value), header

**Body:** text, json, urlEncoded, stream, give. Each ends the response with the status given as its last argument, else with the one set before by `status(code)` or `statusCode`, else with 200. `stream` and `give` take headers before the status, and these win over the usual `Content-Type`.

**Errors:** error, badRequest, unauthorized, forbidden, notFound, requestTimeout, gone, internalServerError, serviceUnavailable

### StaticMiddleware

Options: src, root, path, extensions, resolved, restricted, preloaded. A path that resolves outside `src` is not served. An explicit `resolved` entry is looked up by the path after the root prefix, before `normalize`.

Files go out with `Cache-Control: no-cache` and an `ETag` made of the size and the time of the last change. A browser keeps the file, asks on every load whether it is still the same, and gets 304 without a body until it changes.

The `Content-Type` comes from the extension: scripts, styles, pages, JSON, pictures, fonts, sound, video, PDF and WebAssembly are known. `extensions` takes the place of the whole list, as `[name, { mimeType, isText }][]`. Anything else is `application/octet-stream`.

A script, a style or another text goes out with Brotli or gzip when `Accept-Encoding` asks for one of them, and as it is otherwise. So does the page of `TemplateMiddleware`.

`preloaded` files are read and compressed once, at the start, so a change on disk is served only after a restart. By default these are `index.js` and `favicon.ico` in production and none in development.

### TemplateMiddleware

Options: path, globals, title, css, rootId, lang (default `en`), head, getPage

`getPage` gives a page a title and a head of its own by the request, for the tab and for those who read the page without running it, such as a messenger that makes the preview of a link:

```ts
new TemplateMiddleware({
	title: "Shop",
	head: { meta: [{ property: "og:title", content: "Shop" }] },
	async getPage({ path }) {
		const product = await findProduct(path);

		return (
			product && {
				title: `${product.name} · Shop`,
				head: { meta: [{ property: "og:title", content: product.name }] },
			}
		);
	},
});
```

- It is called for every request the template answers, not for a file or for what another handler has answered, and may be async.
- What it leaves out is taken from the options, and so is the whole page when it returns `null` or `undefined`.
- A `meta` takes the place of the one in the options with the same `name` or `property`. `links` are added.
- The texts are escaped.
- An error in it is an error of a handler: the client gets 500. Catch what the page can do without.

## SSL / HTTPS

Pass `ssl: { cert, key }` or use `server` from [insite-common](../common/README.md) `createServer`. Without either, the certificate comes from `INSITE_SSL_CERT` and `INSITE_SSL_KEY`, if they are set. A certificate that cannot be used stops the start.

## Related

- [insite-common](../common/README.md) — resolveSSL, createServer
- [insite-server](../server/README.md), [insite-cookie](../cookie/README.md)

## License

MIT
