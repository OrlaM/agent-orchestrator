import { renderHook } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { useUiStore } from "../stores/ui-store";
import type { WorkspaceSummary } from "../types/workspace";
import { projectAvatarKey, useProjectAvatars } from "./useProjectAvatars";

afterEach(() => {
	useUiStore.setState({ projectAvatars: false });
	window.localStorage.clear();
});

it("never returns a network source even for saved project avatars", () => {
	const local = { id: "one", name: "one", path: "/local", sessions: [] } as WorkspaceSummary;
	const remote = { ...local, hostId: "two" };
	const url = "https://avatars.example/user";
	localStorage.setItem("ao.projectAvatarUrls", JSON.stringify({ one: url, [projectAvatarKey(remote)]: "other" }));
	localStorage.setItem("ao.projectAvatarCache", JSON.stringify({ [url]: url, other: "data:image/png;base64,eA==" }));
	useUiStore.setState({ projectAvatars: true });
	const { result } = renderHook(() => useProjectAvatars([local, remote]));
	expect([...result.current]).toEqual([[projectAvatarKey(remote), "data:image/png;base64,eA=="]]);
});
