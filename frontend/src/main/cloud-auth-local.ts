export interface LocalRegisterInput {
	cpUrl: string;
	email: string;
	displayName: string;
	password: string;
	orgSlug: string;
	orgName: string;
}

export interface LocalLoginInput {
	cpUrl: string;
	email: string;
	password: string;
}
