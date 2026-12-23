export type Account = { id: string; email: string; name?: string; avatarUrl?: string };
export type AccountState =
	| { kind: "loading" }
	| { kind: "signed-out" }
	// waitingForBrowser: the person came back to the app while the sign-in was
	// still open in the browser (Android); it finishes when the browser returns.
	| { kind: "signing-in"; account?: Account; waitingForBrowser?: true }
	| { kind: "sign-in-failed"; account?: Account; message: string }
	| { kind: "signed-in"; account: Account }
	| { kind: "refreshing"; account: Account }
	| { kind: "expired"; account: Account };

/** What happened to the account, for telemetry. Never carries the person. */
export type AccountEvent =
	| { type: "signed-out"; reason: "user" | "expired" }
	| { type: "sign-in"; result: "succeeded" | "cancelled" | "failed" | "timed-out" };
type AccountListener = (account: Account | null, change?: { expired?: true }) => void;

const signedOut: AccountState = { kind: "signed-out" };

export function getAccountState(): AccountState { return signedOut; }
export function useAccountState(): AccountState { return signedOut; }
export async function loadAccountState(): Promise<AccountState> { return signedOut; }
export async function loadAccount(): Promise<Account | null> { return null; }
export async function loadPreviousAccount(): Promise<Account | null> { return null; }
export async function clearPreviousAccount(_id: string) {}
export async function signInToAccount(_options?: { resume?: boolean }): Promise<Account | null> { return null; }
export async function signOutOfAccount() {}
export async function cancelSignIn() {}
export async function completeSignInFromCallback(_url: string, _options?: { coldStart?: boolean }): Promise<Account | null> { return null; }
export async function getAccountAccessToken(): Promise<string | null> { return null; }
export function onAccountChange(_listener: AccountListener) { return () => {}; }
export function onAccountEvent(_listener: (event: AccountEvent) => void) { return () => {}; }
export function subscribeAccountState(_listener: () => void) { return () => {}; }
