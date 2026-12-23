import { describe, expect, it, vi } from "vitest";

import { redirectSystemPath } from "./auth-callback-intent";
import { holdNewTaskPage, onShareWaiting, takeSharesHere } from "./shareLink";


describe("redirectSystemPath", () => {
	it("drops the Android sign-in redirect while the app is running", () => {
		for (const path of [
			"ao-app://callback?code=01M6&state=4ed2",
			"aomobile://callback?code=01M6&state=4ed2",
			"ao-app:///callback?code=01M6",
			"ao-app://callback",
		]) {
			expect(redirectSystemPath({ path, initial: false })).toBeNull();
		}
	});

	it("opens the app normally when the redirect cold-starts it", () => {
		expect(redirectSystemPath({ path: "ao-app://callback?code=01M6&state=4ed2", initial: true })).toBe("/");
	});

	it("leaves every other link untouched", () => {
		for (const path of ["aomobile://session/abc", "aomobile://callbacks", "aomobile://pair?code=x", "/notifications"]) {
			expect(redirectSystemPath({ path, initial: false })).toBe(path);
			expect(redirectSystemPath({ path, initial: true })).toBe(path);
		}
	});

	it("opens a share in the Share to sheet, or the one already open", () => {
		expect(redirectSystemPath({ path: "aomobile://expo-sharing", initial: true })).toBe("/share");
		// An open New task page no longer keeps the sheet from opening.
		const releasePage = holdNewTaskPage();
		expect(redirectSystemPath({ path: "aomobile://expo-sharing", initial: false })).toBe("/share");
		releasePage();
		const release = takeSharesHere();
		const waiting = vi.fn();
		const stop = onShareWaiting(waiting);
		expect(redirectSystemPath({ path: "aomobile://expo-sharing", initial: false })).toBeNull();
		expect(waiting).toHaveBeenCalledTimes(1);
		stop();
		release();
		expect(redirectSystemPath({ path: "aomobile://expo-sharing", initial: false })).toBe("/share");
	});

	it("drops a coding-agent sign-in's return link the same way", () => {
		expect(redirectSystemPath({ path: "ao-app://agent-login", initial: false })).toBeNull();
		expect(redirectSystemPath({ path: "ao-app://agent-login", initial: true })).toBe("/");
	});
});
