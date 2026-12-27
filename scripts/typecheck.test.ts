import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { $ } from "bun";

const root = join(import.meta.dir, "..");

test("the type check covers every TypeScript file of the repository", async () => {
	const written =
		await $`git ls-files --cached --others --exclude-standard -- '*.ts' '*.tsx'`
			.cwd(root)
			.text();
	const checked = await $`${process.execPath} check --listFilesOnly`
		.cwd(root)
		.quiet()
		.text();

	/* A file deleted but not staged yet is still in the index */
	const files = written
		.split("\n")
		.filter((path) => path && existsSync(join(root, path)));
	const covered = new Set(
		checked.split("\n").map((path) => relative(root, resolve(root, path))),
	);

	expect(files).not.toBeEmpty();
	/* A file named here needs a place in the `include` of a tsconfig.json, or a new project in the references of the root's */
	expect(files.filter((path) => !covered.has(path))).toEqual([]);
});
