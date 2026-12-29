import { useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { components } from "../../api/schema";
import { clientForSessionHost } from "../lib/host-clients";
import { addProjectFolder, type RepoAddFailure, throwRepoFailures } from "../lib/repo-add";
import { workspaceQueryKeyForHost } from "./useWorkspaceQuery";

export type OrchestratorIdentityView = components["schemas"]["OrchestratorIdentityView"];
export type ProjectRepo = components["schemas"]["WorkspaceRepo"];

/** An orchestrator's objective may be up to 16 KB, a limit shared with Cloud. */
export const ORCHESTRATOR_OBJECTIVE_MAX_LENGTH = 16 * 1024;
export type EnsureChatResult = components["schemas"]["EnsureChatOrchestratorResult"];

/**
 * Where a project's orchestrator lives: this machine's daemon or a
 * self-hosted host's (hostId), or Orchestrator Cloud (cloudOrgId). The
 * orchestrator screens are the same for all three; only these hooks know the
 * difference.
 */
export type OrchestratorTarget = { hostId?: string; };

/** A stable key for the target, for query keys. */
export function orchestratorTargetKey(target: OrchestratorTarget): string {
	return target.hostId ?? "local";
}

export const projectReposQueryKey = (projectId: string, target: OrchestratorTarget = {}) => ["project-repos", orchestratorTargetKey(target), projectId] as const;

/** The queries a change to a project's orchestrator makes stale, on its target. */
function invalidateProject(queryClient: ReturnType<typeof useQueryClient>, projectId: string, target: OrchestratorTarget) {
	return Promise.all([
		queryClient.invalidateQueries({ queryKey: workspaceQueryKeyForHost(target.hostId) }),
		queryClient.invalidateQueries({ queryKey: projectReposQueryKey(projectId, target) }),
	]);
}

/** A project's repos as V2 lists them. */
export function useProjectRepos(projectId: string, target: OrchestratorTarget = {}, enabled = true) {
	return useQuery({
		queryKey: projectReposQueryKey(projectId, target),
		queryFn: async (): Promise<ProjectRepo[]> => {
			const { data, error } = await clientForSessionHost(target.hostId).GET("/api/v1/projects/{id}/repos", { params: { path: { id: projectId } } });
			if (error) throw error;
			return data.repos ?? [];
		},
		enabled: enabled && Boolean(projectId),
	});
}

function useProjectWrite<TInput>(target: OrchestratorTarget, projectId: string, write: (input: TInput) => Promise<unknown>) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: write,
		onSuccess: () => invalidateProject(queryClient, projectId, target),
	});
}

/** Edits the orchestrator's identity: any of name, color, objective and set-up state. */
export function useSetOrchestratorIdentity(projectId: string, target: OrchestratorTarget = {}) {
	return useProjectWrite(target, projectId, async (body: components["schemas"]["SetOrchestratorIdentityInput"]) => {
		const { data, error } = await clientForSessionHost(target.hostId).PATCH("/api/v1/projects/{id}/identity", { params: { path: { id: projectId } }, body });
		if (error) throw error;
		return data;
	});
}

/**
 * Adds a repo: a folder from anywhere on that host's disk, or, for a cloud
 * project, a repository the organization's GitHub App grants (its id).
 */
export function useAddProjectRepo(projectId: string, target: OrchestratorTarget = {}) {
	return useProjectWrite(target, projectId, async (pathOrRepositoryId: string) => {
		const { data, error } = await clientForSessionHost(target.hostId).POST("/api/v1/projects/{id}/repos", { params: { path: { id: projectId } }, body: { path: pathOrRepositoryId } });
		if (error) throw error;
		return data;
	});
}

/** Removes a repo; live sessions keep their checkout. */
export function useRemoveProjectRepo(projectId: string, target: OrchestratorTarget = {}) {
	return useProjectWrite(target, projectId, async (name: string) => {
		const { data, error } = await clientForSessionHost(target.hostId).DELETE("/api/v1/projects/{id}/repos/{name}", { params: { path: { id: projectId, name } } });
		if (error) throw error;
		return data;
	});
}

const ENSURE_CHAT_POLL_MS = 2_000;

/**
 * Brings the project's orchestrator to Chat and keeps asking while a switch
 * runs or the orchestrator is busy. The daemon (or the control plane) does
 * the work; asking again joins a switch already under way. A cloud project
 * that names no orchestrator agent starts one on the agent cloud
 * orchestrators prefer.
 */
export function useEnsureChatOrchestrator(projectId: string, target: OrchestratorTarget = {}, enabled = true) {
	const queryClient = useQueryClient();
	return useQuery({
		queryKey: ["ensure-chat", orchestratorTargetKey(target), projectId],
		queryFn: async (): Promise<EnsureChatResult> => {
			const { data, error } = await clientForSessionHost(target.hostId).POST("/api/v1/projects/{id}/orchestrator/ensure-chat", { params: { path: { id: projectId } } });
			if (error) throw error;
			if (data.state === "ready") void queryClient.invalidateQueries({ queryKey: workspaceQueryKeyForHost(target.hostId) });
			return data;
		},
		enabled: enabled && Boolean(projectId),
		retry: false,
		refetchOnWindowFocus: false,
		refetchInterval: (query) => {
			const state = query.state.data?.state;
			return state === "switching" || state === "waiting" ? ENSURE_CHAT_POLL_MS : false;
		},
	});
}

/**
 * A new orchestrator's name, look token and, when one was picked or written, its objective. A picked ready objective
 * keeps its setup even when the user adds to its text.
 */
export type NewOrchestratorInput = { name: string; color: string; objective?: string; objectiveTemplate?: string };

/**
 * Creates a project for a new orchestrator: an Orchestrator-owned root with no
 * repos yet, and its identity already set up in the chosen look. Resolves to the
 * project's id. hostId makes it on that self-hosted machine.
 */
export function useCreateOrchestratorProject(hostId?: string) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async ({ name, color, objective, objectiveTemplate }: NewOrchestratorInput) => {
			const template = objectiveTemplate ? { objectiveTemplate } : {};
			const { data, error } = await clientForSessionHost(hostId).POST("/api/v1/projects", {
				body: { path: "", name, repos: [], config: { identity: { color, setUp: true, ...(objective ? { objective, ...template } : {}) } } },
			});
			if (error) throw error;
			return data.project.id;
		},
		onSuccess: () => queryClient.invalidateQueries({ queryKey: workspaceQueryKeyForHost(hostId) }),
	});
}

/**
 * Adds the repos picked in the New orchestrator pop-up to the orchestrator it
 * just made: folders by path on the machine it runs on (this computer, or
 * hostId), or, in Cloud, repositories the
 * organization's GitHub App grants, by URL.
 */
export function useAddNewOrchestratorRepos(hostId?: string) {
	const queryClient = useQueryClient();
	// What earlier tries added, folders by path with their repo name and repositories by URL. A retry takes out the
	// ones no longer picked, and never a repo something else added to the project meanwhile.
	const addedFolders = useRef(new Map<string, string>());
	return async (projectId: string, paths: readonly string[]) => {
		// Every repo is tried, so one that fails leaves the others in; a retry adds only the rest.
		const failures: RepoAddFailure[] = [];
		const daemon = clientForSessionHost(hostId);
		const dropped = [...addedFolders.current].filter(([path]) => !paths.includes(path));
		if (dropped.length) {
			const { data, error } = await daemon.GET("/api/v1/projects/{id}/repos", { params: { path: { id: projectId } } });
			if (error) throw error;
			for (const [path, name] of dropped) {
				if (data.repos?.some((repo) => repo.name === name)) {
					const { error: removeError } = await daemon.DELETE("/api/v1/projects/{id}/repos/{name}", { params: { path: { id: projectId, name } } });
					if (removeError) throw removeError;
				}
				addedFolders.current.delete(path);
			}
		}
		for (const path of paths) {
			try {
				const { added, name } = await addProjectFolder(projectId, path, hostId);
				if (added && name) addedFolders.current.set(path, name);
			} catch (error) {
				failures.push({ repo: path, error });
			}
		}
		await queryClient.invalidateQueries({ queryKey: workspaceQueryKeyForHost(hostId) });
		throwRepoFailures(failures, paths.length);
		return;
	};
}
