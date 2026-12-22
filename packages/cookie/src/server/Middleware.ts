import { getWithTimeout } from "@nesvet/n";
import { ClassMiddleware, type RequestHandler } from "insite-http";
import { tokenMap } from "./tokenMap";
import type { Cookie, CookieOptions } from "./types";


type Options = {
	path?: RegExp | string;
};

export type { Options as CookieMiddlewareOptions };

type MakeArg = CookieOptions & {
	name: keyof Cookie;
	value: Cookie[keyof Cookie];
};

function assertCookiePart(value: string) {
	if (value.includes(";") || value.includes("\r") || value.includes("\n") || value.includes("\0"))
		throw new Error("Invalid cookie attribute");
}


export class CookieMiddleware extends ClassMiddleware {
	constructor(options: Options = {}) {
		super();
		
		const {
			path = "/cookie"
		} = options;
		
		this.listeners = {
			GET: [ [ path, this.#handler ] ]
		};
		
	}
	
	#handler: RequestHandler = (request, response) => {
		const pending = request.querystring ? getWithTimeout(tokenMap, request.querystring) : undefined;
		
		if (pending) {
			const [ cookie, options, onSet ] = pending;
			
			if (onSet)
				response.once("finish", onSet);
			
			return response.writeHead(200, {
				"Content-Type": "text/plain; charset=utf-8",
				"Set-Cookie": CookieMiddleware.cookify(cookie, options)
			}).end();
		}
		
		return response.notFound();
	};
	
	
	static make({ name, value, maxAge, expiresAt, domain, path = "/", secure = true, httpOnly = true, sameSite = "Strict" }: MakeArg) {
		assertCookiePart(name);
		assertCookiePart(value);
		
		if (domain)
			assertCookiePart(domain);
		
		if (typeof path == "string")
			assertCookiePart(path);
		
		const cookie = [ `${name}=${value}` ];
		
		if (maxAge !== undefined)
			cookie.push(`Max-Age=${maxAge}`);
		else if (expiresAt)
			cookie.push(`Max-Age=${Math.round((expiresAt.getTime() - Date.now()) / 1000)}`);
		
		if (domain)
			cookie.push(`Domain=${domain}`);
		
		if (path)
			cookie.push(`Path=${path}`);
		
		if (secure)
			cookie.push("Secure");
		
		if (httpOnly)
			cookie.push("HttpOnly");
		
		if (sameSite)
			cookie.push(`SameSite=${sameSite}`);
		
		return cookie.join("; ");
	}
	
	static cookify(cookie: Cookie, options: CookieOptions) {
		return Object.entries(cookie).map(([ name, value ]) => this.make({ name, value, ...options }));
	}
	
}
