import { afterEach, beforeEach, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act, Fragment, type ReactNode, StrictMode } from "react";

GlobalRegistrator.register();
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

/* React looks for a document when it is loaded */
const { createRoot } = await import("react-dom/client");
const { Subscription, SubscriptionGroup } = await import("../src");

/* What a screen is told while it waits. The server answers when the test says so */

type Request = { publication: string; index: number; params: unknown[] };

let asked: Request[];
let cancelled: number[];
let answer: (request: Request | undefined, data: unknown) => Promise<void>;
let show: (node: ReactNode) => Promise<void>;
let seen: () => string | null;
let close: () => void;
let unmount: () => Promise<void>;

/* `act` gives something to wait for that is not a promise, and a hook of a test does not wait for it */
const actAsync = async (action: () => unknown) => {
	await act(async () => void (await action()));
};

/** A group tells of its data a little later than they come. Waits for the text for a second at most */
async function expectToSee(text: string) {
	for (let i = 0; i < 100 && seen() !== text; i++)
		await actAsync(() => Bun.sleep(10));

	expect(seen()).toBe(text);
}

beforeEach(() => {
	const listeners = new Map<string, (...args: unknown[]) => void>();

	asked = [];
	cancelled = [];

	Subscription.bindTo({
		isOpen: true,
		on: (name: string, listener: () => void) => listeners.set(name, listener),
		off: () => undefined,
		sendMessage(kind: string, ...args: unknown[]) {
			if (kind === "s-s") {
				const [, publication, index, params] = args as [
					string,
					string,
					number,
					unknown[],
				];

				asked.push({ publication, index, params });
			} else cancelled.push(args[0] as number);
		},
	} as unknown as Parameters<typeof Subscription.bindTo>[0]);

	answer = (request, data) =>
		actAsync(() => listeners.get("message:s-c")?.(request?.index, data));
	close = () => listeners.get("close")?.();

	const container = document.createElement("div");
	const root = createRoot(container);

	show = (node) => actAsync(() => root.render(node));
	seen = () => container.textContent;
	unmount = () => actAsync(() => root.unmount());
});

afterEach(() => unmount());

const Report = ({
	date,
	consistent,
}: {
	date: string;
	consistent?: boolean;
}) => (
	<Subscription consistent={consistent} params={[date]} publication="report">
		{(isActive, report) =>
			`${date}: ${(report as { views?: number }).views ?? "nothing"}${isActive ? "" : ", waiting"}`
		}
	</Subscription>
);

const modes = [
	{ mode: "production", isStrict: false, consistent: false },
	{ mode: "production, consistent", isStrict: false, consistent: true },
	{ mode: "StrictMode", isStrict: true, consistent: false },
	{ mode: "StrictMode, consistent", isStrict: true, consistent: true },
];

test.each(modes)(
	"new params are told of at once, with the former data ($mode)",
	async ({ isStrict, consistent }) => {
		const Mode = isStrict ? StrictMode : Fragment;
		const showDate = (date: string) =>
			show(
				<Mode>
					<Report consistent={consistent} date={date} />
				</Mode>,
			);

		await showDate("1");
		expect(seen()).toBe("1: nothing, waiting");

		await answer(asked.at(-1), { views: 10 });
		expect(seen()).toBe("1: 10");

		asked.length = 0;
		await showDate("2");
		expect(seen()).toBe("2: 10, waiting");
		expect(asked.map(({ params }) => params)).toEqual([["2"]]);

		/* Whatever else renders it meanwhile */
		await showDate("2");
		expect(seen()).toBe("2: 10, waiting");
		expect(asked).toHaveLength(1);

		await answer(asked[0], { views: 20 });
		expect(seen()).toBe("2: 20");
	},
);

test("an answer to former params is not shown", async () => {
	await show(<Report date="1" />);
	await show(<Report date="2" />);
	await show(<Report date="3" />);

	const [first, second, third] = asked;

	expect(cancelled).toEqual([first?.index, second?.index] as number[]);

	await answer(third, { views: 30 });
	await answer(second, { views: 20 });
	expect(seen()).toBe("3: 30");
});

test("an empty answer clears the former data", async () => {
	await show(<Report date="1" />);
	await answer(asked[0], { views: 10 });
	await show(<Report date="2" />);
	await answer(asked[1], null);

	expect(seen()).toBe("2: nothing");
});

test("the former data stay when the connection breaks", async () => {
	await show(<Report date="1" />);
	await answer(asked[0], { views: 10 });
	close();
	await show(<Report date="1" />);

	expect(seen()).toBe("1: 10, waiting");
	expect(asked).toHaveLength(1);
});

const Any = ({ publication }: { publication: string }) => (
	<Subscription publication={publication}>
		{(isActive) => (isActive ? "here" : "waiting")}
	</Subscription>
);

test("another publication is another subscription", async () => {
	await show(<Any publication="users" />);
	await answer(asked[0], {});
	await show(<Any publication="orgs" />);

	expect(seen()).toBe("waiting");
	expect(asked.map(({ publication }) => publication)).toEqual([
		"users",
		"orgs",
	]);
});

type Definition = { name: string; params?: unknown[] };

const Group = ({ definitions }: { definitions: Definition[] }) => (
	<SubscriptionGroup definitions={definitions}>
		{(isLoaded: boolean, values: { views?: number }[]) =>
			isLoaded ? values.map(({ views }) => views).join(" and ") : "waiting"
		}
	</SubscriptionGroup>
);

test("a group asks only for what has changed, tells of it at once and keeps the places", async () => {
	await show(
		<Group
			definitions={[{ name: "report", params: ["1"] }, { name: "all" }]}
		/>,
	);
	await answer(asked[0], { views: 10 });
	await answer(asked[1], { views: 100 });
	await expectToSee("10 and 100");

	asked.length = 0;
	await show(
		<Group
			definitions={[{ name: "report", params: ["2"] }, { name: "all" }]}
		/>,
	);
	expect(seen()).toBe("waiting");
	expect(asked.map(({ publication }) => publication)).toEqual(["report"]);

	await answer(asked[0], { views: 20 });
	await expectToSee("20 and 100");
});

test("a group that lost a definition shows the rest without an answer", async () => {
	await show(<Group definitions={[{ name: "report" }, { name: "all" }]} />);
	await answer(asked[0], { views: 10 });
	await answer(asked[1], { views: 100 });
	await expectToSee("10 and 100");
	await show(<Group definitions={[{ name: "all" }]} />);
	await expectToSee("100");
	expect(asked).toHaveLength(2);
});
