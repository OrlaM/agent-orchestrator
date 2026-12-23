import { isShareLink, shareSheetOpen, shareWaiting } from "./shareLink";
const AUTH_CALLBACK = /^(?:ao-app|aomobile):\/\/\/?(?:callback|agent-login)(?:[/?#]|$)/i;

export function isAuthCallback(path: string): boolean {
	return AUTH_CALLBACK.test(path);
}

/**
 * Keeps the sign-in redirect out of navigation. A warm link is ignored because
 * openAuthSessionAsync already consumed it; a cold start (the OS reclaimed the
 * app during sign-in) opens the app normally.
 */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | null {
	if (isShareLink(path)) {
		if (!shareSheetOpen()) return "/share";
		// The sheet already open reads it: a share can arrive with the app active,
		// so no return to the foreground would tell it to.
		shareWaiting();
		return null;
	}
	if (isAuthCallback(path) || /^(?:(?:ao-app|aomobile):\/\/)?\/?(?:shared-artifact|share\/|cloud\/)/i.test(path)) return initial ? "/" : null;
	return path;
}
