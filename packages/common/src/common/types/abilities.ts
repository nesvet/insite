type CommonSchema = {
	_id: string;
	title?: string;
	description?: string;
};

export type AbilityParamItemSchema = CommonSchema;

type AbilityParamItemsSchema = CommonSchema & {
	type: "items";
	items: readonly AbilityParamItemSchema[];
	isInheritable?: boolean;
};

type AbilityParamNumberSchema = CommonSchema & {
	type: "number";
	min?: number;
	max?: number;
	isInheritable?: boolean;
};

export type AbilityParamSchema =
	AbilityParamItemsSchema | AbilityParamNumberSchema;

export type AbilitySchema = CommonSchema & {
	params?: readonly AbilityParamSchema[];
	abilities?: AbilitiesSchema;
	isInheritable?: boolean;
	top?: boolean;
};

export type AbilitiesSchema = readonly AbilitySchema[];

type SettleParam<ParamSchema extends AbilityParamSchema> =
	ParamSchema extends AbilityParamNumberSchema
		? number
		: ParamSchema extends AbilityParamItemsSchema
			? ParamSchema["items"][number]["_id"][]
			: never;

type SettleParams<A extends AbilitySchema> =
	A["params"] extends readonly AbilityParamSchema[]
		? { [P in A["params"][number] as P["_id"]]: SettleParam<P> }
		: never;

type SettleSubAbilities<A extends AbilitySchema> =
	A["abilities"] extends AbilitiesSchema
		? Partial<{
				[SubAbility in A["abilities"][number] as SubAbility["top"] extends true
					? never
					: SubAbility["_id"]]: SettleAbility<SubAbility>;
			}>
		: never;

type SettleAbility<A extends AbilitySchema> = A extends { params: unknown }
	? A extends { abilities: unknown }
		? SettleParams<A> & SettleSubAbilities<A>
		: SettleParams<A>
	: A extends { abilities: unknown }
		? SettleSubAbilities<A>
		: true;

type SettleTopLevelAbility<A extends AbilitySchema> = {
	[K in A["_id"]]: SettleAbility<A>;
};

type TakeAbilitySchema<
	A extends AbilitySchema,
	ForceTopLevel = false,
> = (A["abilities"] extends AbilitiesSchema
	? ScanAbilitySchemas<A["abilities"]>
	: object) &
	(ForceTopLevel extends true
		? SettleTopLevelAbility<A>
		: A["top"] extends true
			? SettleTopLevelAbility<A>
			: object);

export type ScanAbilitySchemas<
	Schema extends AbilitiesSchema,
	ForceTopLevel = false,
> = Partial<
	Schema extends readonly [
		infer Head extends AbilitySchema,
		...infer Tail extends AbilitiesSchema,
	]
		? ScanAbilitySchemas<Tail, ForceTopLevel> &
				TakeAbilitySchema<Head, ForceTopLevel>
		: object
>;

type BasisAbilities = {
	login?: {
		sessionsLimit: number;
	};
	inSite?: {
		users?: {
			roles?: true;
		};
	};
};

export type Abilities<Schema extends AbilitiesSchema> = BasisAbilities &
	ScanAbilitySchemas<Schema, true>;
