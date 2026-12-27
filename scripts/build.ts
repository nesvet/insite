/* Builds packages/<name>/dist: JavaScript and `.d.ts` files. What to build is what the `package.json` of the package offers: `./dist/ws/index.js` comes from `src/ws/index.ts` */

import { rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Glob } from "bun";

type Manifest = {
	name: string;
	main?: string;
	exports?: Record<string, string>;
};

type Package = {
	name: string;
	directory: string;
	/** By the path that an import of the package names */
	entries: Map<string, string>;
};

const root = join(import.meta.dir, "..");

/** The packages that have something to build */
export const packages: Package[] = [];

for (const manifestPath of new Glob("packages/*/package.json").scanSync({
	cwd: root,
	absolute: true,
})) {
	const {
		name,
		main,
		exports = main ? { ".": main } : {},
	} = (await Bun.file(manifestPath).json()) as Manifest;
	const entries = new Map(
		Object.entries(exports).map(([path, file]) => [join(name, path), file]),
	);

	if (entries.values().some((file) => file.startsWith("./dist/")))
		packages.push({ name, directory: dirname(manifestPath), entries });
}

async function build({ directory, entries }: Package) {
	const outdir = join(directory, "dist");

	await rm(outdir, { recursive: true, force: true });

	await Bun.build({
		entrypoints: [...entries.values()].map((file) =>
			join(directory, file.replace("./dist/", "src/").replace(/\.js$/, ".ts")),
		),
		root: join(directory, "src"),
		outdir,
		/* Nothing is bundled from outside of the package, so the code for the browser needs no other target */
		target: "node",
		packages: "external",
		sourcemap: "linked",
		minify: true,
		dts: true,
		/* Bun puts its own value here by default and drops the other branches, but only the app that runs the code knows its mode */
		define: { "process.env.NODE_ENV": "process.env.NODE_ENV" },
	});
}

if (import.meta.main) await Promise.all(packages.map(build));
