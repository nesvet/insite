import { Err } from "@nesvet/n";

type Payload = Record<string, unknown>;

export class AbilityError extends Err {
	constructor(payload?: Payload);
	constructor(longId: string, payload?: Payload);
	constructor(
		longIdOrPayload?: Payload | string,
		payloadAfterLongId?: Payload,
	) {
		const [longId, payload] =
			typeof longIdOrPayload === "object"
				? [undefined, longIdOrPayload]
				: [longIdOrPayload, payloadAfterLongId];

		super("User lacks ability", "lacksability", {
			...(longId && { ability: longId }),
			...payload,
		});
	}

	name = "AbilityError";
}
