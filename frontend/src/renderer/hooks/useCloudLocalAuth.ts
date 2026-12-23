import type { CloudAccount } from "../../shared/cloud-account";
export interface LocalRegisterFields {
	email: string;
	displayName: string;
	password: string;
	orgSlug: string;
	orgName: string;
}

export interface LocalLoginFields {
	email: string;
	password: string;
}

export interface UseCloudLocalAuthResult {
	/** Whether the dev-only local sign-in surface should be shown. */
	available: boolean;
	/** Resolved loopback control-plane base URL the credentials are sent to. */
	cpUrl: string;
	register: (fields: LocalRegisterFields) => Promise<CloudAccount>;
	login: (fields: LocalLoginFields) => Promise<CloudAccount>;
}

const unavailable = async (): Promise<never> => { throw new Error("Account access is unavailable."); };

export function useCloudLocalAuth(): UseCloudLocalAuthResult {
	return { available: false, cpUrl: "", register: unavailable, login: unavailable };
}
