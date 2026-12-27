export const isDev =
	typeof process !== "undefined" && process.env.NODE_ENV !== "production";
