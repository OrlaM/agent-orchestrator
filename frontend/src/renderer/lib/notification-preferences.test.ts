import { describe, expect, it } from "vitest";
import {
	NOTIFICATION_KINDS,
	allowsEveryNotification,
	isNotificationAllowed,
	isSourceAllowed,
	notificationKind,
	remoteNotificationSource,
	withRevampKinds,
	type NotificationPreferences,
} from "./notification-preferences";

const everything: NotificationPreferences = { enabled: true, filters: { mutedKinds: [], mutedSources: [] } };

describe("notification preferences", () => {

	it("files a type nobody named yet under other", () => {
		expect(notificationKind("brand_new_type")).toBe("other");
		expect(NOTIFICATION_KINDS.at(-1)?.id).toBe("other");
	});

	it("offers no kind that nothing sends", () => {
		// No daemon or AO Cloud notification has the type ci_failed (a session
		// status, not a notification), so a "CI failed" switch would gate nothing.
		expect(NOTIFICATION_KINDS.map((kind) => kind.id)).not.toContain("ci_failed");
		for (const kind of NOTIFICATION_KINDS) {
			if (kind.id !== "other") expect(kind.types.length, kind.id).toBeGreaterThan(0);
		}
	});

	it("gates kindless announcements by source alone", () => {
		expect(isSourceAllowed(everything, "remote:host-b")).toBe(true);
		expect(isSourceAllowed({ enabled: true, filters: { mutedKinds: ["other"], mutedSources: [] } }, "remote:host-b")).toBe(true);
		expect(isSourceAllowed({ enabled: true, filters: { mutedKinds: [], mutedSources: ["remote:host-b"] } }, "remote:host-b")).toBe(false);
		expect(isSourceAllowed({ ...everything, enabled: false }, "remote:host-b")).toBe(false);
	});

	it("allows everything until something is turned off", () => {
		expect(allowsEveryNotification(everything)).toBe(true);
		expect(isNotificationAllowed(everything, "needs_input", "local")).toBe(true);
		expect(isNotificationAllowed(everything, "brand_new_type", remoteNotificationSource("host-a"))).toBe(true);
	});

	it("ignores muted kinds and machines, and everything while notifications are off", () => {
		const preferences: NotificationPreferences = {
			enabled: true,
			filters: { mutedKinds: ["pr_merged", "other"], mutedSources: ["remote:host-a"] },
		};
		expect(allowsEveryNotification(preferences)).toBe(false);
		expect(isNotificationAllowed(preferences, "pr_merged", "remote:host-b")).toBe(false);
		expect(isNotificationAllowed(preferences, "brand_new_type", "remote:host-b")).toBe(false);
		// The daemon keeps its own switches for orchestrator messages.
		expect(isNotificationAllowed(preferences, "orchestrator_message", "local")).toBe(true);
		expect(isNotificationAllowed(preferences, "orchestrator_message", "remote:host-a")).toBe(false);
		expect(isNotificationAllowed(preferences, "needs_input", "remote:host-a")).toBe(false);
		expect(isNotificationAllowed(preferences, "needs_input", "remote:host-b")).toBe(true);
		expect(isNotificationAllowed({ ...everything, enabled: false }, "needs_input", "local")).toBe(false);
		expect(allowsEveryNotification({ ...everything, enabled: false })).toBe(false);
	});

	it("keeps a session's replies out while the Notifications revamp is off", () => {
		const off = withRevampKinds(everything, false);
		expect(isNotificationAllowed(off, "turn_finished", "local")).toBe(false);
		expect(isNotificationAllowed(off, "needs_input", "local")).toBe(true);
		// Counts then subtract the hidden rows instead of trusting the servers' totals.
		expect(allowsEveryNotification(off)).toBe(false);
		expect(withRevampKinds(everything, true)).toBe(everything);
		const muted: NotificationPreferences = { enabled: true, filters: { mutedKinds: ["turn_finished"], mutedSources: [] } };
		expect(withRevampKinds(muted, false)).toBe(muted);
		expect(isNotificationAllowed(withRevampKinds(muted, true), "turn_finished", "local")).toBe(false);
	});
});
