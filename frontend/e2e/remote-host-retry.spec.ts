import { expect, test, type Page } from "@playwright/test";
import { installFakeAgent } from "./support/fake-bridge";

const DEAD = { hostId: "h_dead", label: "Old Mac", url: "https://h-dead.e2e.test:443" };

type Lab = { connects: number; removed: string[]; deleteStatus: number };

async function openWithDeadHost(page: Page, deleteStatus = 204) {
	await page.emulateMedia({ reducedMotion: "reduce" });
	await installFakeAgent(page, { projectId: "local-proj", projectName: "local-proj" });
	await page.addInitScript(({ dead, deleteStatus }) => {
		const lab: Lab = { connects: 0, removed: [], deleteStatus };
		(window as unknown as { __lab: Lab }).__lab = lab;
		let listed = [dead];
		const ao = (window as unknown as { ao: Record<string, Record<string, unknown>> }).ao;
		Object.assign(ao.remotes, {
			list: async () => listed,
			// What Electron hands the renderer when remotes:connect rejects.
			connect: async (url: string) => {
				lab.connects += 1;
				throw new Error(`Error invoking remote method 'remotes:connect': Error: host ${url} is offline`);
			},
			remove: async (url: string) => {
				if (lab.deleteStatus !== 204) throw new Error("Could not save remote hosts");
				lab.removed.push(url);
				listed = listed.filter((host) => host.url !== url);
			},
		});
	}, { dead: DEAD, deleteStatus });
	await page.goto("/");
	await expect(page.getByRole("button", { name: `Retry ${DEAD.label}` })).toBeVisible();
}

const lab = (page: Page) => page.evaluate(() => (window as unknown as { __lab: Lab }).__lab);

test("Retry on an unreachable host shows it tried and why it failed @T0", async ({ page }, testInfo) => {
	await openWithDeadHost(page);
	const sidebar = page.locator('[data-host-id="h_dead"]');
	await expect(page.getByTestId("remote-host-failure")).toHaveCount(0);
	await page.screenshot({ path: testInfo.outputPath("1-offline-row.png") });
	const before = (await lab(page)).connects;

	await page.getByRole("button", { name: `Retry ${DEAD.label}` }).click();
	// The connect failed at once, but the click visibly registers.
	await expect(sidebar.getByRole("button", { name: /Connecting/ })).toBeVisible();
	await page.screenshot({ path: testInfo.outputPath("2-connecting.png") });

	await expect(page.getByTestId("remote-host-failure")).toHaveText(`Couldn't reach ${DEAD.label}. It isn't answering at its address. Check that the machine is on and Orchestrator is running there.`);
	await expect(page.getByRole("button", { name: `Retry ${DEAD.label}` })).toBeEnabled();
	expect((await lab(page)).connects).toBeGreaterThan(before);
	await page.screenshot({ path: testInfo.outputPath("3-failure-reason.png") });

	// A second Retry tries again and says so again.
	const afterFirst = (await lab(page)).connects;
	await page.getByRole("button", { name: `Retry ${DEAD.label}` }).click();
	await expect(page.getByTestId("remote-host-failure")).toHaveCount(0);
	await expect(page.getByTestId("remote-host-failure")).toBeVisible();
	expect((await lab(page)).connects).toBeGreaterThan(afterFirst);
});

test("an unreachable host can be removed from its row @T0", async ({ page }, testInfo) => {
	await openWithDeadHost(page);
	await page.locator('[data-host-id="h_dead"]').hover();
	await page.getByRole("button", { name: `Actions for ${DEAD.label}` }).click();
	await expect(page.getByRole("menuitem", { name: "Remote hosts" })).toBeVisible();
	await page.screenshot({ path: testInfo.outputPath("4-row-menu.png") });
	await page.getByRole("menuitem", { name: `Remove ${DEAD.label}` }).click();
	const dialog = page.getByRole("dialog", { name: `Remove ${DEAD.label}?` });
	await expect(dialog).toBeVisible();
	await page.screenshot({ path: testInfo.outputPath("5-remove-confirm.png") });
	await dialog.getByRole("button", { name: "Remove" }).click();
	await expect(dialog).toHaveCount(0);
	await expect(page.getByRole("button", { name: `Retry ${DEAD.label}` })).toHaveCount(0);
	expect(await lab(page)).toMatchObject({ removed: [DEAD.url] });
	await page.screenshot({ path: testInfo.outputPath("6-removed.png") });
});

test("a failed local removal keeps the host and says why @T0", async ({ page }) => {
	await openWithDeadHost(page, 503);
	await page.locator('[data-host-id="h_dead"]').hover();
	await page.getByRole("button", { name: `Actions for ${DEAD.label}` }).click();
	await page.getByRole("menuitem", { name: `Remove ${DEAD.label}` }).click();
	const dialog = page.getByRole("dialog", { name: `Remove ${DEAD.label}?` });
	await dialog.getByRole("button", { name: "Remove" }).click();
	await expect(dialog.getByRole("alert")).toContainText("Could not save remote hosts");
	expect((await lab(page)).removed).toEqual([]);
	await dialog.getByRole("button", { name: "Cancel" }).click();
	await expect(page.getByRole("button", { name: `Retry ${DEAD.label}` })).toBeVisible();
});
