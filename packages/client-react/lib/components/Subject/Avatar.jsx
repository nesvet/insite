import { borders, classes, styles } from "./avatarStyles";
import { OrgAvatar } from "./OrgAvatar";
import { sizes } from "./styles";
import { UserAvatar } from "./UserAvatar";

export function Avatar(props) {
	return props.for?.isOrg ? (
		<OrgAvatar {...props} />
	) : (
		<UserAvatar {...props} />
	);
}

Avatar.sizes = sizes;

Avatar.borders = borders;

Avatar.styles = styles;

Avatar.classes = classes;
