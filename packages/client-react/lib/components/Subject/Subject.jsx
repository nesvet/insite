import { clsx } from "clsx";
import { Component } from "react";
import { createStyles } from "$styles";
import { Avatar } from "./Avatar";
import { Details } from "./Details";
import { sizes } from "./styles";
import { subscribe, unsubscribe } from "./subscriptions";

const classes = createStyles(
	({ spacing }) => ({
		root: {
			display: "flex",
			flexWrap: "nowrap",
			alignItems: "center",
		},

		vertical: {
			flexDirection: "column",
		},

		...Object.fromEntries(
			Object.entries(sizes).map(([key, value]) => [
				key,
				{
					gap: spacing(0.75) + Math.floor(value / 20) * spacing(0.25),
				},
			]),
		),
	}),
	"Subject",
);

export class Subject extends Component {
	render() {
		const {
			className,
			classes: classesProp,
			vertical,
			for: subject = {},
			name = true,
			title = true,
			job = true,
			avatar = true,
			details = true,
			size = "m",
			online = true,
			tooltip = false,
			AvatarProps,
			DetailsProps,
			disableAutoUpdate,
			children,
			...restProps
		} = this.props;

		return (
			<div
				className={clsx(
					classes.root,
					vertical && classes.vertical,
					classes[size],
					classesProp?.root,
					className,
				)}
				{...restProps}
			>
				{avatar &&
					(avatar === true ? (
						<Avatar
							className={classes.avatar}
							classes={classesProp}
							disableAutoUpdate
							for={subject}
							size={size}
							tooltip={tooltip}
							online={online}
							{...AvatarProps}
						/>
					) : (
						avatar
					))}
				{details && (
					<Details
						className={classes.details}
						classes={classesProp}
						name={name}
						disableAutoUpdate
						for={subject}
						job={job}
						size={size}
						title={title}
						vertical={vertical}
						{...DetailsProps}
					/>
				)}
				{children}
			</div>
		);
	}

	componentDidMount() {
		const { disableAutoUpdate, subject } = this.props;

		if (!disableAutoUpdate && subject?._id) subscribe(this);
	}

	componentWillUnmount() {
		unsubscribe(this);
	}

	// biome-ignore lint/style/useNamingConvention: the part is a component
	static Avatar = Avatar;

	// biome-ignore lint/style/useNamingConvention: the part is a component
	static Details = Details;
}
