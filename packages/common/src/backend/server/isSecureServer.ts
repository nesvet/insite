import type http from "node:http";
import https from "node:https";

/** Does the server encrypt. The class tells it: in Bun before 1.5 a server of `node:https` has no `setSecureContext` */
export function isSecureServer(server: http.Server | https.Server) {
	return server instanceof https.Server;
}
