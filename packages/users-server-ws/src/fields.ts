import { Err } from "@nesvet/n";

const setByServer = new Set(["_id", "createdAt"]);

/** Takes the names of fields only: neither paths, nor operators, nor what the server sets */
export function assertFields(fields: unknown) {
	if (typeof fields !== "object" || !fields || Array.isArray(fields))
		throw new Err("Fields are not an object", "fields.not-object");

	for (const field of Object.keys(fields))
		if (field.includes(".") || field.startsWith("$") || setByServer.has(field))
			throw new Err(`Field can't be set: ${field}`, "fields.unacceptable", {
				field,
			});
}

/** The checks of rights expect a list of ids */
export function assertIds(field: string, ids: unknown) {
	if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string"))
		throw new Err(`Field is not a list of ids: ${field}`, "fields.not-ids", {
			field,
		});
}
