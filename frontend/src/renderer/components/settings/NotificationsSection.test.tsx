import { visibleGlobalSettings } from "./settingsCatalog";
import { describe, expect, it } from "vitest";
describe("the Notifications page in the rail", () => {
	const context = { diagnostics: false };

	it("is always listed, since this computer's notifications live there", () => {
		expect(visibleGlobalSettings({ ...context, notifications: true }).some((item) => item.id === "notifications")).toBe(true);
		expect(visibleGlobalSettings({ ...context, notifications: false }).some((item) => item.id === "notifications")).toBe(true);
});

});
