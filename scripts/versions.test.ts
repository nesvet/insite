import { expect, test } from "bun:test";
import { Glob } from "bun";

/*
 * A range that also allows an older version lets a lockfile keep that version beside the current one, and a class of
 * one copy is a stranger to the other. So a package that is released takes those that depend on it along.
 */

type Manifest = {
	name: string;
	version: string;
	dependencies?: Record<string, string>;
	peerDependencies?: Record<string, string>;
};

const manifests: Manifest[] = await Promise.all(
	Array.from(
		new Glob("packages/*/package.json").scanSync(`${import.meta.dir}/..`),
		(path) => Bun.file(`${import.meta.dir}/../${path}`).json(),
	),
);
const versions = new Map(manifests.map(({ name, version }) => [name, version]));

test("the packages are found", () => {
	expect(versions.has("insite-server")).toBe(true);
});

for (const { name, dependencies, peerDependencies } of manifests)
	test(`${name} asks for the current versions of the other packages`, () => {
		const ranges = Object.entries({
			...dependencies,
			...peerDependencies,
		}).filter(([dependency]) => versions.has(dependency));

		expect(ranges).toEqual(
			ranges.map(([dependency]) => [
				dependency,
				`^${versions.get(dependency)}`,
			]),
		);
	});
