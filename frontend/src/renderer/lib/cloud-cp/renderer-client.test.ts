import { expect, it, vi } from "vitest";
import { cloudCpFetch, createRendererCloudCpClient } from "./renderer-client";

it("rejects hosted requests without contacting a previously configured server", async () => {
	const request = vi.spyOn(globalThis, "fetch");
	try {
		const url = "https://example.invalid";
		await expect(cloudCpFetch(url)).rejects.toThrow("unavailable");
		await expect(createRendererCloudCpClient(url).getProject("org", "project")).rejects.toThrow("unavailable");
		expect(request).not.toHaveBeenCalled();
	} finally {
		request.mockRestore();
	}
});
