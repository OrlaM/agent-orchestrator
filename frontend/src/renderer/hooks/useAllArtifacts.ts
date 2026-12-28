import { useMemo } from "react";
import type { SessionArtifact } from "../types/workspace";
import { useTranslation } from "react-i18next";
import {
	groupArtifactsByProject,
	withKeptArtifacts,
	} from "../lib/artifacts";
import { useShellMaybe } from "../lib/shell-context";
import { useKeptArtifacts } from "./useKeptArtifacts";
import { useRemoteWorkspaces, useWorkspaceQuery } from "./useWorkspaceQuery";

/**
 * Every artifact this person can see, grouped by project: this computer's,
 * its remote hosts', Cloud's, the kept ones of deleted sessions and removed
 * projects, and the links other people shared with them (last, as one group).
 * The Artifacts page, the composer's artifact picker and the command palette
 * all read this one list, so they never disagree. Each source is a cached
 * query, so a second reader costs no request.
 */
export function useAllArtifacts({ enabled = true }: {
	/**
	 * Off, nothing is read or reconciled and no update re-renders the caller:
	 * the groups come from whatever is cached. For a surface that stays
	 * mounted while hidden (the command palette).
	 */
	enabled?: boolean;
} = {}) {
	const { t } = useTranslation();
	const workspaceQuery = useWorkspaceQuery({ subscribed: enabled });
	const workspaces = workspaceQuery.data;
	// Every saved remote host, so an offline host's last list still shows.
	const remoteHosts = useShellMaybe()?.remoteHosts;
	const remoteHostIds = useMemo(() => remoteHosts?.map((host) => host.hostId), [remoteHosts]);
	const remote = useRemoteWorkspaces({ cachedHostIds: remoteHostIds, subscribed: enabled, enabled });
	const remoteWorkspaces = remote.data;
	const hostLabels = useMemo(() => new Map((remoteHosts ?? []).map((host) => [host.hostId, host.label])), [remoteHosts]);
	const orchestratorTitle = t("shell.orchestrator");
	// Artifacts kept after their session was deleted or their project removed.
	const keptQuery = useKeptArtifacts(enabled);
	const kept = keptQuery.data;
	const noProjectName = t("artifacts.noProject");
	const groups = useMemo(() => {
		return withKeptArtifacts(groupArtifactsByProject([...(workspaces ?? []), ...remoteWorkspaces], orchestratorTitle), kept, workspaces ?? [], noProjectName);
	}, [workspaces, remoteWorkspaces, orchestratorTitle, kept, noProjectName]);
	// Every session file, not only deliverables: path-kept notes are matched against all of them.
	const sessionFiles = useMemo(() => {
		const files = new Map<string, readonly SessionArtifact[]>();
		for (const workspace of [...(workspaces ?? []), ...remoteWorkspaces]) {
			for (const session of workspace.sessions) files.set(`${workspace.hostId ?? ""}\u0000${session.id}`, session.artifactFiles ?? []);
		}
		return files;
	}, [workspaces, remoteWorkspaces]);
	// A source still on its first read: its artifacts are not in the groups yet.
	const pending = enabled && (workspaceQuery.isLoading || keptQuery.isLoading || remote.pendingHostIds.length > 0);
	return { groups, pending, workspaceQuery, workspaces, remote, remoteHosts, hostLabels, sessionFiles };
}
