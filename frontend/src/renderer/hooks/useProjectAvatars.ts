import { useMemo } from "react";
import { useUiStore } from "../stores/ui-store";
import { isScratchpadWorkspace, type WorkspaceSummary } from "../types/workspace";

const cacheKey = "ao.projectAvatarCache";
// Project id -> its last avatar URL, so the first paint does not wait for
// project details.
const urlsKey = "ao.projectAvatarUrls";

function readStrings(key: string): Record<string, string> {
	try {
		const parsed: unknown = JSON.parse(window.localStorage.getItem(key) ?? "{}");
		if (!parsed || typeof parsed !== "object") return {};
		return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
	} catch {
		return {};
	}
}

export function projectAvatarKey(project: Pick<WorkspaceSummary, "id" | "hostId">): string {
	return project.hostId ? `${project.hostId}\u0000${project.id}` : project.id;
}

export function useProjectAvatars(workspaces: readonly WorkspaceSummary[]): Map<string, string> {
	const enabled = useUiStore((state) => state.projectAvatars);
	return useMemo(() => {
		const pictures = new Map<string, string>();
		if (!enabled) return pictures;
		const urls = readStrings(urlsKey);
		const cache = readStrings(cacheKey);
		for (const workspace of workspaces) {
			if (isScratchpadWorkspace(workspace)) continue;
			const key = projectAvatarKey(workspace);
			const url = urls[key];
			const image = url && cache[url];
			if (typeof image === "string" && image.startsWith("data:image/")) pictures.set(key, image);
		}
		return pictures;
	}, [enabled, workspaces]);
}
