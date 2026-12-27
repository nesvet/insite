import { Err } from "@nesvet/n";

type Payload = Record<string, unknown>;

export class UnauthorizedError extends Err {
	constructor(payload?: Payload) {
		super("Unauthorized", "unauthorized", payload);
	}

	name = "UnauthorizedError";
}

type SubordinationType = "_id" | "permissiveIds" | "slaveIds";

export class SubordinationError extends Err {
	constructor(payload?: Payload);
	constructor(type: SubordinationType, payload?: Payload);
	constructor(
		type: SubordinationType,
		ids: string[] | string,
		payload?: Payload,
	);
	constructor(
		...args:
			| []
			| [payload?: Payload]
			| [type: SubordinationType, payload?: Payload]
			| [type: SubordinationType, ids: string[] | string, payload?: Payload]
	) {
		const payload = args.at(-1) as Payload | undefined;
		const type = args.length > 1 ? (args[0] as SubordinationType) : undefined;
		const ids = args.length > 2 ? (args[1] as string[] | string) : undefined;

		super("Insubordination attempt", "subordination", {
			...(type && { type }),
			...(ids && { ids: Array.isArray(ids) ? ids : [ids] }),
			...payload,
		});
	}

	name = "SubordinationError";
}

export class PermissionError extends Err {
	constructor(payload?: Payload) {
		super("Insufficient permissions", "permissions", payload);
	}

	name = "PermissionError";
}
