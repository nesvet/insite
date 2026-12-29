import {
	getSubscriptionSymbol,
	renewSymbol,
	Subscription,
	SubscriptionArray,
	type SubscriptionArrayWithSubscription,
	SubscriptionMap,
	type SubscriptionMapWithSubscription,
	SubscriptionObject,
	type SubscriptionObjectWithSubscription,
	subscribeSymbol,
	unsubscribeSymbol,
} from "insite-subscriptions-client";
import { Component, type ReactNode } from "react";

type Value =
	| SubscriptionArrayWithSubscription
	| SubscriptionMapWithSubscription
	| SubscriptionObjectWithSubscription;

type Props = {
	map?: boolean;
	array?: boolean;
	publication: string;
	params: unknown[];
	Item?: SubscriptionMap["Item"];
	valueRef?: (value: Value) => void;
	/** @deprecated Does nothing: every subscription renders on each change of its props and of its data */
	consistent?: boolean;
	/**
	 * After a change of `publication` or `params` it is called at once with `isActive` false, and `value` holds the
	 * former data until the new come. Data without `isActive` are such, or left from a connection that broke
	 */
	children?: (isActive: boolean, value: Value) => ReactNode;
	onUpdate?: (value: Value) => void;
};

function isValueSubscriptionMap(
	props: Props,
	value: Value,
): value is SubscriptionMapWithSubscription {
	return props.map === true;
}

/** Callers write `params` in place, so a new array is not a new subscription */
const getKey = ({ publication, params }: Props) =>
	JSON.stringify([publication, params]);

export class SubscriptionComponent extends Component<Props> {
	constructor(props: Props) {
		super(props);

		const handleUpdate = () => this.handleUpdate();

		const target = props.map
			? new SubscriptionMap.WithSubscription(
					props.publication,
					props.params,
					handleUpdate,
					false,
				)
			: props.array
				? new SubscriptionArray.WithSubscription(
						props.publication,
						props.params,
						handleUpdate,
						false,
					)
				: new SubscriptionObject.WithSubscription(
						props.publication,
						props.params,
						handleUpdate,
						false,
					);

		this.value = target;

		if (isValueSubscriptionMap(props, target) && props.Item)
			target.Item = props.Item;

		props.valueRef?.(this.value);
	}

	value;

	/** What of the props the subscription is for. It changes only when a render is committed */
	#key = getKey(this.props);

	get isActive() {
		return (
			this.#key === getKey(this.props) &&
			(this.value[getSubscriptionSymbol]()?.isActive ?? false)
		);
	}

	renew(publicationName: string, params: unknown[]) {
		return this.value[renewSymbol](publicationName, params);
	}

	subscribe() {
		return this.value[subscribeSymbol]();
	}

	unsubscribe() {
		return this.value[unsubscribeSymbol]();
	}

	render() {
		return this.props.children?.(this.isActive, this.value) || null;
	}

	handleUpdate() {
		this.props.onUpdate?.(this.value);
		this.forceUpdate();
	}

	componentDidMount() {
		this.subscribe();
	}

	componentDidUpdate() {
		const key = getKey(this.props);

		if (this.#key !== key) {
			this.#key = key;
			this.renew(this.props.publication, this.props.params);
		}
	}

	componentWillUnmount() {
		this.unsubscribe();
	}

	static defaultProps = {
		params: [],
	};

	static bindTo = Subscription.bindTo;
}
