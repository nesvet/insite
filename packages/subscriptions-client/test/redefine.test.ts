import { beforeEach, expect, test } from "bun:test";
import type { WS } from "insite-ws/client";
import { Subscription, SubscriptionGroup } from "../src";

type Request = { publication: string; index: number };

let asked: Request[];
let answer: (index: number | undefined, data: unknown) => void;

beforeEach(() => {
	const listeners = new Map<string, (...args: unknown[]) => void>();

	asked = [];

	Subscription.bindTo({
		isOpen: true,
		on: (name: string, listener: () => void) => listeners.set(name, listener),
		off: () => undefined,
		sendMessage: (kind: string, ...args: unknown[]) =>
			kind === "s-s" &&
			asked.push({ publication: args[1] as string, index: args[2] as number }),
	} as unknown as WS);

	answer = (index, data) => listeners.get("message:s-c")?.(index, data);
});

function load(definitions: unknown[][]) {
	const group = new SubscriptionGroup(definitions);

	for (const { index, publication } of asked.splice(0))
		answer(index, { publication });

	return group;
}

const getPublications = (group: SubscriptionGroup) =>
	[...group].map(({ publication }) => publication);

test("what has not changed is not asked for again", async () => {
	const group = load([["users"], ["orgs", "object", "orgs", []]]);

	await group.redefine([["users"], ["orgs"]]);

	expect(asked).toEqual([]);
	expect(group.isLoaded).toBe(true);
});

test("the values go in the order of the definitions", async () => {
	const group = load([["users"], ["orgs"]]);
	const loaded = group.redefine([["users", [1]], ["roles"], ["orgs"]]);

	expect(group.isLoaded).toBe(false);
	expect(asked.map(({ publication }) => publication)).toEqual([
		"users",
		"roles",
	]);

	for (const { index, publication } of asked) answer(index, { publication });

	await loaded;

	expect(group.isLoaded).toBe(true);
	expect(getPublications(group)).toEqual(["users", "roles", "orgs"]);
	expect(group.items.map(({ name }) => name)).toEqual([
		"users",
		"roles",
		"orgs",
	]);
});
