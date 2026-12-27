import WebSocket from "ws";

declare global {
	var WebSocket: typeof WebSocket;
}

globalThis.WebSocket = WebSocket as any;
