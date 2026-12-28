import { act, renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAddNewOrchestratorRepos, useCreateOrchestratorProject } from "./useProjectBot";

const { postMock, getMock, deleteMock, hostPost } = vi.hoisted(() => ({ postMock: vi.fn(), deleteMock: vi.fn(), getMock: vi.fn(), hostPost: vi.fn() }));

vi.mock("../lib/api-client", () => ({
	apiClient: { POST: postMock, GET: getMock },
	apiErrorCode: (error?: { code?: string }) => error?.code,
	apiErrorDetails: (error?: { details?: object }) => error?.details,
	apiErrorMessage: (error?: { message?: string }, fallback = "Request failed") => error?.message ?? fallback,
}));

vi.mock("../lib/host-clients", () => ({
	clientForSessionHost: (hostId?: string) => (hostId === "box" ? { POST: hostPost } : { POST: postMock, GET: getMock, DELETE: deleteMock }),
}));

function wrapper({ children }: { children: ReactNode }) {
	const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
	return createElement(QueryClientProvider, { client: queryClient }, children);
}

describe("useCreateOrchestratorProject", () => {
	beforeEach(() => postMock.mockReset());

	it("sends the new orchestrator's look as config.identity, which the daemon accepts", async () => {
		postMock.mockResolvedValue({ data: { project: { id: "nova" } } });
		const { result } = renderHook(() => useCreateOrchestratorProject(), { wrapper });
		let id: string | undefined;
		await act(async () => {
			id = await result.current.mutateAsync({ name: "Nova", color: "violet" });
		});
		expect(id).toBe("nova");
		expect(postMock).toHaveBeenCalledWith("/api/v1/projects", {
			body: { path: "", name: "Nova", repos: [], config: { identity: { color: "violet", setUp: true } } },
		});
		// The daemon refuses an unknown config key, so the retired name must not come back.
		expect(postMock.mock.calls[0][1].body.config).not.toHaveProperty("bot");
	});
});

it("makes and fills a new orchestrator on the self-hosted machine given, never here", async () => {
	postMock.mockReset();
	getMock.mockReset();
	hostPost.mockResolvedValue({ data: { project: { id: "nova" } } });
	const { result } = renderHook(() => ({
		create: useCreateOrchestratorProject("box"),
		addRepos: useAddNewOrchestratorRepos("box"),
	}), { wrapper });
	await act(async () => {
		const id = await result.current.create.mutateAsync({ name: "Nova", color: "violet" });
		await result.current.addRepos(id, ["/srv/api"]);
	});
	expect(hostPost.mock.calls.map(([path]) => path)).toEqual(["/api/v1/projects", "/api/v1/projects/{id}/repos"]);
	expect(postMock).not.toHaveBeenCalled();
	expect(getMock.mock.calls.filter(([path]) => path !== "/api/v1/settings")).toEqual([]);
});

it("adds folders that share a name, and the rest when one is refused, then names the refused one", async () => {
	const joined: { name: string; path: string }[] = [];
	postMock.mockReset().mockImplementation(async (_route: string, { body }: { body: { path: string; name?: string } }) => {
		const name = body.name ?? body.path.split("/").pop()!;
		if (body.path === "/src/fork") return { error: { code: "PROJECT_REPO_ORIGIN_TAKEN", message: "Same origin as api." } };
		if (joined.some((repo) => repo.name === name)) return { error: { code: "PROJECT_REPO_NAME_TAKEN" } };
		if (joined.some((repo) => repo.path === body.path)) return { error: { code: "PROJECT_REPO_ALREADY_ADDED" } };
		joined.push({ name, path: body.path });
		return { data: {} };
	});
	const { result } = renderHook(() => useAddNewOrchestratorRepos(undefined), { wrapper });
	await expect(result.current("nova", ["/a/api", "/src/fork", "/b/api", "/src/web"])).rejects.toThrow("/src/fork: Same origin as api.");
	const all = [{ name: "api", path: "/a/api" }, { name: "api-2", path: "/b/api" }, { name: "web", path: "/src/web" }];
	expect(joined).toEqual(all);
	// The retry without it finds them all there.
	getMock.mockReset().mockResolvedValue({ data: { repos: joined.map((repo) => ({ name: repo.name, sourcePath: repo.path, origin: "added" })) } });
	await result.current("nova", ["/a/api", "/b/api", "/src/web"]);
	expect(joined).toEqual(all);
});

it("takes out only what an earlier try added once it is no longer picked, before Add later finishes", async () => {
	postMock.mockReset().mockImplementation(async (_route: string, { body }: { body: { path: string } }) => {
		if (body.path === "/src/bad") return { error: { code: "REPO_PATH_MISSING", message: "Gone." } };
		return body.path === "/src/shared" ? { error: { code: "PROJECT_REPO_ALREADY_ADDED", details: { name: "shared" } } } : { data: {} };
	});
	// docs and shared were attached by another client.
	getMock.mockReset().mockResolvedValue({ data: { repos: ["web", "docs", "shared"].map((name) => ({ name, sourcePath: `/src/${name}`, origin: "added" })) } });
	deleteMock.mockReset().mockResolvedValue({});
	const { result } = renderHook(() => useAddNewOrchestratorRepos(undefined), { wrapper });
	await expect(result.current("nova", ["/src/bad", "/src/web", "/src/shared"])).rejects.toThrow("/src/bad: Gone.");
	await result.current("nova", []);
	expect(deleteMock.mock.calls.map(([, { params }]) => params.path)).toEqual([{ id: "nova", name: "web" }]);
});
