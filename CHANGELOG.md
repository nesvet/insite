# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.14.1] - 2026-12-31

Packages are 2.14.1 and depend on each other through `^2.14.1`. `insite-client-react` stays at 1.1.3.

### Fixed

- `insite-http`: a client that sends a body over `bodyLimit` with `Connection: close` sees the answer 413. It was sent before the rest of the body came, the connection closed after it, and the client often got `EPIPE` or `ECONNRESET` instead. The handler learns of such a body when all of it has come.
- `insite-http`, `insite-ws` and `insite-server`: in Bun before 1.5 a server with a certificate knows that it encrypts. Without a port it opened 80 instead of 443, and `isS` and `protocol` said `http` and `ws`.

## [2.14.0] - 2026-12-31

Packages are 2.14.0 and depend on each other through `^2.14.0`. `insite-client-react` stays at 1.1.3.

### Added

- `insite-http`: `getPage` of `TemplateMiddleware`, and so of `http.template` of `insite-server`, gives a page a title and a head of its own by the request. The template was written once for all addresses, so every link had the same preview.
- `insite-http`: a server answers `HEAD` as it does `GET`, without the body. It used to answer 404 for every page and file, so those who check whether a site is up took it for broken.
- `insite-http`: `bodyLimit`, the most bytes `request.body` reads, 1 MiB by default. A larger body gets 413. There was no limit, and one request could take all the memory. Set a larger one if your clients send more; `request.body.stream()` has none.
- `insite-http`: `RequestError`, an error in what the client sent. A handler that lets it through answers with its `statusCode`, and the log gets nothing.
- `insite-http`: static files with `mjs`, `html`, `txt`, `json`, `map`, `webmanifest`, `xml`, `gif`, `webp`, `avif`, `woff`, `woff2`, `ttf`, `otf`, `mp3`, `mp4`, `webm`, `pdf` and `wasm` go out with their type, in any case of the extension. They were `application/octet-stream`, and a browser offered to save a page instead of showing it.

### Changed

- `insite-http`: `request.params` are decoded. If your handler calls `decodeURIComponent` on them, take it away. A value that is not encoded properly stays as it came.
- `insite-http`: `request.params` after `next()` are those of the next handler. It used to get those of the first one that had looked at them. A handler that needs its own after `await next()` takes them before.
- `insite-http`: `request.body.json()` of something that is not JSON rejects with `RequestError`, and the client gets 400 instead of 500. The `SyntaxError` is its `cause`.
- `insite-http`: `request.querystring` of an address without one is an empty string, as its type says. It was `undefined`.

### Fixed

- `insite-http`: a page of `TemplateMiddleware` and a static file go out compressed only to a client that asks for it in `Accept-Encoding`. Any other got gzip, so `curl` and simple robots read garbage. `q=0` is respected, and the page has `Vary: Accept-Encoding`, so a cache between keeps the two apart.
- `insite-http`: `request.body` gives what the client sent. A letter that came in two packets turned into `��`, and `bytes()` and `arrayBuffer()` damaged everything but text.
- `insite-http`: `request.body` can be read again when it is empty. The second read waited forever, and so did a read after `stream()`, which now rejects.
- `insite-http`: `headers` given to `response.give()`, `response.error()` and the option `errors` reach the client with a text and with JSON. Only a stream had them, so 429 went out without its `Retry-After`.
- `insite-http`: `errors.default` works. The types asked for it, and the server ignored it. They ask for no more than what you change now.
- `insite-http`: `request.query` keeps a value with `=` or `?` in it whole, takes `+` for a space and decodes the names.
- `insite-http`: `request.bearer` finds the token after `bearer` in any case.
- `insite-http`: a static file with a zero byte in its name, or with too long a name, gets 404. It got 500 and a line in the log for each request.
- `insite-http`: the signs in `root` of `StaticMiddleware` stand for themselves. `/v1.0` also matched `/v1x0`.
- `insite-http`: `TemplateMiddleware` does not write into the `globals` it is given.

## [2.13.0] - 2026-12-29

Packages are 2.13.0 and depend on each other through `^2.13.0`. `insite-client-react` stays at 1.1.3.

### Changed

- `insite-subscriptions-react`: `Subscription` calls its render prop at once when `publication` or `params` change, with `isActive` false and the former data in `value`. It used to render nothing until the answer came, so the screen showed the former data under the new `params` with no sign of it, except in `StrictMode`. A screen that shows a loader while `isActive` is false now shows it on each change of `params`: to keep the former data there, look at `value` too. `SubscriptionGroup` does the same with `isLoaded` when `definitions` change.
- `insite-subscriptions-react`: `consistent` is deprecated and does nothing. Both components render on every change of their props and of their data.
- `insite-subscriptions-react`: React 19 is among the peer dependencies.

### Fixed

- `insite-subscriptions-react`: a `Subscription` or a `SubscriptionGroup` with `consistent` follows its `params` and `definitions`. It used to stay with the first ones.
- `insite-subscriptions-react`: the types ask only for the props that are needed. `valueRef` of `Subscription` and all the props of `SubscriptionGroup` but `definitions` are optional.
- `insite-subscriptions-client`: `redefine` of a group asks again only for the definitions that have changed. Those without `publicationName` or `params` were always asked for again.
- `insite-subscriptions-client`: after `redefine` the `values` and `items` of a group go in the order of the new definitions. A changed one used to move to the end, and who read the values by their places got the wrong ones.
- `insite-subscriptions-client`: a group is loaded again when `redefine` only takes definitions away. It used to wait forever.
- `insite-subscriptions-client`: a group does not write into the definitions it is given.

## [2.12.0] - 2026-12-29

Packages are 2.12.0 and depend on each other through `^2.12.0`. `insite-client-react` stays at 1.1.3.

### Added

- `insite-http`: static files go out with `Cache-Control: no-cache` and an `ETag`. A browser keeps them, asks on every load whether they are still the same, and gets 304 without a body until they change.

### Changed

- `insite-http`: a server in production opens its port sooner. It compresses `index.js` at the start with Brotli at quality 9 instead of 11: 0.13 s instead of 4 s for a bundle of 3.6 MB, which gets a tenth larger.

### Fixed

- `insite-http`: a path that leads to a directory with a dot in its name gets 404. It used to get 200 and a broken connection.

## [2.11.0] - 2026-12-28

Packages are 2.11.0 and depend on each other through `^2.11.0`. `insite-client-react` stays at 1.1.3.

### Security

- `insite-users-server-ws`: `login` stops who guesses passwords: after 10 wrong ones for an email, or 50 for all emails together, from one address of the network in 15 minutes it fails with the tag `toomanyattempts` and `retryAfter` in seconds. `loginLimit` sets other numbers.
- `insite-ws`: the option `remoteAddressHeader` names the header in which your proxy writes the address of the client. Set it on a server behind a proxy, `wss: { remoteAddressHeader: "x-forwarded-for" }`: without it a client can send an address of its choice in a header and pass the limit of logins.
- `insite-users-server`: `users.login` answers an unknown email as it does a wrong password, with the tag `incorrectpassword`. The tag `usernotfound` told who has an account. Change the text for `incorrectpassword` to "Wrong email or password".
- `insite-users-server`: an avatar that is not a WebP inside is refused with `avatar.unacceptable-format`. The server took the word of the client for it.

### Added

- `insite-users-server`: `users.verifyPassword(_id, password)` tells whether this is the password of the user, without a new session.
- `insite-users-server`: `users.changePassword` takes `{ keepSessionId }`, the one session that goes on.
- `insite-common`: `getRemoteAddress(request, trustedHeader)` reads that header only.

### Changed

- `insite-users-server`: an email finds its user in any case. `Ann@Example.com` could not log in to the account of `ann@example.com` and could be registered beside it. Of two users who already differ only in case, the first one keeps the address, and the server names both at the start.

### Fixed

- `insite-users-server`: `users.updateUser` refuses the email of another user with the tag `userexists`. It used to pass on the error of the database.
- `insite-users-server`: the initials of a user without a name are the first letter of their current email. They were empty, or came from the previous email.

## [2.10.2] - 2026-12-28

Packages are 2.10.2 and depend on each other through `^2.10.2`. `insite-client-react` stays at 1.1.3.

### Fixed

- `insite-server`: `InSite.init()` and `whenReady()` reject when the start fails, such as without a database or on a port that is taken. They never settled, and under Bun an app that awaited them printed the error and stayed, neither working nor stopped. `Users` of `insite-users-server` do the same.
- `insite-subscriptions-server`: in development, the server names a publication that a client asks for and nobody registered. The client waits for it, and nothing said why.
- Packages ask for the current version of each other. `insite-cookie` 2.10.0 let a lockfile keep `insite-http` 2.10.0 beside 2.10.1, and a server with two copies overflowed the stack at the start.

## [2.10.1] - 2026-12-28

Only `insite-common`, `insite-http`, `insite-ws`, and `insite-server` are released. The other packages stay at 2.10.0.

### Security

- A certificate that cannot be used stops the start. A server used to start without encryption when `ssl`, or `INSITE_SSL_CERT` and `INSITE_SSL_KEY`, had only one of the two, or named a file that cannot be read. `ssl` with neither is an error too: leave it out for a server without encryption.
- `insite-common`: `createServer` never answers in plain text when it gets any of `cert`, `key`, `pfx`, and `SNICallback`. It used to unless it had both `cert` and `key`.
- `insite-http`: the option `https` is gone from the types. It never did anything, so `https: true` promised encryption that was not there.

### Fixed

- A PEM with a blank line or a comment before it is no longer taken for a path.

## [2.10.0] - 2026-12-28

### Security

- `insite-server`: a certificate in `ssl` reaches the server it is for. The one of the whole instance did not reach a server with a port of its own in `wss` or `http`, and one in `wss` or `http` did not reach the shared port. The server answered without encryption and said nothing. Where such a certificate is set, the port now answers over TLS only.

### Added

- `insite-server`: the option `listen: false` keeps the port closed until the app calls `listen()`, after its own publications and request listeners are registered. A subscription to a publication that is not registered yet gets no answer.
- `insite-http`: `isServerServer` is exported.

### Changed

- Packages are 2.10.0 and depend on each other through `^2.10.0`. `insite-client-react` is 1.1.3: its code is formatted anew and works as before, and `engines` names Node 22, as in the other packages.
- `insite-server`: a port that cannot be opened is always an error of the start. With a port in `wss` alone it was only printed, and the process went on without it.
- `insite-ws`: `send` of the client accepts a string, a `Blob`, or a `BufferSource`, as `WebSocket` does. Its type also allowed a `SharedArrayBuffer`, which a browser refuses.
- Packages no longer have `.d.ts.map` files. They pointed at sources that are not published.

### Removed

- `insite-users-server/ws` and the `main` of `insite-cookie`. Neither had a file behind it, so an import of them always failed.

### Fixed

- `insite-server`: the port opens after users and sessions are read from the database. A client that came back during a restart could be taken for an anonymous one and got no data until the page was reloaded, and an HTTP request could stay without an answer.
- Types work with `moduleResolution` set to `node16` or `nodenext`. Paths between `.d.ts` files had no extensions there, so `WSServer` was reported as not exported, and `Users` was `any`.
- `insite-subscriptions-react` loads in Node. Its files imported each other without extensions, which only a bundler accepts.
- `insite-common`: the types of the main entry have `createServer` and the other backend utilities, as its code does.
- `insite-users-server`: `mongodb`, which its types name, is among its dependencies.
- `insite-db`: clients that come and go one by one no longer leave a listener in the driver each. They added up until the restart of the process.
- `insite-db`: more than ten subscriptions to one collection are no longer reported as a possible memory leak.

## [2.9.0] - 2026-12-27

### Security

- `insite-users-server-ws`: stricter checks of the fields in requests that create or update users, orgs, and roles.
- `insite-ws-transfers`: stricter checks of the state of a transfer and of the messages about it.
- `insite-ws`: the other side of a request gets the message and the fields only of an error with an own `tag`, as every `Err` of `@nesvet/n` has. Any other failure arrives as `Internal error` with the tag `internal`.

### Changed

- Packages are 2.9.0 and depend on each other through `^2.9.0`. `insite-client-react` stays at 1.1.2.
- `insite-ws`: a listener that throws a plain `Error` or a string for the other side to read must throw an `Err`, or an error with a `tag`, instead.
- `insite-db`: changes of collections are not printed unless `quiet` is `false`.
- `insite-users-server`: errors of `login`, `create`, `updateUser`, `changePassword`, and of avatars are `Err` with a tag. The messages are the same.
- `insite-users-server-ws`: `users.roles.create` fails with the tags `role.not-id` and `role.exists`, as `users.roles.check-id` does.

### Fixed

- `insite-ws-transfers`: a listener that throws or rejects ends the transfer with an error for both sides.
- `insite-ws-transfers`: `end` is called once, however many times the sender reports the end.

## [2.8.1] - 2026-12-22

Only `insite-http` is released. The other packages stay at 2.8.0 and take it through `^2.8.0`.

### Fixed

- `insite-http`: `text()`, `json()`, `urlEncoded()`, `stream()`, and `give()` of a response keep the status set before by `status()` or `statusCode`. They used to answer 200 unless the status was their argument, so `response.status(403).json(…)` left as a success.
- `insite-http`: `response.error()` answers with the status it gets. A status without an entry in `errors`, such as 418, used to leave as 400.
- `insite-http`: a handler in `errors` answers with the status of the error unless it gives another. It used to answer 200.

## [2.8.0] - 2026-12-22

### Changed

- Packages are 2.8.0 and depend on each other through `^2.8.0`. `insite-client-react` stays at 1.1.2.
- `insite-ws`: when the connection closes, `sendRequest` fails for every request that was sent and not answered, on the client and on the server. The error has the tag `connectionclosed`: the other side may have handled the request or not. A request made without a connection still waits for one, and fails with the tag `destroyed` if the client is destroyed first. Such requests used to wait forever. Code that ignores the promise of `sendRequest` now gets an unhandled rejection, which ends a Bun or Node process.
- `insite-ws`: the callback of `sendRequest` gets an `Error`, as its type says, not a plain object.
- `insite-ws`: an error in a request listener goes to `console.error` in production too, and on the client, unless `quiet` is set.
- `insite-http`: a request that no handler answers gets 404. This is also so when every matching handler calls `next()`. It used to hang.

### Fixed

- `insite-http`: a handler that throws or rejects no longer ends the process as an unhandled rejection. The client gets 500 without the headers the handler had set, or a closed connection if the headers were already sent, and the error goes to `console.error`.
- `insite-http`: `response.stream()` closes the connection when its stream fails, and destroys the stream when the client leaves. An error of the stream used to end the process.
- `insite-ws`: anything a request listener throws is a failure for the other side. A thrown value that is not an `Error` used to arrive as a success with `null`.
- `insite-ws`: a result that is not serializable, such as a `BigInt` or a circular object, fails the request. It used to end the process and leave the request waiting.
- `insite-ws`: `cause` of an error does not leave the process that threw it.
- `insite-ws`: a client's late response goes only to the connection that asked. After a reconnect it could answer another request with the same id.
- `insite-ws`: messages queued on the client are not lost when a listener of `open` closes the connection.
- `insite-cookie`: `CookieMiddleware` answers 404 to a token that is missing, unknown, or expired. It used to leave the request without an answer.

## [2.7.0] - 2026-12-22

### Added

- `Publication` takes `onError(error, subscription, reason)`. Without it, errors of updates go to `console.error`.

### Changed

- Packages are 2.7.0 and depend on each other through `^2.7.0`. `insite-client-react` stays at 1.1.2.
- `SubscriptionHandle.changed()`, `renew()`, and `CollectionMapPublication.flushInitial()` never reject. Code that caught their rejections reads the errors in `onError`.

### Fixed

- An error in a publication's `fetch`, query, `transform`, or handler no longer ends the server process as an unhandled rejection. One failing subscriber does not keep the others from the update.
- A subscription whose `onSubscribe` or query function throws does not stay in the publication.
- A map subscription whose initial query fails stops queueing changes until the next one, and a change that fails does not hold back the pending updates.

## [2.6.0] - 2026-10-24

### Changed

- Packages are 2.6.0 and depend on each other through `^2.6.0`. `insite-client-react` stays at 1.1.2.
- `engines.node` is `>=22.0.0`. `engines.bun` is `>=1.4.4`. Server bundles target `node22`. Browser bundles target `es2022`. `@types/node` is `^22.20.5`.
- `getRemoteAddress` returns a pure IPv6 address as IPv6. An IPv4 address and `::ffff:x.x.x.x` stay four octets. The session `remoteAddress` pattern accepts that IPv6 form.
- `sessionsLimit` trims only when it is a number. A missing limit no longer means 0.

### Fixed

- A failed MongoDB `connect` logs and throws. `Collections.ensure` rejects when creation fails.
- Static files resolve inside the configured directory. A stream error after the headers destroys the response. The HTML template escapes text, attributes, and `<` inside inline JSON.
- `parseCookie` splits on the first `=`. The set-cookie token is 32 random bytes. `onSet` runs on `finish`. `name`, `value`, `domain`, and a string `path` cannot contain `;`, CR, LF, or NUL.
- `updateUser` hashes a new password in the same update and deletes that user's sessions only when the stored hash changes. `updateRole` runs `abilities` through `adjust`. Avatar save rejects a type other than WebP and a payload over 512 KiB. Login of an unknown email verifies a dummy hash, then throws `usernotfound`.
- Closing a session clears every socket on it, including the user-socket map.
- Transfer frames apply only to the socket that owns the transfer. Chunk bytes stop at the size limit. Invalid JSON on an object transfer reports the parse error.
- A subscription checks `match` again when `fullDocument` no longer matches, queues changes until the initial set, and clears its flush timer on cancel. Map sort walks the fields in process. It does not inject a script.
- A user added on the client is written at `addedUserIndex`.
- `insite-cookie` refreshes the session cookie on a later visit, at most once a day, so its `Max-Age` slides with the session.

## [2.5.0] - 2026-10-23

### Changed

- Packages on the 2.4 line are released as 2.5.0 and depend on each other through `^2.5.0`. `insite-client-react` stays at 1.1.2.
- `insite-ws` no longer adapts the Bun socket. Bun 1.4.4 creates a subclass of the `WebSocket` passed to `WebSocketServer` and delivers an `Error` on the server `error` event.

## [2.4.0] - 2026-02-16

### Changed

- All packages consolidated from separate repos into one TypeScript/Bun monorepo.

[Unreleased]: https://github.com/nesvet/insite/compare/2.14.1...HEAD
[2.14.1]: https://github.com/nesvet/insite/compare/2.14.0...2.14.1
[2.14.0]: https://github.com/nesvet/insite/compare/2.13.0...2.14.0
[2.13.0]: https://github.com/nesvet/insite/compare/2.12.0...2.13.0
[2.12.0]: https://github.com/nesvet/insite/compare/2.11.0...2.12.0
[2.11.0]: https://github.com/nesvet/insite/compare/2.10.2...2.11.0
[2.10.2]: https://github.com/nesvet/insite/compare/2.10.1...2.10.2
[2.10.1]: https://github.com/nesvet/insite/compare/2.10.0...2.10.1
[2.10.0]: https://github.com/nesvet/insite/compare/2.9.0...2.10.0
[2.9.0]: https://github.com/nesvet/insite/compare/2.8.1...2.9.0
[2.8.1]: https://github.com/nesvet/insite/compare/2.8.0...2.8.1
[2.8.0]: https://github.com/nesvet/insite/compare/2.7.0...2.8.0
[2.7.0]: https://github.com/nesvet/insite/compare/2.6.0...2.7.0
[2.6.0]: https://github.com/nesvet/insite/compare/2.5.0...2.6.0
[2.5.0]: https://github.com/nesvet/insite/compare/2.4.0...2.5.0
[2.4.0]: https://github.com/nesvet/insite/releases/tag/2.4.0
