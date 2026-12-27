import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { Glob } from "bun";
import { packages } from "./build";

/* Checks what is published, so it needs a fresh `bun run build`, as the tests of the packages do */

const offered = new Set(packages.flatMap(({ entries }) => [...entries.keys()]));

async function readAll(directory: string, pattern: string) {
	const paths = await Array.fromAsync(new Glob(pattern).scan(directory));

	return await Promise.all(
		paths.map((path) => Bun.file(join(directory, path)).text()),
	);
}

const namesOfEnv = (texts: string[]) =>
	[
		...new Set(texts.flatMap((text) => text.match(/process\.env\.\w+/g) ?? [])),
	].sort();

test("there are packages to check", () => {
	expect(packages).not.toBeEmpty();
});

describe.each(packages)("$name", ({ directory, entries }) => {
	test("every entry is built, with its types", async () => {
		for (const file of entries.values())
			for (const path of [file, file.replace(/\.js$/, ".d.ts")])
				expect(await Bun.file(join(directory, path)).exists(), path).toBe(true);
	});

	test("the environment is read when the code runs, not when it is built", async () => {
		const source = namesOfEnv(
			await readAll(join(directory, "src"), "**/*.{ts,tsx}"),
		);

		expect(
			namesOfEnv(await readAll(join(directory, "dist"), "**/*.js")),
		).toEqual(source);
	});

	test("the types name only what the other packages offer", async () => {
		const types = await readAll(join(directory, "dist"), "**/*.d.ts");
		const imported = types.flatMap((text) =>
			[...text.matchAll(/(?:from |import\()"(insite-[^"]+)"/g)].map(
				([, path]) => path,
			),
		);

		/* A file of another package here is a type without a name: export it from the entry of that package */
		expect(imported.filter((path) => !offered.has(path))).toEqual([]);
	});
});
