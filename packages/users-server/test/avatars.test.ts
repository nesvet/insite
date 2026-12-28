import { beforeEach, expect, mock, test } from "bun:test";
import type { Users } from "../src";
import { Avatars } from "../src/users/avatars";

/* What is saved as an avatar is a WebP, whatever the client calls it */

const written = mock((..._args: unknown[]) => Promise.resolve());

const avatars = new Avatars({
	collection: { updateOne: written },
} as unknown as Users<[]>);

Object.assign(avatars, { collection: { replaceOne: written } });

/** The smallest WebP there is: one pixel */
const webp = "UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA";

const save = (data: string, type = "image/webp") =>
	avatars.save("ann", type, `data:${type};base64,${data}`);

beforeEach(() => {
	written.mockClear();
});

test("a WebP is saved with its size", async () => {
	await save(webp);

	expect(written).toHaveBeenCalledTimes(2);
	expect(written.mock.calls[0]?.[1]).toMatchObject({
		type: "image/webp",
		size: 42,
	});
});

test("anything else under the name of a WebP is refused", async () => {
	for (const content of [
		"<script>alert(1)</script>",
		"\x89PNG\r\n\x1A\n and the rest of a picture",
		"RIFF\0\0\0\0WAVE and the rest of a sound",
		"WEBP",
		"",
	])
		await expect(
			save(Buffer.from(content, "latin1").toString("base64")),
		).rejects.toMatchObject({ tag: "avatar.unacceptable-format" });

	expect(written).not.toHaveBeenCalled();
});
