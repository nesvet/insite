// biome-ignore-all lint/suspicious/noExplicitAny: the types of the arguments and of the documents are known to the app only

import {
	Subscription,
	SubscriptionGroup,
	type SubscriptionGroupOptions,
	type SubscriptionGroupUnparsedDefinition,
} from "insite-subscriptions-client";
import { Component, type ReactNode } from "react";

type SubscriptionGroupValues = any[] & Record<string, any>;

type Props = {
	definitions: SubscriptionGroupUnparsedDefinition[];
	target?: SubscriptionGroupOptions["target"];
	debounce?: SubscriptionGroupOptions["debounce"];
	valuesRef?: (values: SubscriptionGroupValues) => void;
	/** @deprecated Does nothing: every group renders on each change of its props and of its data */
	consistent?: boolean;
	/** After a change of `definitions` it is called at once with `isLoaded` false */
	children?: (isLoaded: boolean, values: SubscriptionGroupValues) => ReactNode;
	onUpdate?: (group: SubscriptionGroup) => void;
};

/** Callers write `definitions` in place, so a new array is not a new group */
const getKey = ({ definitions }: Props) => JSON.stringify(definitions);

export class SubscriptionGroupComponent extends Component<Props> {
	constructor(props: Props) {
		super(props);

		this.group = new SubscriptionGroup(props.definitions, {
			target: props.target,
			debounce: props.debounce,
			immediately: false,
		});

		this.group.on("update", () => this.handleUpdate());

		props.valuesRef?.(this.group.values);
	}

	group;

	/** The updates of a group are debounced: the last one may come when nobody looks */
	#isMounted = false;

	/** What of the props the group is defined by. It changes only when a render is committed */
	#key = getKey(this.props);

	get isLoaded() {
		return this.#key === getKey(this.props) && this.group.isLoaded;
	}

	get isInited() {
		return this.group.isInited;
	}

	get values() {
		return this.group.values;
	}

	redefine = (definitions: SubscriptionGroupUnparsedDefinition[]) =>
		this.group.redefine(definitions);

	subscribe = () => this.group.subscribe();

	unsubscribe = () => this.group.unsubscribe();

	render() {
		return this.props.children?.(this.isLoaded, this.group.values) || null;
	}

	handleUpdate() {
		if (!this.#isMounted) return;

		this.props.onUpdate?.(this.group);
		this.forceUpdate();
	}

	componentDidMount() {
		this.#isMounted = true;

		this.subscribe();
	}

	componentDidUpdate(prevProps: Props) {
		if (
			this.props.target !== prevProps.target ||
			this.props.debounce !== prevProps.debounce
		)
			this.group.applyOptions({
				target: this.props.target,
				debounceLimit: this.props.debounce,
			});

		const key = getKey(this.props);

		if (this.#key !== key) {
			this.#key = key;
			void this.redefine(this.props.definitions);
		}
	}

	componentWillUnmount() {
		this.#isMounted = false;

		this.unsubscribe();
	}

	static bindTo = Subscription.bindTo;
}
