import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	remove: vi.fn(async (_url: string) => undefined),
	list: vi.fn(async (): Promise<Array<{ hostId: string; url: string }>> => []),
	disconnectHost: vi.fn(async (_hostId: string) => undefined),
	refresh: vi.fn(),
}));
vi.mock("./bridge", () => ({ aoBridge: { remotes: { remove: mocks.remove, list: mocks.list } } }));
vi.mock("./host-clients", () => ({ disconnectHost: mocks.disconnectHost }));
vi.mock("../hooks/useRemoteHosts", () => ({ requestRemoteHostsRefresh: mocks.refresh }));

import { removeRemoteHost } from "./remote-host-removal";

const host = { hostId: "h_dead", url: "https://dead.example.test" };
beforeEach(() => { vi.clearAllMocks(); });

it("finishes when the host has already been removed", async () => {
	mocks.remove.mockRejectedValueOnce(new Error("Error invoking remote method 'remotes:remove': Error: Host does not belong to this account."));
	await removeRemoteHost(host);
	expect(mocks.disconnectHost).toHaveBeenCalledWith("h_dead");
	expect(mocks.refresh).toHaveBeenCalledOnce();
});

it("surfaces any other failure to forget the host here", async () => {
	mocks.remove.mockRejectedValueOnce(new Error("disk full"));
	await expect(removeRemoteHost(host)).rejects.toThrow("disk full");
	expect(mocks.refresh).not.toHaveBeenCalled();
});

it("handles both current and legacy host IDs", async () => {
	await removeRemoteHost(host);
	await removeRemoteHost({ hostId: "", url: "https://legacy.example.test" });
	expect(mocks.remove).toHaveBeenCalledTimes(2);
	expect(mocks.disconnectHost).toHaveBeenCalledOnce();
});

it("removes a host moved to a new address while the dialog was open", async () => {
	mocks.remove.mockRejectedValueOnce(new Error("Error invoking remote method 'remotes:remove': Error: Host does not belong to this account."));
	mocks.list.mockResolvedValueOnce([{ hostId: "h_dead", url: "https://moved.example.test" }]);
	await removeRemoteHost(host);
	expect(mocks.remove).toHaveBeenNthCalledWith(2, "https://moved.example.test");
	expect(mocks.refresh).toHaveBeenCalledOnce();
});

it("surfaces the refusal when the host is still saved at that same address", async () => {
	mocks.remove.mockRejectedValueOnce(new Error("Host does not belong to this account."));
	mocks.list.mockResolvedValueOnce([{ hostId: "h_dead", url: "https://dead.example.test" }]);
	await expect(removeRemoteHost(host)).rejects.toThrow("does not belong");
	expect(mocks.refresh).not.toHaveBeenCalled();
});
