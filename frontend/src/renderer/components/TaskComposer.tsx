import { apiErrorException } from "../lib/api-error-exception";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
	TaskComposerView,
	type TaskComposerAgentControl,
	type TaskComposerEffortControl,
	type TaskComposerModelControl,
	type TaskComposerModelCatalog,
} from "@aoagents/product-ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./ui/button";
import { RequiredAgentField } from "./CreateProjectAgentSheet";
import type { ApprovalMode, ChatModel, TurnSettings } from "../types/conversation";
import { AGENT_OPTIONS, agentLabel } from "../lib/agent-options";
import { chatSwitchTargets } from "../lib/agent-switch-targets";
import type { components } from "../../api/schema";
import { apiClient, apiErrorCode, apiErrorMessage } from "../lib/api-client";
import { clientForHost } from "../lib/host-clients";
import { agentAccountProviderFor, type AgentAccountProvider } from "../hooks/useAgentAccounts";
import { useConnectedHosts } from "../hooks/useHostConnection";
import { useResetStaleProjectTuning } from "../hooks/useResetStaleProjectTuning";
import { publishCreatedSession } from "../lib/created-session";
import { refreshLocalConversationOnce, seedDelegatedConversation } from "../hooks/useConversation";
import { spawnAttachmentPaths, withSpawnAttachmentReferences } from "./chat/messageAttachments";
import {
	type AgentReadiness,
	agentReadinessQueryKeyForHost,
	cacheAgentReadiness,
	ensureAgentReadiness,
	useAgentReadinessQuery,
} from "../hooks/useAgentReadinessQuery";
import { type FileAttachmentPayload, useFileAttachments } from "../hooks/useFileAttachments";
import { useChatPermissionModesQuery } from "../hooks/useChatPermissionModes";
import { useSettings } from "../hooks/useSettings";
import { useOfferedModels } from "../hooks/useOfferedModels";
import { toWireAttachments } from "../lib/attachment-uploads";
import { isConcreteModelID, isModelSelectable, modelChoiceLabel, splitClaudeModels } from "../lib/agent-model-choices";
import { collapseModelVariants, findModelVariant, listsModelVariants, pickModelVariant } from "../lib/model-variants";
import { autoCompactKind, ToggleRow } from "./chat/AgentSwitchPicker";
import { fallbackEffort } from "../lib/effort";
import {
	buildRankedAgentOptions,
	DEFAULT_AGENT_PRIORITY_RANK,
	isLaunchableAgent,
	isReadyAgent,
	unknownAgentReadiness,
	type AgentInfo,
} from "../lib/agent-select-options";
import { useCachedProjectListed } from "../hooks/useWorkspaceQuery";
import {
	agentModelsQueryKey,
	agentModelsQueryOptions,
	modelCatalogAuthIssue,
	refreshAgentModels,
	revalidateAgentModels,
} from "../hooks/useAgentModelsQuery";
import { useModelCatalogAuthRecovery } from "../hooks/useModelCatalogAuthRecovery";
import { sessionNameFromBrief } from "../lib/report-problem";
import { useUiStore } from "../stores/ui-store";
import { ModelCatalogNotice } from "./ModelCatalogNotice";
import { STANDALONE_WORKSPACE_ID } from "../types/workspace";
import { pickStandaloneAgent, settingsDefaultModel } from "../lib/settings-defaults";
import { type EffortAvailability } from "./settings/EffortPicker";
import { COMPOSER_MENU_WIDTH, TaskEffortPicker, TaskModelPicker } from "./TaskModelControls";
import { useModelTuning } from "./settings/ModelTuningControls";
import {
	readTaskComposerPreferences,
	rememberTaskComposerPreference,
	type TaskComposerAgentPreference,
} from "../lib/task-composer-preferences";

type Project = components["schemas"]["Project"];
type DelegateAgent = components["schemas"]["DelegateTaskRequest"]["agent"];
type AgentModelOption = components["schemas"]["AgentModelInfo"];

type CreateTaskInput = {
	clientRequestId?: string;
	projectId: string;
	brief: string;
	branch?: string;
	agent?: DelegateAgent;
	model?: string;
	/** A Cloud task's custom model endpoint (modelConnectionId): model is one of its models. */
	modelConnectionId?: string;
	effort?: string;
	mode?: "chat" | "tui";
	approvalMode?: ApprovalMode;
	accountId?: string;
	attachments?: FileAttachmentPayload[];
	taskPreparation?: string;
	/** A local Chat task's starting Fast mode and auto-compaction. */
	fastMode?: boolean;
	autoCompactWindow?: TurnSettings["autoCompactWindow"];
};

const CHAT_PREFLIGHT_CODES = new Set([
	"SESSION_MODE_UNSUPPORTED",
	"CHAT_DRIVER_UNAVAILABLE",
	"CHAT_DRIVER_INCOMPATIBLE",
	"CHAT_AUTH_REQUIRED",
]);

// Harnesses without a terminal interface; mirrors the backend's ChatOnly.
const CHAT_ONLY_AGENTS = new Set(["unreal-agent", "docker-agent"]);

function isChatOnlyAgent(agent: string | null | undefined): boolean {
	return Boolean(agent && CHAT_ONLY_AGENTS.has(agent));
}

const READINESS_RECONCILE_CODES = new Set(["AGENT_BINARY_NOT_FOUND", "AGENT_AUTH_REQUIRED", "CHAT_AUTH_REQUIRED"]);

function cancelTaskPreparation(token: string, hostId?: string): void {
	if (!token) return;
	try {
		void (hostId ? clientForHost(hostId) : apiClient).DELETE("/api/v1/task-preparations/{token}", {
			params: { path: { token } },
		}).catch(() => { /* The host reclaims abandoned preparations after their TTL. */ });
	} catch {
		// A disconnected host will reclaim this preparation on its own TTL.
	}
}

// Long enough that clicking through agents does not start each one.
const EARLY_AGENT_DELAY_MS = 400;

/** The agent choices a send and an early start both give the host. */
function agentSelectionBody(input: Pick<CreateTaskInput, "agent" | "model" | "effort" | "mode" | "approvalMode" | "accountId" | "fastMode" | "autoCompactWindow">) {
	return {
		agent: input.agent,
		...(input.model ? { model: input.model } : {}),
		...(input.effort !== undefined ? { effort: input.effort } : {}),
		...(input.mode ? { mode: input.mode } : {}),
		...(input.approvalMode ? { approvalMode: input.approvalMode } : {}),
		...(input.accountId ? { accountId: input.accountId } : {}),
		...(input.fastMode ? { fastMode: true } : {}),
		...(input.autoCompactWindow ? { autoCompactWindow: input.autoCompactWindow } : {}),
	};
}

// The last early-agent request per host and preparation: each waits for the one
// before it, so a stop on leaving never reaches the host before a start.
const earlyAgentRequests = new Map<string, Promise<unknown>>();

/** Starts selection's agent in a prepared worktree before its send, or stops it. */
function setEarlyAgent(token: string, selection: ReturnType<typeof agentSelectionBody> | undefined, hostId?: string): void {
	const params = { path: { token } };
	const key = `${hostId ?? ""}\u0000${token}`;
	const send = () => {
		try {
			const client = hostId ? clientForHost(hostId) : apiClient;
			return selection
				? client.PUT("/api/v1/task-preparations/{token}/agent", { params, body: selection })
				: client.DELETE("/api/v1/task-preparations/{token}/agent", { params });
		} catch {
			// A disconnected host stops the agent when the preparation expires.
			return undefined;
		}
	};
	const request = (earlyAgentRequests.get(key) ?? Promise.resolve())
		.then(send)
		.catch(() => { /* The send starts the agent itself. */ });
	earlyAgentRequests.set(key, request);
	void request.finally(() => {
		if (earlyAgentRequests.get(key) === request) earlyAgentRequests.delete(key);
	});
}

// A host deletes a preparation five minutes after it was made or last used
// (the daemon's defaultTaskPreparationTTL; reading or staging its files counts
// as use). A kept one is offered again for a minute less, so a send does not
// race its expiry; a send that does only falls back to making its own worktree.
const KEPT_PREPARATION_REUSE_MS = 4 * 60_000;

// aliveAt: when the host last restarted this preparation's expiry, as far as
// the page knows: its request, or the page's last successful read of its files.
type KeptPreparation = { token: string; aliveAt: number };

// The preparation a page left behind, per host and project, so the next visit
// to that project starts from a worktree that already exists.
const keptPreparations = new Map<string, KeptPreparation>();

function keptPreparationKey(projectId: string, hostId?: string): string {
	return `${hostId ?? ""}\u0000${projectId}`;
}

function keepPreparation(key: string, preparation: KeptPreparation, hostId?: string): void {
	const previous = keptPreparations.get(key);
	if (previous && previous.token !== preparation.token) {
		// A late answer to an older request must not replace a newer kept one,
		// which has longer left before the host deletes it.
		if (previous.aliveAt > preparation.aliveAt) {
			cancelTaskPreparation(preparation.token, hostId);
			return;
		}
		cancelTaskPreparation(previous.token, hostId);
	}
	keptPreparations.set(key, preparation);
}

/** Hands a page the kept preparation for its project, unless it is too old to offer. */
function takeKeptPreparation(key: string, hostId?: string): KeptPreparation | undefined {
	const kept = keptPreparations.get(key);
	if (!kept) return undefined;
	keptPreparations.delete(key);
	if (Date.now() - kept.aliveAt < KEPT_PREPARATION_REUSE_MS) return kept;
	cancelTaskPreparation(kept.token, hostId);
	return undefined;
}

/** Test seam: forget every kept preparation. */
export function resetKeptTaskPreparationsForTests(): void {
	keptPreparations.clear();
}

class TaskCreateError extends Error {
	constructor(
		message: string,
		readonly code?: string,
		readonly details?: components["schemas"]["APIError"]["details"],
		/** The control plane's HTTP status for a Cloud create: a 5xx says nothing about whether it went through. */
		readonly status?: number,
	) {
		super(message);
		this.name = "TaskCreateError";
	}
}

type FallbackAction = "tui" | "bypass-permissions";

function hasErrorDetail(details: components["schemas"]["APIError"]["details"] | undefined, key: string, value: string) {
	const values = details?.[key];
	return Array.isArray(values) && values.includes(value);
}

export type TaskComposerProps = {
	projectId?: string;
	hostId?: string;
	onCreated: (sessionId: string) => void;
	onDirtyChange?: (dirty: boolean) => void;
	onSubmittingChange?: (submitting: boolean) => void;
	autoFocusTitle?: boolean;
	createLabel?: string;
};

export type TaskLaunchOptions = {
	interfaceMode?: "chat" | "tui";
	approvalMode?: ApprovalMode;
	/** Idempotency key; a retry with the same key cannot create a second session. */
	clientRequestId?: string;
	/** Send exactly this request instead of the current picks, e.g. a retry of a send whose response was lost. */
	replay?: LaunchReplay;
	/** Files to upload with the task, in place of the ones this hook holds. */
	attachments?: FileAttachmentPayload[];
};

/** The agent, model and permission parts of a create request, saved so a retry can repeat them exactly. */
export type LaunchReplay = {
	agent?: string;
	model?: string;
	effort?: string;
	approvalMode?: ApprovalMode;
	mode?: "chat" | "tui";
	accountId?: string;
	fastMode?: boolean;
	autoCompactWindow?: TurnSettings["autoCompactWindow"];
	/** The Cloud endpoint the send ran on; absent when it ran on none. */
	modelConnectionId?: string;
};

declare module "@tanstack/history" {
	interface HistoryState {
		usageRequest?: number;
	}
}

export function useTaskLaunch({ projectId, hostId }: {
	projectId?: string;
	hostId?: string;
}) {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const remoteConnections = useConnectedHosts();
	const hostConnected = !hostId || remoteConnections.includes(hostId);
	const [model, setModel] = useState("");
	const [mode, setMode] = useState("");
	const [effort, setEffort] = useState<string | undefined>(undefined);
	const [agent, setAgent] = useState("");
	const [agentTouched, setAgentTouched] = useState(false);
	const [modelTouched, setModelTouched] = useState(false);
	const [effortTouched, setEffortTouched] = useState(false);
	// Only a permission the user picks is sent; otherwise the project's own applies.
	const [approvalMode, setApprovalMode] = useState<ApprovalMode>();
	// A Chat task's starting Fast mode and auto-compaction; an agent change resets them.
	const [fastMode, setFastMode] = useState(false);
	const [autoCompactWindow, setAutoCompactWindow] = useState<TurnSettings["autoCompactWindow"]>();
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [error, setError] = useState<string | undefined>();
	const [status, setStatus] = useState<string | undefined>();
	const [errorAction, setErrorAction] = useState<"install-agent" | "choose-branch" | undefined>();
	const [branchOverride, setBranchOverride] = useState("");
	const [accountPicks, setAccountPicks] = useState<Partial<Record<AgentAccountProvider, string>>>({});
	const prevHostIdRef = useRef(hostId);
	useEffect(() => {
		if (prevHostIdRef.current === hostId) return;
		prevHostIdRef.current = hostId;
		setAccountPicks((current) => (Object.keys(current).length === 0 ? current : {}));
	}, [hostId]);
	const [branchDraft, setBranchDraft] = useState("");
	const prevBranchScopeRef = useRef(`${hostId ?? ""}:${projectId ?? ""}`);
	useEffect(() => {
		const nextScope = `${hostId ?? ""}:${projectId ?? ""}`;
		if (prevBranchScopeRef.current === nextScope) return;
		prevBranchScopeRef.current = nextScope;
		setBranchOverride("");
		setBranchDraft("");
		setErrorAction(undefined);
		setStatus(undefined);
	}, [projectId, hostId]);
	const [fallbackAction, setFallbackAction] = useState<FallbackAction>();
	const taskPreparationRef = useRef("");
	// When the host last restarted the held preparation's expiry, so a kept one
	// is not reused past it: its request, then each use the page reports.
	const taskPreparationAliveAtRef = useRef(0);
	/** Reports that the host just restarted this preparation's expiry (its files were read). */
	const notePreparationUsed = useCallback((token: string, at: number) => {
		if (!token || token !== taskPreparationRef.current) return;
		taskPreparationAliveAtRef.current = Math.max(taskPreparationAliveAtRef.current, at);
	}, []);
	// The preparation a send in flight will claim. Leaving the page or project does not
	// cancel it; the send does, once answered.
	const launchingPreparationRef = useRef("");
	// The prepared worktree's session id. It becomes the task's session id on send,
	// so files uploaded into it before then are already where the agent reads them.
	const [preparedSessionId, setPreparedSessionId] = useState("");
	const requestRef = useRef<{ payload: string; id: string } | undefined>(undefined);
	const {
		attachments,
		error: attachmentError,
		addFiles,
		remove: removeAttachment,
		clear: clearAttachments,
		getAttachments,
		toSettledPayload,
		hasPendingWork,
	} = useFileAttachments();
	const isStandalone = projectId === STANDALONE_WORKSPACE_ID;
	const preferenceContext =hostId ? `${hostId}:${projectId ?? ""}` : projectId ?? "";
	const persistedPreferences = useMemo(
		() => readTaskComposerPreferences(preferenceContext),
		[preferenceContext],
	);
	const [agentDrafts, setAgentDrafts] = useState<Record<string, TaskComposerAgentPreference>>(() => ({
		...persistedPreferences?.agents,
	}));

	const seedCreatedChatConversation = useCallback(
		(sessionId: string, session: components["schemas"]["ControllersSessionView"] | undefined, input: CreateTaskInput) => {
			if (session?.mode !== "chat") return;
			const paths = input.attachments?.length ? spawnAttachmentPaths(input.attachments.map((attachment) => attachment.mimeType)) : [];
			const seededText = paths.length > 0 ? withSpawnAttachmentReferences(input.brief, paths) : input.brief;
			seedDelegatedConversation(queryClient, sessionId, {
				hostId,
				harness: session.harness || input.agent || "",
				text: seededText,
				clientMessageId: input.clientRequestId,
				createdAt: new Date().toISOString(),
				settings: {
					model: input.model || undefined,
					reasoningEffort: input.effort || undefined,
					approvalMode: input.approvalMode || undefined,
					fastMode: input.fastMode || undefined,
					autoCompactWindow: input.autoCompactWindow || undefined,
				},
			});
			if (!hostId) refreshLocalConversationOnce(queryClient, sessionId);
		},
		[hostId, queryClient],
	);

	const createDaemonTask = useCallback(
		async (input: CreateTaskInput): Promise<string> => {
			try {
				// A file too large to inline is streamed from disk to the daemon first.
				const wireAttachments = input.attachments?.length ? await toWireAttachments(input.attachments, hostId) : undefined;
				const { data, error } = await (hostId ? clientForHost(hostId) : apiClient).POST("/api/v1/orchestrators/delegate", {
					headers: input.attachments?.length ? { "X-AO-Attachment-Upload": "1" } : undefined,
					body: {
						clientRequestId: input.clientRequestId,
						projectId: input.projectId,
						brief: input.brief,
						...(input.branch ? { branch: input.branch } : {}),
						...agentSelectionBody(input),
						...(wireAttachments ? { attachments: wireAttachments } : {}),
						...(input.taskPreparation ? { taskPreparation: input.taskPreparation } : {}),
					},
				});
				if (error) {
					throw new TaskCreateError(
						apiErrorMessage(error, t("newTask.unableToStart")),
						apiErrorCode(error),
						error.details,
					);
				}
				if (!data?.workerId) throw new Error(t("newTask.noSession"));
				seedCreatedChatConversation(data.workerId, data.session, input);
				await publishCreatedSession(queryClient, data.workerId, hostId, data.session);
				return data.workerId;
			} catch (err) {
				if (
					err instanceof TaskCreateError &&
					err.code &&
					READINESS_RECONCILE_CODES.has(err.code) &&
					input.agent
				) {
					try {
						cacheAgentReadiness(queryClient, await ensureAgentReadiness([input.agent], "launch", hostId), hostId);
					} catch {
						// Preserve the launch error when opportunistic reconciliation fails.
					}
				}
				throw err instanceof Error ? err : new Error(t("newTask.unableToStart"));
			}
		},
		[hostId, queryClient, seedCreatedChatConversation, t],
	);

	const createStandaloneTask = useCallback(
		async (input: CreateTaskInput): Promise<string> => {
			try {
			const displayName = sessionNameFromBrief(input.brief) || input.agent || "Standalone agent";
			// A file too large to inline is streamed from disk to the daemon first.
			const wireAttachments = input.attachments?.length ? await toWireAttachments(input.attachments, hostId) : undefined;
			const { data, error } = await (hostId ? clientForHost(hostId) : apiClient).POST("/api/v1/sessions", {
				headers: input.attachments?.length ? { "X-AO-Attachment-Upload": "1" } : undefined,
				body: {
					clientRequestId: input.clientRequestId,
					kind: "worker",
					harness: input.agent as components["schemas"]["SpawnSessionRequest"]["harness"],
					prompt: input.brief,
					displayName,
					model: input.model,
					...(input.effort ? { effort: input.effort } : {}),
					...(input.mode ? { mode: input.mode } : {}),
					...(input.approvalMode ? { approvalMode: input.approvalMode } : {}),
					...(input.accountId ? { accountId: input.accountId } : {}),
					...(wireAttachments ? { attachments: wireAttachments } : {}),
					...(input.fastMode ? { fastMode: true } : {}),
					...(input.autoCompactWindow ? { autoCompactWindow: input.autoCompactWindow } : {}),
				},
			});
			if (error) {
				throw new TaskCreateError(apiErrorMessage(error, t("newTask.unableToStart")), apiErrorCode(error), error.details);
			}
			if (!data?.session.id) throw new Error(t("newTask.noSession"));
			seedCreatedChatConversation(data.session.id, data.session, input);
			await publishCreatedSession(queryClient, data.session.id, hostId, data.session);
			return data.session.id;
			} catch (err) {
				throw err instanceof Error ? err : new Error(t("newTask.unableToStart"));
			}
		},
		[hostId, queryClient, seedCreatedChatConversation, t],
	);

	const createTask = useCallback(
		(input: CreateTaskInput): Promise<string> =>
			isStandalone ? createStandaloneTask(input) : createDaemonTask(input),
		[isStandalone, createStandaloneTask, createDaemonTask],
	);

	const projectQuery = useQuery({
		// A cloud project lives in the control plane, not the local daemon, so this
		// local lookup would 404 (PROJECT_NOT_FOUND); skip it for cloud projects.
		queryKey: hostId ? ["project", hostId, projectId] : ["project", projectId],
		enabled: Boolean(projectId) && !isStandalone,
		queryFn: async () => {
			const { data, error: apiError } = await (hostId ? clientForHost(hostId) : apiClient).GET("/api/v1/projects/{id}", {
				params: { path: { id: projectId ?? "" } },
			});
			if (apiError) throw apiErrorException(apiError);
			if (data?.status !== "ok") throw new Error(t("newTask.configUnavailable"));
			return data.project as Project;
		},
	});
	// A project the host's loaded project list already has is prepared at once,
	// without waiting for the project read above: that read can wait on GitHub
	// for the repo's canonical name, and the preparation's git work is the long
	// part. Any other project still waits for the read.
	const projectListed = useCachedProjectListed(projectId, hostId);
	const prepareProjectId = isStandalone
		? undefined
		: projectListed ? projectId : projectQuery.data?.id;
	useEffect(() => {
		const id = prepareProjectId;
		if (!id) return;
		let client;
		try {
			client = hostId ? clientForHost(hostId) : apiClient;
		} catch {
			return;
		}
		let disposed = false;
		const key = keptPreparationKey(id, hostId);
		const hold = (token: string, aliveAt: number) => {
			taskPreparationRef.current = token;
			taskPreparationAliveAtRef.current = aliveAt;
			setPreparedSessionId(token);
		};
		const kept = takeKeptPreparation(key, hostId);
		if (kept) {
			hold(kept.token, kept.aliveAt);
		} else {
			taskPreparationRef.current = "";
			setPreparedSessionId("");
			const requestedAt = Date.now();
			void client.POST("/api/v1/projects/{id}/tasks/prepare", {
				params: { path: { id } },
			}).then(
				({ data }) => {
					const token = data?.taskPreparation ?? "";
					if (!token) return;
					// A page that has gone keeps it for the next visit to this project.
					if (disposed) {
						keepPreparation(key, { token, aliveAt: requestedAt }, hostId);
						return;
					}
					hold(token, requestedAt);
				},
				() => undefined,
			);
		}
		return () => {
			disposed = true;
			const token = taskPreparationRef.current;
			taskPreparationRef.current = "";
			setPreparedSessionId("");
			// A send in flight claims its preparation; any other is kept for the
			// next visit to this project rather than thrown away.
			if (token && token !== launchingPreparationRef.current) {
				setEarlyAgent(token, undefined, hostId);
				keepPreparation(key, { token, aliveAt: taskPreparationAliveAtRef.current }, hostId);
			}
		};
	}, [hostId, prepareProjectId]);
	const agentsQuery = useAgentReadinessQuery(true, hostId);
	const { settings, error: settingsError } = useSettings(hostId);
	// The composer preselects the agent and model a spawn would actually use
	// instead of parking the controls on a "default" label the user has to
	// remember. Both resolved values remain directly editable.
	// A cloud project is unknown to the local daemon, so the local projectQuery
	// above is disabled for it; its config lives in the control-plane projects
	// list (already fetched as cloudProjects). Reading the worker defaults from
	// the disabled local query is what made a cloud worker ignore
	// config.worker.agent and fall back to claude-code.
	const projectConfig = (projectQuery.data?.config) as
		| {
				worker?: { agent?: string; agentConfig?: { model?: string; mode?: string; effort?: string; permissions?: string } };
				agentConfig?: { model?: string; mode?: string; effort?: string; permissions?: string };
		  }
		| undefined;
	const projectWorkerAgent = projectConfig?.worker?.agent ?? "";
	const globalDefaultAgent = projectQuery.data?.agent ?? "";
	const configuredProjectAgent = projectWorkerAgent || globalDefaultAgent;
	const agentCatalog = agentsQuery.data;
	const readyFallbackAgent = agentCatalog && (isStandalone || projectQuery.data) ? buildRankedAgentOptions({
		agents: agentCatalog.agents,
		priorityRank: DEFAULT_AGENT_PRIORITY_RANK,
		fallbackAgents: [],
	}).find(isReadyAgent)?.id ?? "" : "";
	const configuredDefaultAgent = isStandalone ? readyFallbackAgent
		: configuredProjectAgent || (readyFallbackAgent);
	const rememberedAgent = persistedPreferences?.lastAgent ?? "";
	const availableAgents = agentCatalog?.agents;
	const agentCanRun = (id: string) => Boolean(
		availableAgents?.some((candidate) => candidate.id === id && (hostId ? isLaunchableAgent(candidate) : isReadyAgent(candidate))),
	);
	// A task without a project starts on the Settings default agent when it can
	// run, else the last agent picked here; a project's own agent is unaffected.
	const settingsAgent = isStandalone ? settings?.standaloneDefault?.agent ?? "" : "";
	const defaultWorkerAgent = pickStandaloneAgent({ settingsAgent, lastAgent: rememberedAgent, available: agentCanRun, fallback: configuredDefaultAgent });
	const selectedAgent = agentTouched ? agent : defaultWorkerAgent;
	const accountProvider = agentAccountProviderFor(selectedAgent);
	const accountId = accountProvider ? accountPicks[accountProvider] : undefined;
	// Model catalogs are device-wide, so every local project reads the one catalog
	// per agent. opencode in a cloud project is the exception: its catalog depends
	// on the connected provider, so scope the query by that credential type
	// (credentialModelScope) to show the models the cloud VM will actually run.
	const modelScope = useMemo(() => {
		return "";
	}, [ selectedAgent]);
	const defaultWorkerModel =
		projectConfig?.worker?.agentConfig?.model ?? projectConfig?.agentConfig?.model ?? "";
	const defaultWorkerMode = projectConfig?.worker?.agentConfig?.mode ?? projectConfig?.agentConfig?.mode ?? "";
	const defaultWorkerEffort =
		projectConfig?.worker?.agentConfig?.effort ?? projectConfig?.agentConfig?.effort ?? "";
	const projectModelForSelectedAgent = selectedAgent === configuredProjectAgent
		? defaultWorkerModel
		: "";
	const projectModeForSelectedAgent = selectedAgent === configuredProjectAgent
		? defaultWorkerMode
		: "";
	const rememberedConfigForSelectedAgent = agentDrafts[selectedAgent];
	const rememberedModel = rememberedConfigForSelectedAgent?.model ?? "";
	const rememberedMode = rememberedConfigForSelectedAgent?.mode ?? "";
	const orchestratorModelForSelectedAgent = "";
	const localCatalogInUse = true;
	// Shares the picker's query key, so this is the same fetch, not a second one.
	const localModelCatalogQuery = useQuery({
		...agentModelsQueryOptions(selectedAgent, modelScope, hostId),
		enabled: selectedAgent !== "" && localCatalogInUse,
	});
	// A read that is off still holds this computer's saved catalog, which a cloud task does not run.
	const localCatalog = localCatalogInUse ? localModelCatalogQuery.data : undefined;
	// Local picks name this computer's models, which a Cloud worker may not run,
	// and Cloud picks name the account's, which this computer may not. Moving
	// between a local and a Cloud project parks the picks of the project left,
	// with the picks it remembers for each agent. A pick comes back only to the
	// project it was made in, and only for the agent it was made with: another
	// project, or the same one with another agent now, starts from its own
	// defaults (its project's model and effort, and the agent picks it
	// remembers), as it does without a move. Within one kind picks carry from
	// project to project as they always did.
	const pickOrigin = useRef({ context: preferenceContext, agent: selectedAgent });
	const parkedPicks = useRef<Record<string, ParkedComposerPicks>>({});
	const parkedDrafts = useRef<Record<string, Record<string, TaskComposerAgentPreference>>>({});
	useEffect(() => {
		const origin = pickOrigin.current;
		if (origin.context === preferenceContext) return;
		parkedPicks.current[origin.context] = { agent: origin.agent, model, mode, effort: effort ?? "", modelTouched, effortTouched };
		parkedDrafts.current[origin.context] = { ...agentDrafts };
		pickOrigin.current = { context: preferenceContext, agent: selectedAgent };
		const entered = parkedPicks.current[preferenceContext];
		const ownAgent = entered !== undefined && entered.agent === selectedAgent;
		const keepModel = ownAgent && entered.modelTouched;
		const keepEffort = ownAgent && entered.effortTouched;
		setAgentDrafts({ ...(parkedDrafts.current[preferenceContext] ?? readTaskComposerPreferences(preferenceContext)?.agents) });
		setModel(keepModel ? entered.model : "");
		setMode(keepModel ? entered.mode : "");
		setModelTouched(keepModel);
		setEffort(keepEffort ? entered.effort : undefined);
		setEffortTouched(keepEffort);
		// eslint-disable-next-line react-hooks/exhaustive-deps -- runs on a move only, with the picks as they were
	}, [ preferenceContext]);
	// A pick (model, effort, agent) is made in the project shown, with the agent shown.
	useEffect(() => {
		pickOrigin.current = { context: preferenceContext, agent: selectedAgent };
		// eslint-disable-next-line react-hooks/exhaustive-deps -- records where each pick was made
	}, [model, mode, effort, agent, selectedAgent]);
	const revalidationQuery = useQuery({
		queryKey: [
			"agent-model-revalidation",
			hostId ?? "",
			selectedAgent,
			modelScope,
			localCatalog?.validatedAt ?? "",
		],
		queryFn: () => revalidateAgentModels(selectedAgent, modelScope, hostId),
		enabled: selectedAgent !== "" && localCatalog?.refreshRecommended === true,
		staleTime: Number.POSITIVE_INFINITY,
		retry: false,
	});
	useEffect(() => {
		if (revalidationQuery.data) {
			queryClient.setQueryData(
				agentModelsQueryKey(selectedAgent, modelScope, hostId),
				revalidationQuery.data,
			);
		}
	}, [hostId, modelScope, queryClient, revalidationQuery.data, selectedAgent]);
	const revalidationWarning = revalidationQuery.isError
		? revalidationQuery.error instanceof Error
			? revalidationQuery.error.message
			: t("settings.models.validateFailed")
		: undefined;
	const modelWarningText =
		revalidationWarning ??
		localCatalog?.warning ??
		(localCatalogInUse && localModelCatalogQuery.isError
			? localModelCatalogQuery.error instanceof Error
				? localModelCatalogQuery.error.message
				: t("settings.models.loadFailed")
			: undefined);
	// A login problem behind the catalog warning gets a plain-language notice
	// with the fix in place. A cloud task never runs on this computer's login,
	// so its composer never asks for it.
	const modelAuthIssue = revalidationWarning === undefined ? modelCatalogAuthIssue(localCatalog) : undefined;
	useModelCatalogAuthRecovery(selectedAgent, hostId, modelAuthIssue);
	// Settings → Harness → Models picks the models a picker offers, for Cloud
	// tasks too: a switched-off model is left out of the Cloud catalog as well.
	const { models: localOfferedModels } = useOfferedModels(selectedAgent, localCatalog?.models, {
		hostId,
		keep: [model, mode, projectModelForSelectedAgent, projectModeForSelectedAgent],
	});
	// The daemon marks models this computer's agent CLI is too old for. A cloud task
	// runs on the worker's own CLI, so those marks say nothing about it.
	const offeredModels = useMemo(
		() => (localOfferedModels),
		[ localOfferedModels],
	);
	// A model the project pins that the account's list lacks (Codex lists only the
	// models an account offers) stays selectable, with a note, rather than reading
	// as a bare id with no row behind it. The agent still decides at launch (#5679).
	const unlistedProjectModel = localCatalog && isConcreteModelID(projectModelForSelectedAgent) &&
		!offeredModels.some((item) => item.id === projectModelForSelectedAgent)
		? projectModelForSelectedAgent
		: "";
	const pinnedNote = t("settings.models.pinnedNotListed", { agent: agentLabel(selectedAgent) });
	const localModels = useMemo(() => {
		if (unlistedProjectModel === "") return offeredModels;
		const pinned: AgentModelOption & { note: string } = { id: unlistedProjectModel, label: unlistedProjectModel, isDefault: false, note: pinnedNote };
		return [...offeredModels, pinned];
	}, [offeredModels, pinnedNote, unlistedProjectModel]);
	const localModelCatalog: TaskComposerModelCatalog | undefined = localCatalog
		? {
				allowCustom: localCatalog.allowCustom,
				customModelEntry: localCatalog.customModelEntry,
				models: localModels,
				refreshError: localCatalog.refreshError,
				refreshState: localCatalog.refreshState,
				retryAt: localCatalog.retryAt,
				selectionMode: localCatalog.selectionMode,
			}
		: undefined;
	const modelCatalog: TaskComposerModelCatalog | undefined = localModelCatalog;
	// An unmarked first row is not evidence of what the provider will run.
	const catalogModels = (offeredModels).filter((item) => isConcreteModelID(item.id));
	// Automatic choices never land on a model the picker shows as unavailable.
	const selectableModels = catalogModels.filter(isModelSelectable);
	const catalogDefaultOption =
		selectableModels.find((item) => item.isDefault)?.id ?? "";
	const catalogUsesModes = modelCatalog?.selectionMode === "mode";
	const lastUsedOption = selectableModels
			.filter((item) => item.lastUsedAt)
			.sort((a, b) => Date.parse(b.lastUsedAt ?? "") - Date.parse(a.lastUsedAt ?? ""))[0]?.id ?? "";
	// With nothing remembered, run, or configured, Claude Code opens on the newest Opus.
	const claudeFallbackOption =
		selectedAgent === "claude-code" && !catalogUsesModes
			? splitClaudeModels(selectableModels).current.find((item) => /opus/i.test(modelChoiceLabel(item)))?.id ?? ""
			: "";
	const rememberedModelIsValid =
		isConcreteModelID(rememberedModel) &&
		!catalogModels.some((item) => item.id === rememberedModel && !isModelSelectable(item)) &&
		Boolean(
			modelCatalog &&
				(modelCatalog.allowCustom || catalogModels.some((item) => item.id === rememberedModel)),
		);
	const projectModelIsValid = isConcreteModelID(projectModelForSelectedAgent);
	// Settings → Agents: the standalone default or the agent's default model. It
	// applies only where the project names no model for this agent, and comes
	// before the last pick. One the picker lists as unavailable, or does not list
	// at all, falls through to the last pick and the agent's own default.
	const settingsDefault = settingsDefaultModel(settings, selectedAgent, isStandalone);
	const projectNamesModel = projectModelIsValid || (isConcreteModelID(projectModeForSelectedAgent));
	// Judged on the agent's own catalog before picker filtering: the catalog must
	// list it, selectable and still offered (not switched off). Custom entry is a
	// pick made here, never an automatic default, so an unlisted saved model falls
	// back to the agent's default as Settings says.
	const settingsCatalogEntry = localCatalog?.models?.find((item) => item.id === settingsDefault.model);
	const settingsChoiceListed = isConcreteModelID(settingsDefault.model) && settingsCatalogEntry !== undefined &&
		isModelSelectable(settingsCatalogEntry) && catalogModels.some((item) => item.id === settingsDefault.model);
	// A mode catalog (Amp) saves its mode as the default model.
	const settingsModelIsValid = !projectNamesModel && !catalogUsesModes && settingsChoiceListed;
	const settingsModeIsValid = !projectNamesModel && catalogUsesModes && settingsChoiceListed;
	// The orchestrator's model, unless the picker shows it as one that cannot be picked.
	const orchestratorModelIsValid = orchestratorModelForSelectedAgent !== "" &&
		!catalogModels.some((item) => item.id === orchestratorModelForSelectedAgent && !isModelSelectable(item));
	const rememberedModeIsValid =
		isConcreteModelID(rememberedMode) && catalogModels.some((item) => item.id === rememberedMode);
	// A model is always selected: the provider's default, else the first one listed.
	// A cloud task starts on the project's or the agent's default unless one is chosen.
	const catalogPick = catalogDefaultOption || selectableModels[0]?.id || "";
	// The user's pick for this project and agent, else the project's worker
	// model, else the model its Cloud orchestrator runs now.
	const defaultModelForSelectedAgent =
		(settingsModelIsValid ? settingsDefault.model : "") ||
		(rememberedModelIsValid ? rememberedModel : "") ||
		(projectModelIsValid ? projectModelForSelectedAgent : "") ||
		(orchestratorModelIsValid ? orchestratorModelForSelectedAgent : "") ||
		(!catalogUsesModes && isConcreteModelID(lastUsedOption) ? lastUsedOption : "") ||
		(catalogUsesModes ? "" : catalogDefaultOption) ||
		claudeFallbackOption ||
		(catalogUsesModes ? "" : catalogPick);
	const defaultModeForSelectedAgent =
		(settingsModeIsValid ? settingsDefault.model : "") ||
		(rememberedModeIsValid ? rememberedMode : "") ||
		(isConcreteModelID(projectModeForSelectedAgent) ? projectModeForSelectedAgent : "") ||
		(catalogUsesModes && isConcreteModelID(lastUsedOption) ? lastUsedOption : "") ||
		(catalogUsesModes ? catalogPick : "");
	const selectedModel = model || (modelTouched ? (catalogUsesModes ? "" : catalogPick) : defaultModelForSelectedAgent);
	const selectedMode = mode || (modelTouched ? (catalogUsesModes ? catalogPick : "") : defaultModeForSelectedAgent);
	const selectedModelOrMode = (selectedModel || selectedMode).trim();
	const projectModelOrMode = projectModelForSelectedAgent || projectModeForSelectedAgent;
	// An untouched Settings default is left for the daemon to apply, so one the
	// agent refuses at launch falls back to its own default instead of failing.
	const settingsModelShown = !modelTouched &&
		((settingsModelIsValid && selectedModel === settingsDefault.model) || (settingsModeIsValid && selectedMode === settingsDefault.model));
	// The daemon gives every agent the project's base model, mode and effort, and
	// the worker role's when the role names no agent or this one (its
	// effectiveAgentConfig). Where it would, the shown Settings choice is sent.
	const workerRoleApplies = !projectWorkerAgent || projectWorkerAgent === selectedAgent;
	const daemonProjectValue = (key: "model" | "mode" | "effort") =>
		isStandalone ? "" : (workerRoleApplies ? projectConfig?.worker?.agentConfig?.[key] : "") || projectConfig?.agentConfig?.[key] || "";
	const daemonSeesProjectModel = daemonProjectValue("model") !== "" || daemonProjectValue("mode") !== "";
	const daemonSeesProjectEffort = daemonProjectValue("effort") !== "";
	const modelFromSettings = settingsModelShown && !daemonSeesProjectModel;
	const requestedModel = modelFromSettings ? undefined : isStandalone
		// Standalone sessions have no project config to inherit. If the UI shows a
		// concrete catalog default, send it explicitly; otherwise the native agent
		// may launch with a different harness-owned default than the one displayed.
		? (isConcreteModelID(selectedModelOrMode) ? selectedModelOrMode : undefined)
		: selectedModelOrMode && selectedModelOrMode !== projectModelOrMode && (
				selectedModelOrMode !== catalogDefaultOption || isConcreteModelID(projectModelOrMode) ||
				(!catalogUsesModes && !projectModelOrMode)
			) ? selectedModelOrMode : undefined;
	// A local task starts its Chat with these: Fast mode where the model has it, and
	// the agent's own compaction where AO can set it. A Cloud task has neither.
	const startModel = catalogModels.find((item) => item.id === selectedModelOrMode) ?? catalogModels.find((item) => item.isDefault);
	const requestedFast = fastMode && Boolean(startModel?.supportsFast) ? true : undefined;
	const compactKind = autoCompactKind(selectedAgent, selectedModelOrMode || startModel?.id);
	const requestedAutoCompact = compactKind && (compactKind === "window" ? autoCompactWindow !== "off" : autoCompactWindow === "off")
		? autoCompactWindow
		: undefined;
	// An effort the user chose for this project and agent. A Cloud project's
	// saved before choices were marked may never have been chosen (a launch
	// saved the level shown), so it applies only where nothing else names one.
	// A local project's saved effort is the user's, as it always was.
	const rememberedEffortIsExplicit = Boolean(
		rememberedConfigForSelectedAgent &&
			Object.prototype.hasOwnProperty.call(rememberedConfigForSelectedAgent, "effort"),
	);
	const unmarkedRememberedEffort = "";
	const projectEffortForSelectedAgent = selectedAgent === configuredProjectAgent ? defaultWorkerEffort : "";
	// The orchestrator's effort comes with its model, only where Cloud's catalog
	// lists that level for it: a turn with a level its model lacks is refused.
	const orchestratorEffort = "";
	// The effort that goes with the model shown: the project's with the
	// project's model, the orchestrator's with the orchestrator's.
	const effortWithSelectedModel = projectModelIsValid && selectedModel === projectModelForSelectedAgent
		? projectEffortForSelectedAgent || orchestratorEffort
		: orchestratorEffort || projectEffortForSelectedAgent;
	// The Settings default's effort goes with its model, or with the model shown
	// when Settings names an effort alone. A project's own effort or model wins.
	const settingsEffortApplies = settingsDefault.effort !== "" && !projectNamesModel && !projectEffortForSelectedAgent &&
		(settingsDefault.model ? settingsModelShown : !modelTouched);
	const defaultEffortForSelectedAgent = settingsEffortApplies
		? settingsDefault.effort
		: rememberedEffortIsExplicit
		? (rememberedConfigForSelectedAgent?.effort ?? "")
		: effortWithSelectedModel || unmarkedRememberedEffort;
	// The effort shown comes from Settings or what this project remembers, so a launch sends it as a choice.
	const effortFromPreference = settingsEffortApplies || rememberedEffortIsExplicit || (!effortWithSelectedModel && unmarkedRememberedEffort !== "");
	const resetEffortForModel = useCallback(
		(value: string) => setEffort(effortTouched ? value : undefined),
		[effortTouched],
	);
	const { selected: effortModel } = useModelTuning({
		models: catalogModels,
		model: selectedModel,
		effort: effort ?? defaultEffortForSelectedAgent,
		onEffortChange: setEffort,
		onEffortReset: resetEffortForModel,
	});
	const effortOptions = effortModel?.efforts?.filter((option) => option && option.toLowerCase() !== "default") ?? [];
	const defaultEffortSupported =
		!effortModel ||
		effortModel.efforts === undefined ||
		effortModel.efforts.includes(defaultEffortForSelectedAgent);
	const resolvedEffort = effort !== undefined
		? effort
		: ((defaultEffortSupported ? defaultEffortForSelectedAgent : ""));
	const inheritedEffort = selectedAgent === configuredProjectAgent ? defaultWorkerEffort : "";
	const implicitEffort = inheritedEffort || effortModel?.defaultEffort || "";
	const selectedAgentLabel = availableAgents?.find((item) => item.id === selectedAgent)?.label || selectedAgent;
	useResetStaleProjectTuning({
		projectId: isStandalone ? undefined : projectQuery.data?.id,
		hostId,
		agent: selectedAgent,
		agentLabel: selectedAgentLabel,
		projectAgent: configuredProjectAgent,
		config: projectQuery.data?.config,
		catalog: localCatalog,
	});
	// A cloud project's Chat-capable harnesses come from the control plane, as a
	// local project's come from the daemon.
	const chatHarnesses = settings?.chatHarnesses;
	const requiresTuiFallback =
		selectedAgent !== "" &&
		settings?.defaultSessionMode === "chat" &&
		!(chatHarnesses ?? []).includes(selectedAgent);
	const usesChatPermissions = !requiresTuiFallback && settings?.defaultSessionMode === "chat";
	const permissionDiscovery = useChatPermissionModesQuery(hostId, usesChatPermissions ? selectedAgent : undefined);
	const chatPermissionModes = permissionDiscovery.data?.modes.get(selectedAgent);
	const projectPermissions = projectConfig?.worker?.agentConfig?.permissions ?? projectConfig?.agentConfig?.permissions;
	const wantedApproval = approvalMode ?? (APPROVAL_MODES.includes(projectPermissions as ApprovalMode) ? projectPermissions as ApprovalMode : settings?.harnessDefaults?.[selectedAgent]?.permissions ?? "auto");
	// An inherited or stale choice cannot invent an ACP mode. Use the agent's
	// normal approval behavior when it has no alternatives, never implicitly bypass.
	// Keep the chosen policy intact so switching back restores it.
	const usesNativePermissions = usesChatPermissions && chatPermissionModes?.length === 1 && chatPermissionModes[0] === "default";
	const effectiveApproval = usesNativePermissions ? "default" : wantedApproval;
	// Preserve omission so the daemon can apply project and harness defaults.
	// Only a default-only catalog needs a correction in the launch payload.
	const launchApproval = usesNativePermissions ? "default" : approvalMode;
	// With no provider default for the reported levels AO picks one, shows it as
	// selected, and sends it, so the picker matches what the task runs with.
	const aoDefaultEffort = requiresTuiFallback ? undefined : fallbackEffort(effortOptions, implicitEffort);
	const effectiveEffort = resolvedEffort && resolvedEffort !== "default"
		? resolvedEffort
		: aoDefaultEffort ?? (isStandalone && effortOptions.includes(implicitEffort) ? implicitEffort : "");
	// Cursor's effort and thinking are part of its model id; its effort button swaps the id.
	const cursorFamilies = listsModelVariants(selectedAgent)
		? collapseModelVariants((modelCatalog?.models ?? []).filter((item) => isConcreteModelID(item.id)))
		: undefined;
	const cursorChoice = cursorFamilies ? findModelVariant(cursorFamilies, selectedModel) : undefined;
	const pickCursorVariant = (want: { effort?: string; thinking?: boolean }) => {
		if (!cursorChoice) return;
		setModel(pickModelVariant(cursorChoice.family, { ...cursorChoice.variant, ...want }).id);
		setModelTouched(true);
	};
	const requestedEffort = listsModelVariants(selectedAgent)
		? undefined
		// Like the model, an untouched Settings effort is the daemon's to apply, but
		// only with the model: the daemon applies a saved effort only to a request
		// that names no model, so beside a sent model it is sent too.
		: !effortTouched && settingsEffortApplies && modelFromSettings && !daemonSeesProjectEffort
		? undefined
		: isStandalone
		// Standalone sessions have no project role to inherit from. Send the
		// concrete effort shown by the picker even when the UI is retrying in TUI
		// mode, otherwise the native harness may use a different default.
		? (effectiveEffort || undefined)
		: effortTouched || effortFromPreference
			// With the model left to the daemon, a picked effort is sent even at the
			// catalog default, or the daemon would put the Settings effort in its place.
			? !effectiveEffort || (effectiveEffort === implicitEffort && !(effortTouched && modelFromSettings) && !(settingsEffortApplies && daemonSeesProjectEffort)) ? undefined : effectiveEffort
			: aoDefaultEffort;
	const effortAvailability: EffortAvailability = requiresTuiFallback
		? "launch-unavailable"
		: !effortModel || effortModel.efforts === undefined
			? "unknown"
			: effortOptions.length > 0
				? "supported"
				: "unsupported";
	// An omitted agent or failed permission probe must still reach daemon admission
	// and its default-Chat-to-TUI fallback once initial discovery settles.
	const canSubmit =
		(hostConnected &&
		Boolean(projectId)) &&
		(!usesChatPermissions || !permissionDiscovery.isPending) &&
		(!isStandalone || selectedAgent !== "") &&
		selectedAgent !== "" &&
		(!hostId || Boolean(agentCatalog?.agents.some((candidate) => candidate.id === selectedAgent && isLaunchableAgent(candidate)))) &&
		(isStandalone || projectQuery.data !== undefined) &&
		settings !== undefined &&
		(!hostId || agentsQuery.isSuccess);
	// Named for its remote origins; a local project that failed to load reports here too.
	// A cloud project is not read locally, so a lookup made before it was known to be
	// a cloud project must not linger as its error.
	// Scratchpad has no project agent to fall back to: with no ready agent, or no agent
	// list at all, a send could never start, so it says why at once.
	const standaloneAgentError = selectedAgent === ""
		? agentsQuery.error instanceof Error ? agentsQuery.error.message : agentsQuery.isSuccess ? t("newTask.noReadyAgent") : undefined
		: undefined;
	// Scratchpad never reads a project, but its disabled query still sees an entry
	// another view cached under the same key, so that entry's error is not its own.
	const projectError = isStandalone ? undefined : projectQuery.error;
	const remoteLoadError = !hostId ? (projectError instanceof Error ? projectError.message : (settings === undefined ? settingsError : undefined) ?? standaloneAgentError) : !hostConnected ? t("remote.hostOffline") :
		[projectError, agentsQuery.error].find((cause): cause is Error => cause instanceof Error)?.message ?? settingsError ??
			(agentsQuery.isSuccess && !agentCatalog?.agents.some(isLaunchableAgent) ? t("remote.noReadyAgent") : standaloneAgentError);
	const refreshSelectedModels = useCallback(async () => {
		const refreshed = await refreshAgentModels(selectedAgent, modelScope, hostId);
		queryClient.setQueryData(agentModelsQueryKey(selectedAgent, modelScope, hostId), refreshed);
	}, [ hostId, modelScope, queryClient, selectedAgent]);
	const openGlobalSettings = useUiStore((state) => state.openGlobalSettings);
	const startAgentLogin = useCallback(() => {
		openGlobalSettings("harness", {
			focusAgentId: selectedAgent,
			...(hostId ? { hostId } : {}),
			// A cloud task runs on the cloud connection, so that is the login to fix.
			harnessView: "local",
			startLogin: true,
			preserveProject: true,
		});
	}, [hostId, openGlobalSettings, selectedAgent]);
	// An expired login whose refresh token is still in date needs nothing from
	// the user on this computer: its daemon lets the task start and the agent
	// renews the token as it launches. A remote host may run an older daemon
	// that still rejects the spawn for a stale catalog, so keep the notice there.
	const loginRenewsItself = modelAuthIssue === "expired" && !hostId;
	const showModelNotice = Boolean(modelAuthIssue) && !loginRenewsItself;
	// Reading the list again can clear a failed or stale read, not a model the
	// account's own list lacks: that one is changed in the picker or settings.
	const modelWarningRetries = !(false);
	const modelWarning = modelAuthIssue && showModelNotice ? (
		<ModelCatalogNotice
			agentLabel={selectedAgentLabel}
			issue={modelAuthIssue}
			detail={modelWarningText}
			onLogin={startAgentLogin}
			onRetry={refreshSelectedModels}
		/>
	) : modelAuthIssue ? undefined : modelWarningText;
	// An endpoint that takes over the harness, or replaces its endpoint, runs
	// only the models it lists: a pick from the list before it starts over on
	// the endpoint's default.

	useEffect(() => () => clearAttachments(), [clearAttachments]);

	// What the composer remembers for the selected agent, on a launch or on a
	// switch to another agent. A Cloud project keeps only what the user chose,
	// now or before: a model or effort shown because nothing was chosen is not
	// a preference, and remembering it would freeze it over the project's and
	// the orchestrator's from then on. A local project saves what it always did.
	const rememberedPreference = (on: "launch" | "agent-switch"): TaskComposerAgentPreference => {
		const modelChosen = modelTouched || rememberedModelIsValid || rememberedModeIsValid;
		const keepModel = on === "agent-switch" || modelChosen;
		return {
			model: selectedModel && keepModel ? requestedModel ?? "" : "",
			mode: selectedMode && keepModel ? requestedModel ?? "" : "",
			...(requestedEffort !== undefined ? { effort: requestedEffort } : {}),
		};
	};

	// Rejects with the create error after recording it (and any fallback) here.
	const launch = async (brief: string, { interfaceMode, approvalMode: requestedApproval, clientRequestId, replay, attachments: files }: TaskLaunchOptions = {}): Promise<string> => {
		if (!projectId || !canSubmit || isSubmitting) {
			throw new Error(remoteLoadError ?? (t("newTask.unableToStart")));
		}

		setIsSubmitting(true);
		setError(undefined);
		setStatus(undefined);
		setErrorAction(undefined);
		setFallbackAction(undefined);
		const heldPreparation = taskPreparationRef.current;
		launchingPreparationRef.current = heldPreparation;
		let submittedPreparation = heldPreparation;
		try {
			const readinessCatalog = queryClient.getQueryData<AgentReadiness>(agentReadinessQueryKeyForHost(hostId)) ?? agentCatalog;
			const cachedAgent = readinessCatalog?.agents.find((candidate) => candidate.id === selectedAgent);
			const cachedReady = cachedAgent?.effectiveReadiness === "ready"
				&& cachedAgent.installation.freshness !== "stale"
				&& cachedAgent.authentication.freshness !== "stale";
			if (selectedAgent && !cachedReady) {
				// This check lacks the selected project's cwd and environment, so it
				// is advisory: the project-aware launch path remains authoritative.
				// It refreshes the readiness snapshot in the background rather than
				// holding the launch for a CLI probe that can take seconds.
				void Promise.resolve()
					.then(() => ensureAgentReadiness([selectedAgent], "launch", hostId))
					.then((readiness) => cacheAgentReadiness(queryClient, readiness, hostId))
					.catch(() => {});
			}
			const attachmentPayloads = files ?? (getAttachments().length > 0 || hasPendingWork() ? await toSettledPayload() : []);
			// One that resolved while the checks above ran is claimed too.
			submittedPreparation = heldPreparation || taskPreparationRef.current;
			launchingPreparationRef.current = submittedPreparation;
			const request: CreateTaskInput = {
				projectId,
				brief,
				...(branchOverride && !isStandalone ? { branch: branchOverride } : {}),
				...(replay ? {
					agent: replay.agent as CreateTaskInput["agent"],
					model: replay.model,
					effort: replay.effort,
					mode: replay.mode ?? (undefined),
					approvalMode: replay.approvalMode,
					accountId: replay.accountId,
					fastMode: replay.fastMode,
					autoCompactWindow: replay.autoCompactWindow,
				} : {
					agent: selectedAgent ? (selectedAgent as CreateTaskInput["agent"]) : undefined,
					model: requestedModel,
					// Only explicit Codex picks set this; agent changes reset it, and TUI retries preserve it.
					effort: requestedEffort,
					// The local daemon applies the default session mode itself; the control
					// plane has none, so a cloud task carries it.
					mode: interfaceMode ?? (undefined),
					approvalMode: requestedApproval ?? launchApproval,
					accountId,
					fastMode: requestedFast,
					autoCompactWindow: requestedAutoCompact,
				}),
				attachments: attachmentPayloads.length > 0 ? attachmentPayloads : undefined,
				taskPreparation: submittedPreparation || undefined,
			};
			// The endpoint of the agent this task starts. A replay repeats the one
			// it ran on, or none, whatever endpoint the agent has now.
			const { taskPreparation: _, attachments: _attachments, ...requestPayload } = request;
			const payload = JSON.stringify({ ...requestPayload, attachmentIds: attachments.map((attachment) => attachment.id) });
			if (requestRef.current?.payload !== payload) {
				requestRef.current = { payload, id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}` };
			}
			const createRequest = { ...request, clientRequestId: clientRequestId ?? requestRef.current.id };
			let sessionId: string;
			try {
				sessionId = await createTask(createRequest);
			} catch (err) {
				// A model list that went stale cannot vouch for the effort. Refresh it and
				// retry once; the same request id cannot create a second session.
				if (!(err instanceof TaskCreateError) || err.code !== "MODEL_CAPABILITIES_UNAVAILABLE") throw err;
				await refreshSelectedModels().catch(() => undefined);
				try {
					sessionId = await createTask(createRequest);
				} catch (retryErr) {
					if (!(retryErr instanceof TaskCreateError) || retryErr.code !== "MODEL_CAPABILITIES_UNAVAILABLE") throw retryErr;
					throw new TaskCreateError(
						t("newTask.modelCheckUnavailable", {
							agent: selectedAgentLabel,
							defaultValue: "Couldn't confirm {{agent}}'s models right now. Try again in a moment.",
						}),
						retryErr.code,
						undefined,
						retryErr.status,
					);
				}
			}
			const preparationAfterSubmit = taskPreparationRef.current;
			taskPreparationRef.current = "";
			if (submittedPreparation && sessionId !== submittedPreparation) {
				cancelTaskPreparation(submittedPreparation, hostId);
			}
			if (preparationAfterSubmit && preparationAfterSubmit !== submittedPreparation && preparationAfterSubmit !== sessionId) {
				cancelTaskPreparation(preparationAfterSubmit, hostId);
			}
			if (selectedAgent) {
				const preference = rememberedPreference("launch");
				setAgentDrafts((current) => {
					const prev = current[selectedAgent];
					if (
						prev &&
						prev.model === preference.model &&
						prev.mode === preference.mode &&
						prev.effort === preference.effort &&
						prev.effortChosen === preference.effortChosen
					) return current;
					return { ...current, [selectedAgent]: preference };
				});
				rememberTaskComposerPreference(preferenceContext, selectedAgent, preference);
			}
			return sessionId;
		} catch (err) {
			const canBypassApprovals =
				err instanceof TaskCreateError &&
				err.code === "SESSION_MODE_UNSUPPORTED" &&
				hasErrorDetail(err.details, "missingCapabilities", "approvals") &&
				hasErrorDetail(err.details, "allowedApprovalModes", "bypass-permissions");
			setFallbackAction(
				canBypassApprovals
					? "bypass-permissions"
					: !isChatOnlyAgent(selectedAgent) && interfaceMode !== "tui" &&
							err instanceof TaskCreateError &&
							Boolean(err.code && CHAT_PREFLIGHT_CODES.has(err.code))
						? "tui"
						: undefined,
			);
			// A page that has since left this preparation no longer offers it for a retry.
			if (submittedPreparation && taskPreparationRef.current !== submittedPreparation) cancelTaskPreparation(submittedPreparation, hostId);
			let message = err instanceof Error ? err.message : t("newTask.unableToStart");
			if (err instanceof TaskCreateError) {
				if (err.code === "UNSUPPORTED_MODEL") {
					if (!modelTouched && catalogDefaultOption) {
						if (catalogUsesModes) setMode(catalogDefaultOption);
						else setModel(catalogDefaultOption);
						setModelTouched(true);
						message = t("newTask.savedModelUnsupported", { defaultValue: "The saved model is unavailable. The agent default is selected. Review it and start again." });
					} else message = t("newTask.selectedModelUnsupported", { defaultValue: "The selected model is unavailable. Choose another model before starting." });
				} else if (err.code === "UNSUPPORTED_EFFORT") {
					if (!effortTouched) {
						setEffort(effortModel?.defaultEffort ?? "");
						setEffortTouched(true);
						message = t("newTask.savedEffortUnsupported", { defaultValue: "The saved effort is unavailable. The agent default is selected. Review it and start again." });
					} else message = t("newTask.selectedEffortUnsupported", { defaultValue: "The selected effort is unavailable. Choose another level before starting." });
				} else if (err.code === "AGENT_BINARY_NOT_FOUND") {
					setErrorAction("install-agent");
					message = t("newTask.agentNotInstalled", { defaultValue: "This agent is not installed. Open Agents settings to install it, then try again." });
				} else if (err.code === "DEFAULT_BRANCH_UNRESOLVED") {
					message = t("newTask.branchUnresolved", { defaultValue: "Choose a base branch in project settings, then start again." });
				} else if (err.code === "BRANCH_ALREADY_EXISTS") {
					setErrorAction("choose-branch");
					message = err.message;
				} else if (err.code === "BRANCH_CHECKED_OUT_ELSEWHERE") {
					if (!isStandalone) {
						setErrorAction("choose-branch");
						message = t("newTask.branchInUse", { defaultValue: "That branch is open in another worktree. Choose a new branch to start this task." });
					} else message = t("newTask.branchInUseElsewhere", { defaultValue: "That branch is open elsewhere. Choose another project or try again later." });
				}
			}
			setError(message);
			throw err instanceof TaskCreateError
				? new TaskCreateError(message, err.code, err.details, err.status)
				: err instanceof Error ? err : new Error(message);
		} finally {
			launchingPreparationRef.current = "";
			setIsSubmitting(false);
		}
	};
	// The interface a plain submit asks for; a TUI-only agent cannot open Chat.
	const submitMode: TaskLaunchOptions["interfaceMode"] = isChatOnlyAgent(selectedAgent) ? "chat" : requiresTuiFallback ? "tui" : undefined;
	// A branch of the user's own does not use the prepared worktree.
	const earlyAgentSelection = preparedSessionId && canSubmit && !isSubmitting && !branchOverride
		? JSON.stringify(agentSelectionBody({
			agent: selectedAgent as CreateTaskInput["agent"],
			model: requestedModel,
			effort: requestedEffort,
			mode: submitMode,
			approvalMode: launchApproval,
			accountId,
			fastMode: requestedFast,
			autoCompactWindow: requestedAutoCompact,
		}))
		: "";
	useEffect(() => {
		if (!earlyAgentSelection) return;
		const timer = window.setTimeout(() => setEarlyAgent(preparedSessionId, JSON.parse(earlyAgentSelection), hostId), EARLY_AGENT_DELAY_MS);
		return () => window.clearTimeout(timer);
	}, [earlyAgentSelection, hostId, preparedSessionId]);
	// A branch override sends without this worktree, so its agent stops.
	const earlyAgentReleased = Boolean(preparedSessionId && canSubmit && !isSubmitting && branchOverride);
	useEffect(() => {
		if (earlyAgentReleased) setEarlyAgent(preparedSessionId, undefined, hostId);
	}, [earlyAgentReleased, hostId, preparedSessionId]);
	const launchFallback = (brief: string, clientRequestId?: string, files?: FileAttachmentPayload[]) =>
		fallbackAction === "bypass-permissions"
			? launch(brief, { interfaceMode: isChatOnlyAgent(selectedAgent) ? "chat" : undefined, approvalMode: "bypass-permissions", clientRequestId, attachments: files })
			: launch(brief, { interfaceMode: "tui", clientRequestId, attachments: files });

	const changeAgent = (value: string) => {
		setError(undefined);
		setStatus(undefined);
		setErrorAction(undefined);
		setBranchOverride("");
		if (selectedAgent) {
			const preference = rememberedPreference("agent-switch");
			setAgentDrafts((current) => ({ ...current, [selectedAgent]: preference }));
		}
		setAgent(value);
		setAgentTouched(true);
		setModel("");
		setMode("");
		setEffort(undefined);
		setModelTouched(false);
		setEffortTouched(false);
		setFastMode(false);
		setAutoCompactWindow(undefined);
	};

	// The agents the new chat page's picker offers, ranked as in New Task. Locally only
	// installed agents whose sign-in is known to be usable: an "Auth unknown" agent may
	// not start, so it stays in Harness settings. A remote host's readiness can be
	// unknown without anything being wrong, so there definite failures alone are left out.
	// The chat agents, and any installed agent that is not signed in, are still offered
	// dimmed with the reason, so the picker opens their setup instead of hiding them.
	const agentChoices = useMemo((): Array<{ id: string; label: string; unavailable?: string }> => {
		const agents = agentCatalog?.agents;
		const ranked = buildRankedAgentOptions({
			agents,
			priorityRank: DEFAULT_AGENT_PRIORITY_RANK,
			fallbackAgents: AGENT_OPTIONS.map((agent) => unknownAgentReadiness(agent, agentLabel(agent))),
		});
		if (!agents) return ranked.map(({ id, label }) => ({ id, label }));
		const runs = hostId ? isLaunchableAgent : startsLocally;
		const chatAgents = chatSwitchTargets(settings?.chatHarnesses);
		const offeredForSetup = (agent: AgentInfo) => (chatAgents.includes(agent.id) || agent.authentication.state === "unauthorized");
		return ranked.flatMap((agent) => {
			if (runs(agent)) return [{ id: agent.id, label: agent.label }];
			if (!offeredForSetup(agent)) return [];
			const unavailable = agent.installation.state === "not_installed" ? t("agentSwitch.notInstalled")
				: agent.authentication.state === "unauthorized" ? t("agentSwitch.notSignedIn")
				: t("agentSelector.needsSetup");
			return [{ id: agent.id, label: agent.label, unavailable }];
		});
	}, [agentCatalog?.agents, hostId, settings?.chatHarnesses, t]);
	const catalogProjectId = isStandalone ? "" : projectId ?? "";
	// A pick from the picker's other agents: that agent, with the model and effort chosen
	// alongside it, if any. Its catalog is cached, since the picker lists its models.
	const switchAgent = (harness: string, pick: { model?: string; effort?: string } = {}) => {
		if (harness !== selectedAgent) changeAgent(harness);
		if (pick.model) {
			// Cloud's lists name models only; this computer's may name launch modes.
			const catalog = queryClient.getQueryData(agentModelsQueryOptions(harness, catalogProjectId, hostId).queryKey);
			if (catalog?.selectionMode === "mode") {
				setMode(pick.model);
				setModel("");
			} else {
				setModel(pick.model);
				setMode("");
			}
			setModelTouched(true);
		}
		if (pick.effort && !listsModelVariants(harness)) {
			setEffort(pick.effort);
			setEffortTouched(true);
		}
	};

	// A cloud task shows the effort it sends.
	const shownEffort = resolvedEffort;
	const showEffort = cursorChoice ? cursorChoice.family.efforts.length > 1 : !requiresTuiFallback && (effortOptions.length > 0 || Boolean(shownEffort && shownEffort !== "default"));
	// The same choices in the chat composer's shape, so the new chat page can use its settings bar.
	// The orchestrator's model says so in the model menus.
	const orchestratorModelHint = orchestratorModelIsValid
		? { id: orchestratorModelForSelectedAgent, label: t("newTask.sameAsOrchestrator") }
		: undefined;
	// The project's off-catalog pin is listed here too, so /new can re-select it, but
	// it is never the default and stays out of the catalog the automatic picks read.
	const chatModels = useMemo<ChatModel[]>(() => [
		...catalogModels.map((item) => ({
			id: item.id,
			displayName: item.id === "auto" ? t("settings.models.autoRouteLabel") : catalogUsesModes ? modelChoiceLabel(item) : item.label,
			default: Boolean(item.isDefault),
			efforts: item.efforts,
			defaultEffort: item.defaultEffort,
			...(item.supportsFast ? { supportsFast: true } : {}),
			...({}),
			...(orchestratorModelHint?.id === item.id ? { hint: orchestratorModelHint.label } : {}),
		})),
		...(unlistedProjectModel !== "" && !catalogModels.some((item) => item.id === unlistedProjectModel)
			? [{ id: unlistedProjectModel, displayName: unlistedProjectModel, default: false, hint: pinnedNote }]
			: []),
	], [catalogModels, catalogUsesModes, orchestratorModelHint?.id, orchestratorModelHint?.label, pinnedNote, t, unlistedProjectModel]);
	const turnSettings: TurnSettings = {
		model: (selectedModel || selectedMode) || undefined,
		reasoningEffort: showEffort && !listsModelVariants(selectedAgent) ? effectiveEffort || undefined : undefined,
		// Display the inherited policy even when the daemon applies it at launch.
		approvalMode: effectiveApproval,
		...(requestedFast ? { fastMode: true } : {}),
	};
	const chooseTurnSettings = (next: TurnSettings) => {
		if ((next.model ?? "") !== (turnSettings.model ?? "")) {
			if (catalogUsesModes) {
				setMode(next.model ?? "");
				setModel("");
				setEffort(effortTouched ? "" : undefined);
			} else {
				setModel(next.model ?? "");
				setMode("");
			}
			setModelTouched(true);
		}
		if ((next.reasoningEffort ?? "") !== (turnSettings.reasoningEffort ?? "")) {
			setEffort(next.reasoningEffort ?? "");
			setEffortTouched(true);
		}
		if (next.approvalMode && next.approvalMode !== turnSettings.approvalMode) setApprovalMode(next.approvalMode);
		if (Boolean(next.fastMode) !== Boolean(turnSettings.fastMode)) setFastMode(Boolean(next.fastMode));
	};
	return {
		launch,
		launchFallback,
		// What a plain send would request right now, to save alongside a send.
		launchSnapshot: (): LaunchReplay => ({
			agent: selectedAgent || undefined,
			model: requestedModel,
			effort: requestedEffort,
			approvalMode: launchApproval,
			mode: submitMode,
			accountId,
			fastMode: requestedFast,
			autoCompactWindow: requestedAutoCompact,
			modelConnectionId: undefined,
		}),
		account: accountProvider ? {
			provider: accountProvider,
			value: accountId,
			choose: (id: string | undefined) => setAccountPicks((picks) => ({ ...picks, [accountProvider]: id })),
		} : undefined,
		// The interface a plain send starts in, including the Settings default.
		effectiveInterface: (submitMode ?? settings?.defaultSessionMode ?? "tui") as "chat" | "tui",
		refreshModels: refreshSelectedModels,
		preparedSessionId,
		notePreparationUsed,
		submitMode,
		canSubmit,
		isSubmitting,
		isDirty: modelTouched || effortTouched || attachments.length > 0,
		error,
		status,
		errorAction: errorAction === "install-agent" ? {
			label: t("newTask.openHarnessSettings", { defaultValue: "Open Agents settings" }),
			onClick: () => openGlobalSettings("harness", { focusAgentId: selectedAgent, ...(hostId ? { hostId } : {}), harnessView: "local", preserveProject: true }),
		} : errorAction === "choose-branch" ? {
			label: t("newTask.chooseNewBranch", { defaultValue: "Choose new branch" }),
			input: {
				label: t("newTask.newBranchPrompt", { defaultValue: "New branch name" }),
				value: branchDraft,
				onChange: setBranchDraft,
			},
			onClick: () => {
				if (!branchDraft.trim()) return;
				setBranchOverride(branchDraft.trim());
				setErrorAction(undefined);
				setError(undefined);
				setStatus(t("newTask.newBranchReady", { branch: branchDraft.trim(), defaultValue: "Branch {{branch}} selected for your next task." }));
			},
		} : undefined,
		remoteLoadError,
		// "Set one up in Settings" gets the way there. A remote host's agents are set up on that host.
		remoteLoadErrorAction: !hostId && remoteLoadError === t("newTask.noReadyAgent") ? {
			label: t("newTask.openHarnessSettings", { defaultValue: "Open Agents settings" }),
			onClick: () => openGlobalSettings("harness", { harnessView: "local", preserveProject: true }),
		} : undefined,
		modelWarning,
		modelWarningRetries,
		fallbackAction,
		fallbackLabel: fallbackAction === "bypass-permissions"
			? t("newTask.startWithoutApprovals", { defaultValue: "Start without approvals" })
			: t("newTask.createAsTui"),
		agent: {
			label: t("newTask.agent"),
			placeholder: t("newTask.selectAgent"),
			value: selectedAgent,
			agents: agentCatalog?.agents,
			disabled:
				isSubmitting || (agentsQuery.isFetching && agentCatalog === undefined),
			onChange: changeAgent,
		},
		model: {
			agentId: selectedAgent,
			agentLabel: selectedAgentLabel,
			projectId: isStandalone ? "" : (projectId ?? ""),
			disabled: isSubmitting,
			value: selectedModel,
			mode: selectedMode,
			catalog: modelCatalog,
			fetching: localModelCatalogQuery.isFetching,
			loading:
				selectedAgent !== "" &&
				(localCatalogInUse
					? localModelCatalogQuery.isFetching && localModelCatalogQuery.data === undefined
					: false),
			onModelChange: (value: string) => {
				setModel(value);
				setMode("");
				setModelTouched(true);
				const nextEfforts = modelCatalog?.models?.find((item) => item.id === value)?.efforts;
				const keepUnknown = false;
				setEffort((current) => {
					const active = current ?? (defaultEffortForSelectedAgent);
					if (active === "" || keepUnknown || nextEfforts?.includes(active)) return current;
					return effortTouched ? "" : undefined;
				});
			},
			onModeChange: (value: string) => {
				setMode(value);
				setModel("");
				setModelTouched(true);
				// A mode replaces the model entirely, so no model vouches for a
				// previously chosen level any more.
				setEffort(effortTouched ? "" : undefined);
			},
		},
		effort: cursorChoice ? {
			disabled: isSubmitting,
			options: cursorChoice.family.efforts,
			value: cursorChoice.variant.effort ?? "",
			onChange: (value: string) => pickCursorVariant({ effort: value }),
		} : {
			disabled: isSubmitting,
			options: effortOptions,
			value: effectiveEffort,
			onChange: (value: string) => {
				setEffort(value);
				setEffortTouched(true);
			},
		},
		attachments: {
			items: attachments.map(({ id, name, dataUrl }) => ({ id, name, previewUrl: dataUrl })),
			error: attachmentError,
			onAddFiles: (files: File[]) => void addFiles(files),
			onRemove: removeAttachment,
		},
		showEffort,
		chatModels,
		approvalModes: usesChatPermissions ? chatPermissionModes ?? [] : undefined,
		turnSettings,
		chooseTurnSettings,
		// The agent's own compaction for a local task, where AO can set it; it starts with it.
		autoCompact: compactKind
			? { value: requestedAutoCompact, beforeStart: true, onChange: setAutoCompactWindow }
			: undefined,
		agentChoices,
		catalogProjectId,
		// The agents a Cloud task runs on their own endpoint, with its models.
		catalogEndpointCatalogs: undefined,
		switchAgent,
		renderAgentControl: (control: TaskComposerAgentControl) => <DesktopAgentControl {...control} hostId={hostId} manageView={"local"} />,
		renderEffortControl: (control: TaskComposerEffortControl) => <TaskEffortPicker {...control} value={control.value} defaultEffort={cursorChoice ? undefined : inheritedEffort || effortModel?.defaultEffort} availability={cursorChoice ? "supported" : effortAvailability}
			footer={cursorChoice?.family.hasThinkingChoice ? <ToggleRow label={t("agentSwitch.thinking")} checked={cursorChoice.variant.thinking} onChange={(thinking) => pickCursorVariant({ thinking })} /> : undefined} />,
		renderModelControl: (control: TaskComposerModelControl) => <TaskModelPicker {...control}
			hostId={hostId}
			onRefresh={refreshSelectedModels}
			modelHint={orchestratorModelHint}
			showFollowAgentAction={Boolean(catalogDefaultOption || !isConcreteModelID(projectModelOrMode))} />,
	};
}

export type TaskLaunch = ReturnType<typeof useTaskLaunch>;

/** Installed, with a sign-in that works, is not needed, or has credentials not yet verified. */
function startsLocally(agent: AgentInfo): boolean {
	return agent.installation.state === "installed" && (isReadyAgent(agent) || agent.authentication.state === "configured");
}

/** The picks a composer had for one project, parked while it shows a project of the other kind (local or Cloud). */
type ParkedComposerPicks = {
	/** The agent the picks were made with; they never come back for another. */
	agent: string;
	model: string;
	mode: string;
	effort: string;
	modelTouched: boolean;
	effortTouched: boolean;
};

// The launch form as a standalone composer. The app starts tasks from the new
// chat page; this view keeps the launch logic exercised in isolation.
export function TaskComposer({
	projectId,
	hostId,
	onCreated,
	onDirtyChange,
	onSubmittingChange,
	autoFocusTitle,
	createLabel,
}: TaskComposerProps) {
	const { t } = useTranslation();
	const taskPlaceholder = useMemo(() => {
		const placeholders = t("newTask.taskPlaceholders" as never, { returnObjects: true }) as string[];
		return Array.isArray(placeholders)
			? (placeholders[Math.floor(Math.random() * placeholders.length)] ?? "")
			: "";
	}, [t]);
	const task = useTaskLaunch({ projectId, hostId });
	const [isPromptDirty, setIsPromptDirty] = useState(false);
	const isDirty = isPromptDirty || task.isDirty;
	const handlePromptChange = useCallback((value: string) => {
		const nextDirty = value.trim() !== "";
		setIsPromptDirty((wasDirty) => (wasDirty === nextDirty ? wasDirty : nextDirty));
	}, []);
	useEffect(() => {
		onDirtyChange?.(isDirty);
	}, [isDirty, onDirtyChange]);
	useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
	useEffect(() => {
		onSubmittingChange?.(task.isSubmitting);
	}, [task.isSubmitting, onSubmittingChange]);
	useEffect(() => () => onSubmittingChange?.(false), [onSubmittingChange]);
	// The hook records a failure for display, so a rejected create just stays put.
	const settle = (created: Promise<string>) => void created.then(onCreated, () => undefined);

	return (
		<TaskComposerView
			autoFocusPrompt={autoFocusTitle}
			canSubmit={task.canSubmit}
			onPromptChange={handlePromptChange}
			labels={{
				addFile: t("newTask.addFile"),
				effort: t("settings.models.effort"),
				fallbackAction: task.fallbackLabel,
				removeFile: (name) => t("newTask.removeFile", { name }),
				runsWith: t("newTask.runsWith"),
				start: createLabel ?? t("newTask.start"),
				task: t("newTask.task"),
				taskPlaceholder,
			}}
			agent={task.agent}
			model={task.model}
			effort={task.effort}
			attachments={task.attachments}
			submission={{
				showFallbackAction: task.fallbackAction !== undefined,
				error: task.error ?? task.remoteLoadError ?? undefined,
				status: task.status,
				errorAction: task.error ? task.errorAction : task.remoteLoadErrorAction,
				isSubmitting: task.isSubmitting,
				modelWarning: task.modelWarning,
				onFallbackAction: (brief) => settle(task.launchFallback(brief)),
				onSubmit: (brief) => settle(task.launch(brief, { interfaceMode: task.submitMode })),
			}}
			renderAgentControl={task.renderAgentControl}
			renderEffortControl={task.renderEffortControl}
			renderModelControl={task.renderModelControl}
			renderSubmitControl={({ disabled, loading, label }) => (
				<Button type="submit" disabled={disabled} loading={loading} loadingLabel={t("newTask.starting")}>
					{label}
				</Button>
			)}
			showEffort={task.showEffort}
		/>
	);
}

const APPROVAL_MODES: ApprovalMode[] = ["default", "accept-edits", "auto", "bypass-permissions"];

// Both local and cloud list only harnesses that can run, plus a way to manage
// them: local logins, or cloud connections for cloud projects.
function DesktopAgentControl({ hostId, manageView, ...control }: TaskComposerAgentControl & { hostId?: string; manageView: "local" }) {
	const { t } = useTranslation();
	return (
		<RequiredAgentField
			{...control}
			hostId={hostId}
			manageView={manageView}
			managementLabel={(t("agentSelector.manage")).replace(/[.…]+$/u, "")}
			variant="chip"
			triggerClassName="composer-toolbar-option w-fit"
			contentClassName={COMPOSER_MENU_WIDTH}
		/>
	);
}
