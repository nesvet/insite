import { Err } from "@nesvet/n";

export type LoginLimitOptions = {
	/**
	 * Wrong tries from one address of the network for one email
	 * @default 10
	 */
	perEmail?: number;

	/**
	 * Wrong tries from one address of the network for all emails together
	 * @default 50
	 */
	perAddress?: number;

	/**
	 * How long the tries count, from the first of them
	 * @default 900_000
	 */
	windowMs?: number;
};

/** The longest address of mail there is */
const emailMaxLength = 320;

type Window = { count: number; endsAt: number };

/** Who has an IPv6 address has the whole /64 network of it, so such a network counts as one address */
function networkOf(address: string) {
	if (!address.includes(":")) return address;

	const [head = [], tail = []] = address
		.split("::")
		.map((part) => part.split(":").filter(Boolean));

	return [
		...head,
		...new Array<string>(Math.max(8 - head.length - tail.length, 0)).fill("0"),
		...tail,
	]
		.slice(0, 4)
		.map((group) => Number.parseInt(group, 16).toString(16))
		.join(":");
}

/**
 * Holds back who guesses passwords. It never closes an account: a stranger could then keep its owner out.
 * In memory of the process: a restart forgives.
 */
export class LoginLimit {
	constructor({
		perEmail = 10,
		perAddress = 50,
		windowMs = 15 * 60_000,
	}: LoginLimitOptions = {}) {
		this.#perEmail = perEmail;
		this.#perAddress = perAddress;
		this.#windowMs = windowMs;
	}

	#perEmail;
	#perAddress;
	#windowMs;

	/** All windows are of one length, so the first ones in the map are the first to end */
	#windows = new Map<string, Window>();

	/**
	 * Counts a try from its start, so that many at once do not slip through, or throws `toomanyattempts`.
	 * The result takes the try back: call it for a try that was not wrong.
	 */
	take(remoteAddress: string, email: unknown) {
		const now = Date.now();

		for (const [key, { endsAt }] of this.#windows) {
			if (endsAt > now) break;

			this.#windows.delete(key);
		}

		const addressKey = networkOf(remoteAddress);
		const emailKey = `${addressKey} ${String(email).slice(0, emailMaxLength).trim().toLowerCase()}`;
		const limits = [
			[addressKey, this.#perAddress],
			[emailKey, this.#perEmail],
		] as const;

		const endsAt = Math.max(
			...limits.map(([key, max]) => {
				const window = this.#windows.get(key);

				return window && window.count >= max ? window.endsAt : 0;
			}),
		);

		if (endsAt)
			throw new Err("toomanyattempts", "toomanyattempts", {
				retryAfter: Math.ceil((endsAt - now) / 1000),
			});

		const windows = limits.map(([key]) => {
			const window = this.#windows.get(key) ?? {
				count: 0,
				endsAt: now + this.#windowMs,
			};

			window.count++;
			this.#windows.set(key, window);

			return window;
		});

		return () => {
			for (const window of windows) window.count--;
		};
	}
}
