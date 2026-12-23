import type { CloudAccount } from "../../shared/cloud-account";

export type { CloudAccount };

export type CloudSessionStatus = "loading" | "authenticated" | "unauthenticated";

export interface UseCloudSessionResult {
  configured: boolean;
  session: CloudAccount | null;
  status: CloudSessionStatus;
  signIn: (returnTo?: string) => void;
  signOut: () => Promise<void>;
  /** Signs out only `account`; false when another account is signed in instead. */
  signOutAccount: (account: string) => Promise<boolean>;
}

export function isCloudSignInConfigured(): boolean {
	return false;
}

const local: UseCloudSessionResult = {
	configured: false,
	session: null,
	status: "unauthenticated",
	signIn: () => {},
	signOut: async () => {},
	signOutAccount: async () => false,
};

export function useCloudSession(): UseCloudSessionResult {
	return local;
}
