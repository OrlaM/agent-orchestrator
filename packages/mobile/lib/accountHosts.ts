import type { Account } from "./account";
export { ignoreAccountHost, unignoreAccountHost } from "./accountHostPreferences";
export function cancelAccountHostSync() {}
export async function syncAccountHosts(_account: Account) {}
export async function clearAccountHosts() {}
