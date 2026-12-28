import { markApiError } from "../lib/reported-errors";
import { type QueryClient, replaceEqualDeep, useQueries, useQuery, useQueryClient, type Query } from "@tanstack/react-query";
import { useRemoteUnpinStore, withRemoteUnpins } from "../stores/remote-unpin-store";
import type { TraySessionEntry } from "../../shared/tray";
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useStableArray } from "./useStable";
import type { components } from "../../api/schema";
import { apiClient, apiErrorCode, hasTrustedApiBaseUrl } from "../lib/api-client";
import { mockWorkspaces } from "../lib/mock-data";
import { usesPreviewWorkspaceData } from "../lib/preview-mode";
import { toReviewerHarnessId } from "../lib/reviewer-harnesses";
import { aoBridge } from "../lib/bridge";
import { withQueryFields } from "../lib/query-result";
import { refetchWhenOlderThan } from "../lib/refetch-when-older-than";
import { getEventsConnectionState } from "../lib/events-connection";
import { clientForHost } from "../lib/host-clients";
import { useConnectedHosts } from "./useHostConnection";
import { requestRemoteHostCheck } from "./useRemoteHosts";
import { applyOptimisticSessionKills, optimisticSessionKillsVersion, subscribeOptimisticSessionKills } from "./optimistic-session-kills";
import { applyOptimisticProjectRemovals, optimisticProjectRemovalsVersion, subscribeOptimisticProjectRemovals } from "./optimistic-project-removals";
import { renameReadStarted, useOptimisticRenamesVersion } from "./optimistic-renames";
import {
	applyOptimisticSessionTitles,
	applyOptimisticSessionViewTitles,
	withOptimisticSessionTitle,
} from "./optimistic-session-titles";
import { appI18n } from "../i18n";
import {
	type PRState,
	type PullRequestFacts,
	type SessionArtifact,
	toAgentProvider,
	toKanbanColumn,
	toProjectKind,
	toSessionActivity,
	toSessionStatus,
	newestActiveOrchestrator,
	attentionZone,
	workerSessions,
	type WorkspaceSession,
	type WorkspaceSummary,
	STANDALONE_PROJECT_KIND,
	STANDALONE_WORKSPACE_ID,
} from "../types/workspace";

function standaloneWorkspaceName(): string {
	return appI18n.t("standalone.workspaceName");
}

export function standaloneWorkspace(sessions: WorkspaceSession[]): WorkspaceSummary {
	return {
		id: STANDALONE_WORKSPACE_ID,
		name: standaloneWorkspaceName(),
		kind: STANDALONE_PROJECT_KIND,
		path: "Not attached to a project",
		sessions,
	};
}

function placeStandaloneWorkspaceLast(workspaces: WorkspaceSummary[]): WorkspaceSummary[] {
	const standalone = workspaces.find((workspace) => workspace.id === STANDALONE_WORKSPACE_ID);
	if (!standalone) return workspaces;
	return [...workspaces.filter((workspace) => workspace.id !== STANDALONE_WORKSPACE_ID), standalone];
}

function toPullRequestFacts(pr: components["schemas"]["SessionPRFacts"]): PullRequestFacts {
	return {
		url: pr.url,
		number: pr.number,
		state: pr.state as PRState,
		ci: pr.ci,
		review: pr.review,
		mergeability: pr.mergeability,
		reviewComments: pr.reviewComments,
		updatedAt: pr.updatedAt,
		...(pr.stackParent ? { stackParent: pr.stackParent } : {}),
	};
}

export function toSessionArtifact(artifact: components["schemas"]["SessionArtifact"]): SessionArtifact {
	return {
		...(artifact.id ? { id: artifact.id } : {}),
		kind: artifact.kind,
		name: artifact.name,
		path: artifact.path,
		previewUrl: artifact.previewUrl,
		rawUrl: artifact.rawUrl,
		inlineUrl: artifact.inlineUrl,
		size: artifact.size,
		updatedAt: artifact.updatedAt,
		registered: artifact.registered,
		...(artifact.previousPaths?.length ? { previousPaths: artifact.previousPaths } : {}),
	};
}

export function toWorkspaceSession(
	session: components["schemas"]["ControllersSessionView"],
	project: Pick<WorkspaceSummary, "id" | "name">,
): WorkspaceSession {
	const statusReadiness = session.statusReadiness ?? "ready";
	const status = statusReadiness === "ready" ? toSessionStatus(session.status, session.isTerminated) : "unknown";
	const scmStatus = session.scmStatus ? toSessionStatus(session.scmStatus) : undefined;
	const kanbanColumn = toKanbanColumn(session.kanbanColumn, status);
	const activity = statusReadiness === "ready" ? toSessionActivity(session.activity) : undefined;
	if (statusReadiness === "ready" && status === "unknown") reportUnknownSessionField("status", session.status);
	if (statusReadiness === "ready" && (!activity || activity.state === "unknown")) {
		reportUnknownSessionField("activity", session.activity?.state);
	}
	return {
		id: session.id,
		url: session.url,
		terminalHandleId: session.terminalHandleId,
		terminalGeneration: session.terminalGeneration,
		workspaceId: project.id,
		workspaceName: project.name,
		title: session.terminalTitle ?? session.displayName ?? session.issueId ?? session.id,
		issueId: session.issueId,
		provider: toAgentProvider(session.harness),
		roleAgent: session.roleAgent ? toAgentProvider(session.roleAgent) : undefined,
		reviewerHarness: toReviewerHarnessId(session.reviewerHarness),
		reviewerConfig: session.reviewerConfig
			? {
					model: session.reviewerConfig.model ?? undefined,
					mode: session.reviewerConfig.mode ?? undefined,
					effort: session.reviewerConfig.effort ?? undefined,
					permissions: session.reviewerConfig.permissions ?? undefined,
				}
			: undefined,
		autoReviewEnabled: session.autoReviewEnabled ?? false,
		kind: session.kind === "orchestrator" ? "orchestrator" : session.kind === "worker" ? "worker" : undefined,
		mode: session.mode === "chat" ? "chat" : "tui",
		branch: session.branch || undefined,
		status,
		scmStatus,
		kanbanColumn,
		displayStatus: session.displayStatus || undefined,
		statusReadiness,
		provisionState: session.provisionState,
		...(typeof session.workspacePublished === "boolean" ? { workspacePublished: session.workspacePublished } : {}),
		provisionError: session.provisionError || undefined,
		provisionSteps: session.provisionSteps?.map((step) => ({
			id: step.id,
			status: step.status,
			startedAt: step.startedAt ?? undefined,
			endedAt: step.endedAt ?? undefined,
		})),
		branchState: session.branchState,
		branchNaming: session.branchNaming,
		staleBinary: session.staleBinary ? { version: session.staleBinary.version, since: session.staleBinary.since, switchFailedAt: session.staleBinary.switchFailedAt ?? undefined } : undefined,
		isTerminated: session.isTerminated,
		workspaceCleanup: session.workspaceCleanup,
		workspaceCleanupReportOnly: session.workspaceCleanupReportOnly,
		chatProviderPreserved: session.chatProviderPreserved,
		needsResume: session.needsResume,
		terminateOnPrMerge: session.terminateOnPrMerge ?? (session.kind === "worker"),
		autoInjectReview: session.autoInjectReview ?? true,
		autoInjectCI: session.autoInjectCI ?? true,
		...(session.movedTo ? { movedTo: { orgId: session.movedTo.orgId, sessionId: session.movedTo.sessionId, at: session.movedTo.at } } : {}),
		...(session.moveStarted ? { moveStarted: session.moveStarted } : {}),
		...(session.ownerName ? { ownerName: session.ownerName } : {}),
		...(session.parentSessionId ? { parentSessionId: session.parentSessionId } : {}),
		createdAt: session.createdAt,
		updatedAt: session.updatedAt,
		lastUserMessageAt: session.lastUserMessageAt ?? undefined,
		lastInteractionAt: session.lastInteractionAt ?? undefined,
		replyAt: session.replyAt ?? undefined,
		unread: session.unread,
		latestMessage: session.latestMessage || undefined,
		activity,
		previewUrl: session.previewUrl,
		previewRevision: session.previewRevision,
		isPinned: session.isPinned ?? false,
		pinnedAt: session.pinnedAt ?? undefined,
		prs: (session.prs ?? []).map(toPullRequestFacts),
		outputType: session.outputType,
		...(session.requestedOutput ? { requestedOutput: session.requestedOutput } : {}),
		artifactFiles: session.artifactFiles?.map(toSessionArtifact),
	};
}

export const workspaceQueryKey = ["workspaces"] as const;
export const remoteWorkspaceQueryKey = (hostId: string) => ["remote-workspaces", hostId] as const;
export const workspaceQueryKeyForHost = (hostId?: string) => hostId ? remoteWorkspaceQueryKey(hostId) : workspaceQueryKey;
export const remoteProjectsQueryKey = (hostId: string) => [...remoteWorkspaceQueryKey(hostId), "projects"] as const;
export const remoteSessionsQueryKey = (hostId: string) => [...remoteWorkspaceQueryKey(hostId), "sessions"] as const;

export async function markSessionArchived(queryClient: QueryClient, sessionId: string, hostId?: string) {
	await Promise.all([
		queryClient.cancelQueries({ queryKey: workspaceQueryKeyForHost(hostId), exact: true }),
		!hostId && queryClient.cancelQueries({ queryKey: ["session", sessionId], exact: true }),
	]);
	const archive = (session: WorkspaceSession): WorkspaceSession =>
		(session.id === sessionId) && !session.isTerminated ? { ...session, isTerminated: true } : session;
	queryClient.setQueryData<WorkspaceSummary[]>(workspaceQueryKeyForHost(hostId), (workspaces) =>
		workspaces?.map((workspace) => ({ ...workspace, sessions: workspace.sessions.map(archive) })),
	);
	if (!hostId) {
		queryClient.setQueryData<WorkspaceSession>(["session", sessionId], (session) => session && archive(session));
	}
}

const lastRemoteHealthRecheck = new Map<string, number>();

function recheckRemoteHost(hostId: string, status?: number): void {
	// 530: Cloudflare answers for a fixed address whose machine is offline.
	if (status !== undefined && ![401, 403, 426, 502, 503, 504, 530].includes(status)) return;
	const now = Date.now();
	const last = lastRemoteHealthRecheck.get(hostId);
	if (last !== undefined && now >= last && now - last < 2_000) return;
	lastRemoteHealthRecheck.set(hostId, now);
	requestRemoteHostCheck(hostId);
}
export function workspaceStatusesChecking(workspaces: WorkspaceSummary[] | undefined): boolean {
	return (
		workspaces?.some((workspace) => workspace.sessions.some((session) => session.statusReadiness === "checking")) ??
		false
	);
}
const reportedUnknownSessionFields = new Set<string>();

function reportUnknownSessionField(field: "status" | "activity", value?: string): void {
	const reason = value ? "unrecognized" : "missing";
	const key = `${field}:${reason}`;
	if (reportedUnknownSessionFields.has(key)) return;
	reportedUnknownSessionFields.add(key);
}

export function toLocalWorkspaceSession(
	session: components["schemas"]["ControllersSessionView"],
	workspaceId: string,
	workspaceName: string,
): WorkspaceSession {
	const status = toSessionStatus(session.status, session.isTerminated);
	const scmStatus = session.scmStatus ? toSessionStatus(session.scmStatus) : undefined;
	const kanbanColumn = toKanbanColumn(session.kanbanColumn, status);
	const activity = toSessionActivity(session.activity);
	if (status === "unknown") reportUnknownSessionField("status", session.status);
	if (!activity || activity.state === "unknown") reportUnknownSessionField("activity", session.activity?.state);
	return {
		id: session.id,
		url: session.url,
		terminalHandleId: session.terminalHandleId,
		terminalGeneration: session.terminalGeneration,
		workspaceId,
		workspaceName,
		title: session.terminalTitle ?? session.displayName ?? session.issueId ?? session.id,
		issueId: session.issueId,
		provider: toAgentProvider(session.harness),
		roleAgent: session.roleAgent ? toAgentProvider(session.roleAgent) : undefined,
		reviewerHarness: toReviewerHarnessId(session.reviewerHarness),
		reviewerConfig: session.reviewerConfig
			? {
					model: session.reviewerConfig.model ?? undefined,
					mode: session.reviewerConfig.mode ?? undefined,
					effort: session.reviewerConfig.effort ?? undefined,
					permissions: session.reviewerConfig.permissions ?? undefined,
				}
			: undefined,
		autoReviewEnabled: session.autoReviewEnabled ?? false,
		kind: session.kind === "orchestrator" ? "orchestrator" : session.kind === "worker" ? "worker" : undefined,
		// Carried through verbatim: the session surface must render from
		// the mode this session was created with, not from the current default.
		mode: session.mode === "chat" ? "chat" : "tui",
		branch: session.branch || undefined,
		status,
		scmStatus,
		kanbanColumn,
		displayStatus: session.displayStatus || undefined,
		provisionState: session.provisionState,
		...(typeof session.workspacePublished === "boolean" ? { workspacePublished: session.workspacePublished } : {}),
		provisionError: session.provisionError || undefined,
		provisionSteps: session.provisionSteps?.map((step) => ({
			id: step.id,
			status: step.status,
			startedAt: step.startedAt ?? undefined,
			endedAt: step.endedAt ?? undefined,
		})),
		branchState: session.branchState,
		branchNaming: session.branchNaming,
		staleBinary: session.staleBinary ? { version: session.staleBinary.version, since: session.staleBinary.since, switchFailedAt: session.staleBinary.switchFailedAt ?? undefined } : undefined,
		isTerminated: session.isTerminated,
		workspaceCleanup: session.workspaceCleanup,
		needsResume: session.needsResume,
		workspaceCleanupReportOnly: session.workspaceCleanupReportOnly,
		terminateOnPrMerge: session.terminateOnPrMerge ?? (session.kind === "worker"),
		autoInjectReview: session.autoInjectReview ?? true,
		autoInjectCI: session.autoInjectCI ?? true,
		...(session.movedTo ? { movedTo: { orgId: session.movedTo.orgId, sessionId: session.movedTo.sessionId, at: session.movedTo.at } } : {}),
		...(session.moveStarted ? { moveStarted: session.moveStarted } : {}),
		...(session.ownerName ? { ownerName: session.ownerName } : {}),
		...(session.parentSessionId ? { parentSessionId: session.parentSessionId } : {}),
		createdAt: session.createdAt,
		updatedAt: session.updatedAt,
		lastUserMessageAt: session.lastUserMessageAt ?? undefined,
		lastInteractionAt: session.lastInteractionAt ?? undefined,
		replyAt: session.replyAt ?? undefined,
		unread: session.unread,
		latestMessage: session.latestMessage || undefined,
		activity,
		previewUrl: session.previewUrl,
		previewRevision: session.previewRevision,
		isPinned: session.isPinned ?? false,
		pinnedAt: session.pinnedAt ?? undefined,
		prs: (session.prs ?? []).map(toPullRequestFacts),
		outputType: session.outputType,
		...(session.requestedOutput ? { requestedOutput: session.requestedOutput } : {}),
		artifactFiles: session.artifactFiles?.map(toSessionArtifact),
	};
}

// e2e seam (dev:web only): the Playwright fake-agent harness injects
// `window.__aoFakeAgent` (see e2e/support/fake-bridge.ts) to drive a
// deterministic, mutable session timeline off the SSE refetch path. Compiled
// out of the packaged build — the packaged renderer never sets VITE_NO_ELECTRON
// and always hits the real daemon.
type FakeAgentSeam = { snapshot: () => WorkspaceSummary[] };

class DaemonNotReadyError extends Error {
	get code(): string {
		return "DAEMON_NOT_READY_ERROR";
	}
	constructor() {
		super("Orchestrator daemon API is not ready");
		markApiError(this);
	}
}

async function fetchWorkspaces(): Promise<WorkspaceSummary[]> {
	// A rename confirmed while this read is out shows over what it returns.
	const readStartedAt = renameReadStarted();
	if (usesPreviewWorkspaceData) {
		const fake =
			typeof window !== "undefined"
				? (window as unknown as { __aoFakeAgent?: FakeAgentSeam }).__aoFakeAgent
				: undefined;
		const snapshot = applyOptimisticProjectRemovals(fake ? fake.snapshot() : mockWorkspaces);
		return applyOptimisticSessionTitles(applyOptimisticSessionKills(snapshot) ?? snapshot, readStartedAt);
	}
	if (!hasTrustedApiBaseUrl()) {
		throw new DaemonNotReadyError();
	}

	const [{ data: projectsData, error: projectsError }, { data: sessionsData, error: sessionsError }] =
		await Promise.all([apiClient.GET("/api/v1/projects"), apiClient.GET("/api/v1/sessions")]);

	if (projectsError || sessionsError) {
		throw projectsError ?? sessionsError;
	}

	const sessions = sessionsData?.sessions ?? [];
	const standaloneName = standaloneWorkspaceName();
	const projects = (projectsData?.projects ?? []).map((project) => {
		const kind = toProjectKind(project.kind);
		return {
			id: project.id,
			name: project.name,
			kind,
			path: project.path,
			repoKey: project.repoKey || undefined,
			currentRepoKey: project.currentRepoKey || undefined,
			intakeMovePending: project.intakeMovePending,
			repo: project.repo || undefined,
			folderMissing: project.folderMissing,
			autoSpawnPauses: project.autoSpawnPauses,
			...(project.rootManaged ? { rootManaged: true } : {}),
			identity: project.identity,
			orchestratorAgent: project.orchestratorAgent ? toAgentProvider(project.orchestratorAgent) : undefined,
			sessions: sessions
				.filter((session) => session.projectId === project.id)
				.map((session) => toWorkspaceSession(session, project)),
		};
	});
	const standalone = standaloneWorkspace(
		sessions
			.filter((session) => !session.projectId)
			.map((session) => toLocalWorkspaceSession(session, STANDALONE_WORKSPACE_ID, standaloneName)),
	);
	// A project the user just removed stays gone while the daemon tears it down.
	const workspaces = applyOptimisticProjectRemovals(
		standalone.sessions.length > 0 ? placeStandaloneWorkspaceLast([...projects, standalone]) : projects,
	);
	// Pending optimistic kills must survive CDC/refetch while the daemon kill is in flight.
	return applyOptimisticSessionTitles(applyOptimisticSessionKills(workspaces) ?? workspaces, readStartedAt);
}

async function fetchRemoteProjects(hostId: string) {
	const { data, error, response } = await clientForHost(hostId).GET("/api/v1/projects").catch((cause: unknown) => {
		recheckRemoteHost(hostId);
		throw cause;
	});
	if (error) {
		recheckRemoteHost(hostId, response.status);
		throw error;
	}
	return data?.projects ?? [];
}

async function fetchRemoteSessions(hostId: string) {
	const readStartedAt = renameReadStarted();
	const { data, error, response } = await clientForHost(hostId).GET("/api/v1/sessions").catch((cause: unknown) => {
		recheckRemoteHost(hostId);
		throw cause;
	});
	if (error) {
		recheckRemoteHost(hostId, response.status);
		throw error;
	}
	const listed = data?.sessions ?? [];
	const raw = listed.flatMap((session) =>
		(session.artifactFiles ?? []).flatMap((artifact) => (artifact.rawUrl ? [{ sessionId: session.id, sourceUrl: artifact.rawUrl }] : [])),
	);
	const proxied = raw.length > 0 ? await aoBridge.remotes.previewUrls(hostId, raw) : [];
	let next = 0;
	const sessions = listed.map((session) => ({
		...session,
		artifactFiles: (session.artifactFiles ?? []).map((artifact) => ({
			...artifact,
			rawUrl: artifact.rawUrl ? proxied[next++] : undefined,
			// The remote daemon's inline origin is a localhost name, which here
			// would mean this computer; a remote chat shows no frame anyway.
			inlineUrl: undefined,
		})),
	}));
	return applyOptimisticSessionViewTitles(sessions, hostId, readStartedAt);
}

function toRemoteWorkspaces(
	hostId: string,
	remoteProjects: Awaited<ReturnType<typeof fetchRemoteProjects>>,
	sessions: Awaited<ReturnType<typeof fetchRemoteSessions>>,
): WorkspaceSummary[] {
	const projects: WorkspaceSummary[] = remoteProjects.map((project) => ({
		hostId,
		id: project.id,
		name: project.name,
		kind: toProjectKind(project.kind),
		path: project.path,
		repoKey: project.repoKey || undefined,
		currentRepoKey: project.currentRepoKey || undefined,
		intakeMovePending: project.intakeMovePending,
		repo: project.repo || undefined,
		folderMissing: project.folderMissing,
		autoSpawnPauses: project.autoSpawnPauses,
		...(project.rootManaged ? { rootManaged: true } : {}),
		identity: project.identity,
		orchestratorAgent: project.orchestratorAgent ? toAgentProvider(project.orchestratorAgent) : undefined,
		sessions: sessions.filter((session) => session.projectId === project.id).map((session) => ({
			...toWorkspaceSession(session, project),
			hostId,
		})),
	}));
	const standalone = sessions.filter((session) => !session.projectId).map((session) => ({
		...toWorkspaceSession(session, { id: STANDALONE_WORKSPACE_ID, name: standaloneWorkspaceName() }),
		hostId,
	}));
	if (standalone.length > 0) projects.push({
		hostId,
		id: STANDALONE_WORKSPACE_ID,
		name: standaloneWorkspaceName(),
		kind: STANDALONE_PROJECT_KIND,
		path: "Not attached to a project",
		sessions: standalone,
	});
	const kept = applyOptimisticProjectRemovals(projects);
	return applyOptimisticSessionKills(kept) ?? kept;
}

async function fetchRemoteWorkspaces(hostId: string): Promise<WorkspaceSummary[]> {
	// Checked once both reads are in: a rename that starts and lands while the
	// project list is still loading must not lose to the session list read first.
	const readStartedAt = renameReadStarted();
	const [projects, sessions] = await Promise.all([fetchRemoteProjects(hostId), fetchRemoteSessions(hostId)]);
	return applyOptimisticSessionTitles(toRemoteWorkspaces(hostId, projects, sessions), readStartedAt);
}

// Shared so route loaders can prefetch via queryClient.ensureQueryData (paired
// with the router's defaultPreload: "intent") and the hook reads the same cache.
// No refetchInterval here: every observer that carries one runs its own timer,
// and timers started at different mount times do not dedupe. With ~18
// subscribers that meant several /projects + /sessions fetches per tick.
// useWorkspacePolling() is the single owner of the interval.
/**
 * Structural sharing for workspace snapshots that also preserves identity
 * across sub-minute heartbeat timestamp ticks (`updatedAt` / `lastActivityAt`)
 * on already-working worker sessions when every other field and session order
 * are unchanged. Without this, working agents ticking activity timestamps every
 * second force ShellLayout, Sidebar, SessionView, and every subscriber to
 * re-render even though nothing user-visible changed.
 */
/** Whether two session activities match on every field except `lastActivityAt`. */
export function sameActivityIgnoringClock(
	prev: WorkspaceSession["activity"],
	next: WorkspaceSession["activity"],
): boolean {
	if (prev === next) return true;
	if (!prev || !next) return false;
	const prevKeys = Object.keys(prev) as (keyof NonNullable<WorkspaceSession["activity"]>)[];
	const nextKeys = Object.keys(next) as (keyof NonNullable<WorkspaceSession["activity"]>)[];
	if (prevKeys.length !== nextKeys.length) return false;
	for (const key of prevKeys) {
		if (key === "lastActivityAt") continue;
		if (!Object.is(prev[key], next[key])) return false;
	}
	return true;
}

// Sessions with a pending Stop request need fresh `activity.lastActivityAt`
// updates immediately (even within the same `updatedAt` minute) so the Stop
// control re-enables as soon as new activity arrives after a stop attempt.
const stopRequestedSessions = new Set<string>();

export function noteSessionStopRequested(sessionId: string): void {
	stopRequestedSessions.add(sessionId);
}

function sameWorkingSessionWithinMinute(prev: WorkspaceSession, next: WorkspaceSession): boolean {
	if (prev === next) return true;
	if (prev.id !== next.id || prev.kind !== "worker" || next.kind !== "worker") return false;
	if (prev.status !== "working" || next.status !== "working") {
		stopRequestedSessions.delete(next.id);
		return false;
	}
	if (stopRequestedSessions.has(next.id) && prev.activity?.lastActivityAt !== next.activity?.lastActivityAt) {
		stopRequestedSessions.delete(next.id);
		return false;
	}
	const prevMin = Math.floor((Date.parse(prev.updatedAt) || 0) / 60_000);
	const nextMin = Math.floor((Date.parse(next.updatedAt) || 0) / 60_000);
	if (prevMin !== nextMin) return false;
	const prevKeys = Object.keys(prev) as (keyof WorkspaceSession)[];
	const nextKeys = Object.keys(next) as (keyof WorkspaceSession)[];
	if (prevKeys.length !== nextKeys.length) return false;
	for (const key of prevKeys) {
		if (key === "updatedAt") continue;
		if (key === "activity") {
			if (!sameActivityIgnoringClock(prev.activity, next.activity)) return false;
			continue;
		}
		if (!Object.is(prev[key], next[key])) return false;
	}
	return true;
}

function isWorkspaceSummary(value: unknown): value is WorkspaceSummary {
	return typeof value === "object" && value !== null && Array.isArray((value as WorkspaceSummary).sessions);
}

function sameWorkspaceShell(prev: WorkspaceSummary, next: WorkspaceSummary): boolean {
	const prevKeys = Object.keys(prev) as (keyof WorkspaceSummary)[];
	const nextKeys = Object.keys(next) as (keyof WorkspaceSummary)[];
	if (prevKeys.length !== nextKeys.length) return false;
	for (const key of prevKeys) {
		if (key === "sessions") continue;
		if (!Object.is(prev[key], next[key])) return false;
	}
	return true;
}

function keepStableWorkspaces(oldData: unknown, newData: unknown): unknown {
	const shared = replaceEqualDeep(oldData, newData);
	if (!Array.isArray(oldData) || !Array.isArray(shared) || oldData.length !== shared.length) {
		return shared;
	}
	let anyWorkspaceChanged = false;
	const nextWorkspaces = shared.map((nextWs: unknown, wi: number) => {
		const prevWs = oldData[wi];
		if (prevWs === nextWs) return nextWs;
		if (!isWorkspaceSummary(prevWs) || !isWorkspaceSummary(nextWs)) {
			anyWorkspaceChanged = true;
			return nextWs;
		}
		if (!sameWorkspaceShell(prevWs, nextWs) || prevWs.sessions.length !== nextWs.sessions.length) {
			anyWorkspaceChanged = true;
			return nextWs;
		}
		let anySessionChanged = false;
		const nextSessions = nextWs.sessions.map((nextSess, si) => {
			const prevSess = prevWs.sessions[si];
			if (prevSess && sameWorkingSessionWithinMinute(prevSess, nextSess)) return prevSess;
			anySessionChanged = true;
			return nextSess;
		});
		if (!anySessionChanged) return prevWs;
		anyWorkspaceChanged = true;
		return { ...nextWs, sessions: nextSessions };
	});
	return anyWorkspaceChanged ? nextWorkspaces : oldData;
}

export const workspaceQueryOptions = {
	queryKey: workspaceQueryKey,
	queryFn: fetchWorkspaces,
	structuralSharing: keepStableWorkspaces,
	// Retrying before the daemon is up only parks the query in a 1s backoff.
	// Fetches started meanwhile (the ready-time invalidation, the shell's startup
	// fetch) join that backoff instead of running, which held the first
	// /projects + /sessions about 0.75s past "daemon listening" on cold launch.
	// Fail fast instead; the daemon status change refetches.
	retry: (failureCount: number, error: Error) => !(error instanceof DaemonNotReadyError) && failureCount < 1,
	// The poll below and event invalidations keep this fresh. A finite staleTime
	// (10 s, under the 15 s poll) made every subscriber arm a timer after each
	// fetch that fired before the next one, for data that had not changed. With
	// Infinity TanStack arms none; a mount or a return to the window still
	// refetches data older than 10 s, as the finite staleTime did on mount.
	staleTime: Number.POSITIVE_INFINITY,
	refetchOnMount: refetchWhenOlderThan(10_000),
	refetchOnWindowFocus: refetchWhenOlderThan(10_000),
};

export const workspaceRefetchInterval = (query: Query<WorkspaceSummary[]>) => {
	if (workspaceStatusesChecking(query.state.data)) return 300;
	return getEventsConnectionState() === "connected" ? 60_000 : 15_000;
};

/**
 * Drives the workspace poll from one place. Mounted once by the shell; it never
 * re-renders its host (notifyOnChangeProps: []), it only keeps the timer.
 */
export function useWorkspacePolling(enabled = true) {
	useQuery({ ...workspaceQueryOptions, refetchInterval: workspaceRefetchInterval, notifyOnChangeProps: [], enabled });
}

// Cloud projects are a separate query so a control-plane failure can never
// break the local list: on error TanStack keeps this query's last known data,
// and until the first successful fetch the merge below simply omits cloud
// items. Invalidated by the cloud create flow (CreateProjectFlow).
type WorkspaceSubscriptionOptions = {
	subscribed?: boolean;
	enabled?: boolean;
};

export function useRemoteWorkspaces(options: WorkspaceSubscriptionOptions & {
	/** Saved hosts whose last lists show while they connect or are offline; only connected hosts are read. */
	cachedHostIds?: string[];
} = {}) {
	const connected = useConnectedHosts();
	const cachedHostIds = options.cachedHostIds;
	const hostIds = useMemo(
		() => cachedHostIds?.length ? [...new Set([...connected, ...cachedHostIds])] : connected,
		[cachedHostIds, connected],
	);
	const projects = useQueries({
		queries: hostIds.map((hostId) => ({
			queryKey: remoteProjectsQueryKey(hostId),
			queryFn: () => fetchRemoteProjects(hostId),
			// Off (a hidden surface), this reader neither fetches nor polls; others keep the cache fresh.
			enabled: options.enabled !== false && connected.includes(hostId),
			retry: 1,
			refetchInterval: 15_000,
		})),
		// useQueries reads subscribed here, beside queries, never per query.
		subscribed: options.subscribed,
	});
	const sessions = useQueries({
		queries: hostIds.map((hostId) => ({
			queryKey: remoteSessionsQueryKey(hostId),
			queryFn: () => fetchRemoteSessions(hostId),
			// Off (a hidden surface), this reader neither fetches nor polls; others keep the cache fresh.
			enabled: options.enabled !== false && connected.includes(hostId),
			retry: 1,
			refetchInterval: 15_000,
		})),
		// useQueries reads subscribed here, beside queries, never per query.
		subscribed: options.subscribed,
	});
	// Pins removed here that the host has not confirmed yet (it may be offline).
	const unpins = useRemoteUnpinStore((state) => state.unpins);
	const live = (predicate: (index: number) => boolean) => hostIds.filter((hostId, index) => connected.includes(hostId) && predicate(index));
	// Every render of the shell would otherwise hand out new lists, which
	// re-renders the sidebar and its rows even with no remote hosts. Rebuild
	// them only when something the mapping reads changed: a host's data, a
	// pending unpin, the language (the Scratchpad name), an in-flight kill or
	// project removal (a remote row hides at once).
	const language = useTranslation().i18n.language;
	const killVersion = useSyncExternalStore(subscribeOptimisticSessionKills, optimisticSessionKillsVersion);
	const removalVersion = useSyncExternalStore(subscribeOptimisticProjectRemovals, optimisticProjectRemovalsVersion);
	const renameVersion = useOptimisticRenamesVersion();
	const dataInputs = useStableArray([
		hostIds,
		unpins,
		language,
		killVersion,
		removalVersion,
		renameVersion,
		...projects.map((query) => query.data),
		...sessions.map((query) => query.data),
	]);
	const data = useMemo(
		() => hostIds.flatMap((hostId, index) => projects[index]?.data
			? applyOptimisticSessionTitles(toRemoteWorkspaces(hostId, projects[index].data, sessions[index]?.data ?? []))
				.map((workspace) => withRemoteUnpins(workspace, unpins))
			: []),
		// dataInputs holds every value read here, including the ones the mapping
		// reads outside React (the language, in-flight kills, removals and renames).
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[dataInputs],
	);
	const loadedProjectHostIds = useStableArray(live((index) => projects[index]?.data !== undefined));
	const loadedSessionHostIds = useStableArray(live((index) => sessions[index]?.data !== undefined));
	const failedHostIds = useStableArray(live((index) => Boolean(projects[index]?.isError || sessions[index]?.isError)));
	// Connected hosts whose first read is still on its way.
	const pendingHostIds = useStableArray(live((index) => Boolean(projects[index]?.isLoading || sessions[index]?.isLoading)));
	return {
		data,
		loadedProjectHostIds,
		loadedSessionHostIds,
		failedHostIds,
		pendingHostIds,
		refetch: () => Promise.all([...projects, ...sessions].map((query) => query.refetch())),
	};
}

/** A host-qualified project detail query for the board. It shares the remote
 * session query's key, so session mutations refresh both detail surfaces. */
export function useRemoteProjectQuery(hostId: string, projectId: string) {
	const unpins = useRemoteUnpinStore((state) => state.unpins);
	// A new select per rename change re-runs it, so a rename in flight shows at once.
	const renameVersion = useOptimisticRenamesVersion();
	const select = useCallback((workspaces: WorkspaceSummary[]) => {
		const workspace = applyOptimisticSessionTitles(workspaces).find((candidate) => candidate.id === projectId);
		return workspace && withRemoteUnpins(workspace, unpins);
		// renameVersion is read outside React by applyOptimisticSessionTitles.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [projectId, unpins, renameVersion]);
	return useQuery({
		queryKey: remoteWorkspaceQueryKey(hostId),
		queryFn: () => fetchRemoteWorkspaces(hostId),
		select,
		enabled: Boolean(hostId && projectId),
		retry: 1,
	});
}

/** Whether the project list already loaded for this host (the local daemon's,
 * or a remote host's) has this project. It reads the cache only and never
 * fetches, so it is false until something else has loaded that list. Cloud
 * projects are never in these lists. */
export function useCachedProjectListed(projectId?: string, hostId?: string): boolean {
	const select = useCallback(
		(projects: { id: string }[]) => projects.some((project) => project.id === projectId),
		[projectId],
	);
	// Same options as the queries that own these lists: TanStack copies the
	// options of whichever observer rendered last onto the shared query, so a
	// bare observer here would drop their retry rules for the next refetch.
	const listed = useQuery<{ id: string }[], Error, boolean>(hostId
		? { queryKey: remoteProjectsQueryKey(hostId), queryFn: () => fetchRemoteProjects(hostId), retry: 1, select, enabled: false }
		: { ...workspaceQueryOptions, select, enabled: false });
	return Boolean(projectId) && listed.data === true;
}

/** Every project on one remote host, from the same cache as the board's
 * project query. The archive modal reads it, only while it is open. */
export function useRemoteHostWorkspacesQuery(hostId: string, options: WorkspaceSubscriptionOptions = {}) {
	return useQuery({
		queryKey: remoteWorkspaceQueryKey(hostId),
		queryFn: () => fetchRemoteWorkspaces(hostId),
		enabled: Boolean(hostId) && options.enabled !== false,
		subscribed: options.subscribed,
		retry: 1,
	});
}

export function useWorkspaceQuery(options: WorkspaceSubscriptionOptions = {}) {
	const local = useQuery({ ...workspaceQueryOptions, subscribed: options.subscribed, enabled: options.enabled });
	const renameVersion = useOptimisticRenamesVersion();
	const data = useMemo(() => applyOptimisticSessionTitles(local.data), [local.data, renameVersion]);
	return withQueryFields(local, { data });
}

/**
 * One local session read by its id, for a session the workspace list does not
 * hold (yet). Its project's name comes from the list when that is read.
 */
export function directSessionQueryOptions(queryClient: QueryClient, sessionId: string) {
	return {
		queryKey: ["session", sessionId] as const,
		retry: (attempt: number, error: Error) => apiErrorCode(error) === "SESSION_NOT_FOUND" && attempt < 4,
		retryDelay: 250,
		queryFn: async () => {
			const readStartedAt = renameReadStarted();
			const { data, error } = await apiClient.GET("/api/v1/sessions/{sessionId}", {
				params: { path: { sessionId } },
			});
			if (error) throw error;
			const session = data?.session;
			if (!session) return undefined;
			const project = session.projectId
				? (queryClient.getQueryData<WorkspaceSummary[]>(workspaceQueryKey)?.find((workspace) => workspace.id === session.projectId) ??
					({ id: session.projectId, name: "" } satisfies Pick<WorkspaceSummary, "id" | "name">))
				: ({
						id: STANDALONE_WORKSPACE_ID,
						name: standaloneWorkspaceName(),
					} satisfies Pick<WorkspaceSummary, "id" | "name">);
			return withOptimisticSessionTitle(toWorkspaceSession(session, project), readStartedAt);
		},
	};
}

/**
 * Subscribe a detail surface to one session instead of the complete workspace
 * tree. TanStack Query applies structural sharing to the selected value, so an
 * activity update elsewhere no longer redraws the open session workspace.
 */
export function useWorkspaceSession(sessionId: string, hostId?: string, localLookupEnabled = true) {
	const queryClient = useQueryClient();
	const selectRemoteSession = useMemo(
		() => (workspaces: WorkspaceSummary[]) => workspaces.flatMap((workspace) => workspace.sessions).find((session) => session.id === sessionId),
		[sessionId],
	);
	const remote = useQuery({
		queryKey: remoteWorkspaceQueryKey(hostId ?? ""),
		queryFn: () => fetchRemoteWorkspaces(hostId ?? ""),
		select: selectRemoteSession,
		enabled: Boolean(hostId && sessionId),
		// The sidebar's lists (read, or kept from the last visit) show the session at
		// once, also while the host is offline; the read then replaces them.
		initialData: () => {
			const projects = queryClient.getQueryData<Awaited<ReturnType<typeof fetchRemoteProjects>>>(remoteProjectsQueryKey(hostId ?? ""));
			const sessions = queryClient.getQueryData<Awaited<ReturnType<typeof fetchRemoteSessions>>>(remoteSessionsQueryKey(hostId ?? ""));
			return hostId && projects && sessions ? toRemoteWorkspaces(hostId, projects, sessions) : undefined;
		},
		initialDataUpdatedAt: () => queryClient.getQueryState(remoteSessionsQueryKey(hostId ?? ""))?.dataUpdatedAt,
	});
	const selectLocalSession = useMemo(
		() => (workspaces: WorkspaceSummary[]) =>
			workspaces.flatMap((workspace) => workspace.sessions).find((session) => session.id === sessionId),
		[sessionId],
	);
	const local = useQuery({ ...workspaceQueryOptions, select: selectLocalSession, enabled: localLookupEnabled && !hostId });
	const localWorkspaces = useQuery({ ...workspaceQueryOptions, subscribed: false, enabled: localLookupEnabled && Boolean(sessionId) && !hostId });
	const direct = useQuery({
		...directSessionQueryOptions(queryClient, sessionId),
		enabled: localLookupEnabled && Boolean(sessionId) && !hostId && local.data === undefined,
	});
	const resolvedDirectSession = useMemo(() => {
		if (!direct.data) return undefined;
		const workspace = localWorkspaces.data?.find((candidate) => candidate.id === direct.data?.workspaceId);
		if (!workspace || direct.data.workspaceName === workspace.name) return direct.data;
		return { ...direct.data, workspaceName: workspace.name };
	}, [direct.data, localWorkspaces.data]);
	useEffect(() => {
		if (hostId || !localLookupEnabled) return;
		if (!resolvedDirectSession) return;
		queryClient.setQueryData<WorkspaceSummary[]>(workspaceQueryKey, (current) => {
			if (!current) return current;
			let changed = false;
			const next = current.map((workspace) => {
				if (workspace.id !== resolvedDirectSession.workspaceId) return workspace;
				if (workspace.sessions.some((session) => session.id === resolvedDirectSession.id)) return workspace;
				changed = true;
				return {
					...workspace,
					sessions: [...workspace.sessions, resolvedDirectSession],
				};
			});
			return changed ? next : current;
		});
	}, [queryClient, resolvedDirectSession, hostId, localLookupEnabled]);
	// A rename in flight shows from the commit that closes its editor.
	const renameVersion = useOptimisticRenamesVersion();
	const found = hostId ? remote.data : (local.data ?? resolvedDirectSession);
	// renameVersion is read outside React by withOptimisticSessionTitle.
	// eslint-disable-next-line react-hooks/exhaustive-deps
	const data = useMemo(() => withOptimisticSessionTitle(found), [found, renameVersion]);
	if (hostId) return withQueryFields(remote, { data });
	return withQueryFields(local, {
		data,
		isLoading: local.isLoading || direct.isLoading,
	});
}

/**
 * The kind of project a remote session belongs to. It reads the same host list
 * as useWorkspaceSession, from the same moment, so it adds no request.
 */
export function useRemoteSessionProjectKind(sessionId: string, hostId?: string): WorkspaceSummary["kind"] {
	const selectKind = useMemo(
		() => (workspaces: WorkspaceSummary[]) => workspaces.find((workspace) => workspace.sessions.some((session) => session.id === sessionId))?.kind,
		[sessionId],
	);
	return useQuery({
		queryKey: remoteWorkspaceQueryKey(hostId ?? ""),
		queryFn: () => fetchRemoteWorkspaces(hostId ?? ""),
		select: selectKind,
		enabled: Boolean(hostId && sessionId),
	}).data;
}

export type WorkspaceScope = {
	project?: Pick<WorkspaceSummary, "id" | "kind" | "name" | "orchestratorAgent" | "standaloneAgent">;
	hasWorkerSessions: boolean;
	session?: WorkspaceSession;
	orchestrator?: WorkspaceSession;
};

function selectWorkspaceScope(
	workspaces: WorkspaceSummary[],
	projectId: string | undefined,
	sessionId: string | undefined,
): WorkspaceScope {
	const session = sessionId
		? workspaces.flatMap((workspace) => workspace.sessions).find((candidate) => candidate.id === sessionId)
		: undefined;
	const resolvedProjectId = session?.workspaceId ?? projectId;
	const workspace = resolvedProjectId ? workspaces.find((candidate) => candidate.id === resolvedProjectId) : undefined;
	// Do not carry the project's complete sessions array into shell chrome. With
	// React Query's structural sharing, this small metadata projection retains
	// its identity when another session in the same project streams an update.
	const project = workspace
		? {
				id: workspace.id,
				kind: workspace.kind,
				name: workspace.name,
				orchestratorAgent: workspace.orchestratorAgent,
				...(workspace.standaloneAgent ? { standaloneAgent: true } : {}),
			}
		: undefined;
	return {
		project,
		session,
		hasWorkerSessions: workspace ? workerSessions(workspace.sessions).length > 0 : false,
		orchestrator: workspace ? newestActiveOrchestrator(workspace.sessions) : undefined,
	};
}

/**
 * Subscribe shell chrome to just the routed project and session. This avoids
 * redrawing the topbar for streamed activity from every other project.
 */
export function useWorkspaceScope(projectId?: string, sessionId?: string, hostId?: string) {
	const selectLocalScope = useMemo(
		() => (workspaces: WorkspaceSummary[]) => selectWorkspaceScope(workspaces, projectId, sessionId),
		[projectId, sessionId],
	);
	const local = useQuery({ ...workspaceQueryOptions, select: selectLocalScope, enabled: !hostId });
	const remote = useQuery({ queryKey: remoteWorkspaceQueryKey(hostId ?? ""), queryFn: () => fetchRemoteWorkspaces(hostId ?? ""), select: selectLocalScope, enabled: Boolean(hostId) });
	return hostId ? remote : local;
}

function selectTraySessions(workspaces: WorkspaceSummary[]): TraySessionEntry[] {
	const entries: TraySessionEntry[] = [];
	for (const workspace of workspaces) {
		for (const session of workerSessions(workspace.sessions)) {
			const zone = attentionZone(session);
			if ((zone === "merge" && session.status === "merged") || (zone !== "action" && zone !== "merge")) continue;
			entries.push({
				projectId: session.workspaceId,
				projectName: workspace.name,
				sessionId: session.id,
				title: session.title,
				zone,
			});
		}
	}
	return entries;
}

/**
 * The tray lives for the whole app lifetime, but only attention-worthy worker
 * sessions affect its native payload. Select that compact projection at the
 * query boundary so ordinary streamed activity does not wake the runtime.
 */
export function useWorkspaceTraySessions() {
	const local = useQuery({
		...workspaceQueryOptions,
		select: selectTraySessions,
	});
	return local;
}
