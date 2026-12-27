// biome-ignore-all lint/suspicious/noExplicitAny: the class of `ws` differs from the one of the browser in types only

import { WebSocket as NodeWebSocket } from "ws";

globalThis.WebSocket = NodeWebSocket as any;
