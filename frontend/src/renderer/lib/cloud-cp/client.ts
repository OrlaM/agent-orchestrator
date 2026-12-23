import type { CloudCpError } from "./errors";
import type { CloudCpCreditLedger,
	CloudCpSideChat,
	CloudCpSubagent,
	CloudCpSideChatEventPage,
	CloudCpSideChatEvent,
	CloudCpSideChatMessageRequest,
	CloudCpSideChatTurn,
	CloudCpArtifactShareView,
	CloudCpArtifactComment,
	CloudCpArtifactCommentEditRequest,
	CloudCpArtifactCommentsResult,
	CloudCpArtifactCommentThread,
	CloudCpArtifactCommentThreadStatus,
	CloudCpArtifactReplyRequest,
	CloudCpArtifactThreadCreateRequest,
	CloudCpSharedArtifact,
	CloudCpOffering,
	CloudCpAgentProvider,
	CloudCpAddAgentAccountRequest,
	CloudCpUpdateAgentAccountRequest,
	CloudCpAgentAccountResponse,
	CloudCpAgentAccountsResponse,
	CloudCpAgentAccountTokenUsageResponse,
	CloudCpTokenUsageHoursResponse,
	CloudCpAgentAccountLimitsResponse,
	CloudCpSessionAgentAccount,
	CloudCpSwitchSessionAgentAccountRequest,
	CloudCpCancelTurnResponse,
	CloudCpChatEventsQuery,
	CloudCpChatEventsResponse,
	CloudCpPromptSuggestionRequest,
	CloudCpPromptSuggestionResponse,
	CloudCpChatModelsResponse,
	CloudCpChatSkillsResponse,
	CloudCpPersonalSkillLibrary,
	CloudCpCoderTemplateParametersResponse,
	CloudCpCoderTemplatesResponse,
	CloudCpComputeConnection,
	CloudCpComputeProvider,
	CloudCpCreateComputeConnectionRequest,
	CloudCpUpdateComputeConnectionRequest,
	CloudCpClientEvent,
	CloudCpCreateOrganizationRequest,
	CloudCpCreateOrganizationResponse,
	CloudCpCreateGitHubProjectRequest,
	CloudCpCreateGitHubRepositoryRequest,
	CloudCpCreateGitHubRepositoryResponse,
	CloudCpCreateStandaloneProjectRequest,
	CloudCpCreateOrchestratorRequest,
	CloudCpSetOrchestratorIdentityRequest,
	CloudCpProjectRepository,
	CloudCpProjectRoutineList,
	CloudCpProjectRepositoryChange,
	CloudCpEnsureChatRequest,
	CloudCpEnsureChatResult,
	CloudCpCreateStandaloneAgentRequest,
	CloudCpProjectListQuery,
	CloudCpStandaloneAgentResponse,
	CloudCpCreateProjectRequest,
	CloudCpCreateSessionRequest,
	CloudCpInvitationsResponse,
	CloudCpListQuery,
	CloudCpListSessionsQuery,
	CloudCpMeResponse,
	CloudCpNotificationEventsResponse,
	CloudCpNotificationListQuery,
	CloudCpNotificationListResponse,
	CloudCpOrgCoderConfigResponse,
	CloudCpAccountDeletionPreview,
	CloudCpDataRetention,
	CloudCpDataRetentionChange,
	CloudCpPutDataRetentionRequest,
	CloudCpProfile,
	CloudCpPutDefaultInterfaceRequest,
	CloudCpOrgMembersResponse,
	CloudCpBillingInterval,
	CloudCpBillingLinkResponse,
	CloudCpBillingSummary,
	CloudCpDailyBillingUsage,
	CloudCpPublicFreeCloud,
	CloudCpPublicPlans,
	CloudCpPutOrgCoderConfigRequest,
	CloudCpProjectDeletedResponse,
	CloudCpProjectListResponse,
	CloudCpProjectResponse,
	CloudCpSessionPullRequestsResponse,
	CloudCpSessionReviewState,
	CloudCpProjectSettingsRequest,
	CloudCpProjectEnvironment,
	CloudCpSecret,
	CloudCpSecretList,
	CloudCpSecretScope,
	CloudCpCreateSecretRequest,
	CloudCpUpdateSecretRequest,
	CloudCpProjectIntakeStatus,
	CloudCpAutomation,
	CloudCpAutomationList,
	CloudCpAutomationRun,
	CloudCpAutomationRunList,
	CloudCpCreateAutomationRequest,
	CloudCpUpdateAutomationRequest,
	CloudCpServiceKeyList,
	CloudCpSetServiceKeyComputersInput,
	CloudCpCreateServiceKeyRequest,
	CloudCpCreatedServiceKey,
	CloudCpCreateCustomModelConnectionRequest,
	CloudCpCustomModelConnectionList,
	CloudCpCustomModelConnectionResponse,
	CloudCpUpdateCustomModelConnectionRequest,
	CloudCpVerifyCustomModelRequest,
	CloudCpVerifyCustomModelResponse,
	CloudCpProviderConnectionResponse,
	CloudCpProviderConnectionsResponse,
	CloudCpGitHubReposResponse,
	CloudCpStartGitHubInstallationResponse,
	CloudCpGitHubInstallationsResponse,
	CloudCpSyncGitHubInstallationResponse,
	CloudCpGitHubUserConnection,
	CloudCpGitHubRepositoriesPage,
	CloudCpPutAgentConnectionRequest,
	CloudCpSendMessageRequest,
	CloudCpSteerTurnRequest,
	CloudCpMentionCandidates,
	CloudCpMentionCandidatesQuery,
	CloudCpAside,
	CloudCpAsideListResponse,
	CloudCpAsideCreateRequest,
	CloudCpAsideReply,
	CloudCpAsideReplyRequest,
	CloudCpAsideSentMessage,
	CloudCpMentionToken,
	CloudCpAsideThread,
	CloudCpAsideThreadQuery,
	CloudCpCommentThreadPage,
	CloudCpCommentThreadQuery,
	CloudCpMyNotificationStateChange,
	CloudCpNotificationPreferences,
	CloudCpSendMessageResponse,
	CloudCpSteerTurnResponse,
	CloudCpEditQueuedMessageRequest,
	CloudCpEditQueuedMessageResponse,
	CloudCpChatBranches,
	CloudCpRerunEditedMessageResponse,
	CloudCpComposerAnswer,
	CloudCpSessionChatSettings,
	CloudCpSharedSessionParticipants,
	CloudCpMergeRequest,
	CloudCpPullRequestDetails,
	CloudCpCreateShareLinkRequest,
	CloudCpShareLink,
	CloudCpSharedProject,
	CloudCpCreateShareGrantsRequest,
	CloudCpShareAccess,
	CloudCpShareCandidate,
	CloudCpShareEntry,
	CloudCpShareRole,
	CloudCpTeam,
	CloudCpTeamDetail,
	CloudCpTeamImpact,
	CloudCpTeamMemberAccess,
	CloudCpTeamMemberInput,
	CloudCpSession,
	CloudCpSessionChildrenResponse,
	CloudCpHarnessInspectResponse,
	CloudCpHarnessStatus,
	CloudCpHarnessVersion,
	CloudCpHarnessVersionsResponse,
	CloudCpSessionDeletedResponse,
	CloudCpSessionListResponse,
	CloudCpResumeSessionResponse,
	CloudCpRestoreSessionResponse,
	CloudCpForkSessionResponse,
	CloudCpSessionForkOptions,
	CloudCpRetrySessionStartupResponse,
	CloudCpSessionResponse,
	CloudCpSessionPinResponse,
	CloudCpSessionAgentUsageLimitResponse,
	CloudCpArtifactAccessResponse,
	CloudCpRenderAccessResponse,
	CloudCpArtifactVersion,
	CloudCpArtifactVersionSummary,
	CloudCpChatSearchResponse,
	CloudCpSaveArtifactRequest,
	CloudCpSessionArtifact,
	CloudCpAcknowledgeInterfaceTransitionNoticeResponse,
	CloudCpCancelInterfaceTransitionResponse,
	CloudCpInterfaceTransitionStatusResponse,
	CloudCpStartInterfaceTransitionRequest,
	CloudCpStartInterfaceTransitionResponse,
	CloudCpWorkspaceDiff,
	CloudCpWorkspaceDiffFileDetail,
	CloudCpWorkspaceReviewDiffsRequest,
	CloudCpWorkspaceReviewDiffsResponse,
	CloudCpWorkspaceReviewFileQuery,
	CloudCpWorkspaceReviewFileResponse,
	CloudCpWorkspaceReviewResponse,
	CloudCpWorkspaceReviewRevisionQuery,
	CloudCpWorkspaceReviewRevisionResponse,
	CloudCpWorkspaceReviewSearchQuery,
	CloudCpWorkspaceReviewSearchResponse,
	CloudCpWorkspaceReviewTreeResponse,
	CloudCpWorkspaceReviewWriteRequest,
	CloudCpWorkspaceReviewWriteResponse,
	CloudCpWorkspaceBranchesResponse,
	CloudCpWorkspaceHistoryQuery,
	CloudCpWorkspaceHistoryResponse,
	CloudCpWorkspaceCommitSelectionRequest,
	CloudCpWorkspaceCommitSelectionResponse,
	CloudCpFileReferenceResolveRequest,
	CloudCpFileReferenceResolution,
	CloudCpTerminalTicketRequest,
	CloudCpTerminalTicketResponse,
	CloudCpUpdateProjectRequest,
	CloudCpUpdateSessionPreferencesRequest,
	CloudCpMovePreviewResponse,
	CloudCpMoveExportResult,
} from "./types";

export interface CloudCpRequestOptions {
	signal?: AbortSignal;
}

export interface CloudCpWorkspaceRequestOptions extends CloudCpRequestOptions {
	repository?: string;
}

export interface CloudCpMutationOptions extends CloudCpRequestOptions {
	idempotencyKey?: string;
}

export interface CloudCpArtifactCommentsListOptions extends CloudCpRequestOptions {
	version?: number;
	etag?: string;
}

export interface CloudCpSessionEventsOptions {
	onEvent: (event: CloudCpClientEvent) => void;
	onError?: (error: CloudCpError) => void;
	signal?: AbortSignal;
	after?: number;
}

export interface CloudCpNotificationEventsOptions {
	onEvent: (event: import("./types").CloudCpNotificationEvent) => void;
	onError?: (error: CloudCpError) => void;
	signal?: AbortSignal;
	after?: number;
}

export interface CloudCpSideChatEventsOptions extends Omit<CloudCpNotificationEventsOptions, "onEvent"> {
	onEvent: (event: CloudCpSideChatEvent) => void;
	onOpen?: () => void;
}

export interface CloudCpClient {
	me(options?: CloudCpRequestOptions): Promise<CloudCpMeResponse>;
	createOrganization(
		body: CloudCpCreateOrganizationRequest,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpCreateOrganizationResponse>;
	listMyInvitations(options?: CloudCpRequestOptions): Promise<CloudCpInvitationsResponse>;
	listOrgMembers(orgId: string, options?: CloudCpRequestOptions): Promise<CloudCpOrgMembersResponse>;

	listProjects(
		orgId: string,
		query?: CloudCpProjectListQuery,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpProjectListResponse>;
	createProject(
		orgId: string,
		body: CloudCpCreateProjectRequest,
		options?: CloudCpMutationOptions,
	): Promise<CloudCpProjectResponse>;
	getProject(orgId: string, projectId: string, options?: CloudCpRequestOptions): Promise<CloudCpProjectResponse>;
	updateProjectSettings(orgId: string, projectId: string, body: CloudCpProjectSettingsRequest, options?: CloudCpRequestOptions): Promise<CloudCpProjectResponse>;
	getProjectEnvironment(orgId: string, projectId: string, options?: CloudCpRequestOptions): Promise<CloudCpProjectEnvironment>;
	putProjectEnvironment(orgId: string, projectId: string, variables: Record<string, string>, options?: CloudCpRequestOptions): Promise<CloudCpProjectEnvironment>;
	listSecrets(orgId: string, scope: CloudCpSecretScope, options?: CloudCpRequestOptions): Promise<CloudCpSecretList>;
	createSecret(orgId: string, scope: CloudCpSecretScope, body: CloudCpCreateSecretRequest, options?: CloudCpRequestOptions): Promise<CloudCpSecret>;
	updateSecret(orgId: string, scope: CloudCpSecretScope, name: string, revision: string, body: CloudCpUpdateSecretRequest, options?: CloudCpRequestOptions): Promise<CloudCpSecret>;
	deleteSecret(orgId: string, scope: CloudCpSecretScope, name: string, revision: string, options?: CloudCpRequestOptions): Promise<void>;
	getProjectIntakeStatus(orgId: string, projectId: string, options?: CloudCpRequestOptions): Promise<CloudCpProjectIntakeStatus>;
	listAutomations(orgId: string, query?: { projectId?: string; limit?: number; cursor?: string }, options?: CloudCpRequestOptions): Promise<CloudCpAutomationList>;
	createAutomation(orgId: string, body: CloudCpCreateAutomationRequest, options?: CloudCpRequestOptions): Promise<{ automation: CloudCpAutomation }>;
	updateAutomation(orgId: string, automationId: string, body: CloudCpUpdateAutomationRequest, options?: CloudCpRequestOptions): Promise<{ automation: CloudCpAutomation }>;
	deleteAutomation(orgId: string, automationId: string, options?: CloudCpRequestOptions): Promise<void>;
	listCustomModelConnections(orgId: string, options?: CloudCpRequestOptions): Promise<CloudCpCustomModelConnectionList>;
	createCustomModelConnection(orgId: string, body: CloudCpCreateCustomModelConnectionRequest, options?: CloudCpRequestOptions): Promise<CloudCpCustomModelConnectionResponse>;
	updateCustomModelConnection(orgId: string, connectionId: string, body: CloudCpUpdateCustomModelConnectionRequest, options?: CloudCpRequestOptions): Promise<CloudCpCustomModelConnectionResponse>;
	deleteCustomModelConnection(orgId: string, connectionId: string, options?: CloudCpRequestOptions): Promise<void>;
	refreshCustomModelConnection(orgId: string, connectionId: string, options?: CloudCpRequestOptions): Promise<CloudCpCustomModelConnectionResponse>;
	verifyCustomModel(orgId: string, connectionId: string, body: CloudCpVerifyCustomModelRequest, options?: CloudCpRequestOptions): Promise<CloudCpVerifyCustomModelResponse>;
	listAutomationRuns(orgId: string, automationId: string, query?: { limit?: number; cursor?: string }, options?: CloudCpRequestOptions): Promise<CloudCpAutomationRunList>;
	runAutomationNow(orgId: string, automationId: string, options?: CloudCpMutationOptions): Promise<{ run: CloudCpAutomationRun }>;
	setAutomationSubscription(orgId: string, automationId: string, subscribed: boolean, options?: CloudCpRequestOptions): Promise<{ subscribed: boolean }>;
	listServiceKeys(orgId: string, options?: CloudCpRequestOptions): Promise<CloudCpServiceKeyList>;
	createServiceKey(orgId: string, body: CloudCpCreateServiceKeyRequest, options?: CloudCpRequestOptions): Promise<CloudCpCreatedServiceKey>;
	setServiceKeyComputers(orgId: string, keyId: string, body: CloudCpSetServiceKeyComputersInput, options?: CloudCpRequestOptions): Promise<void>;
	revokeServiceKey(orgId: string, keyId: string, options?: CloudCpRequestOptions): Promise<void>;
	updateProject(
		orgId: string,
		projectId: string,
		body: CloudCpUpdateProjectRequest,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpProjectResponse>;
	deleteProject(
		orgId: string,
		projectId: string,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpProjectDeletedResponse>;

	listSessions(
		orgId: string,
		query?: CloudCpListSessionsQuery,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpSessionListResponse>;
	createSession(
		orgId: string,
		body: CloudCpCreateSessionRequest,
		options?: CloudCpMutationOptions,
	): Promise<CloudCpSessionResponse>;
	getSession(orgId: string, sessionId: string, options?: CloudCpRequestOptions): Promise<CloudCpSessionResponse>;
	renameSession(orgId: string, sessionId: string, displayName: string, options?: CloudCpRequestOptions): Promise<CloudCpSessionResponse>;
	setSessionPinned(orgId: string, sessionId: string, pinned: boolean, options?: CloudCpRequestOptions): Promise<CloudCpSessionPinResponse>;
	setSessionAgentUsageLimitAutoResume(orgId: string, sessionId: string, turnId: string, enabled: boolean, options?: CloudCpRequestOptions): Promise<CloudCpSessionAgentUsageLimitResponse>;
	resumeSessionAgentUsageLimit(orgId: string, sessionId: string, turnId: string, options?: CloudCpRequestOptions): Promise<CloudCpSessionAgentUsageLimitResponse>;
	createSessionArtifactAccess(
		orgId: string,
		sessionId: string,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpArtifactAccessResponse>;
	createSessionRenderAccess(
		orgId: string,
		sessionId: string,
		renderId: string,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpRenderAccessResponse>;
	listSharedArtifacts(options?: CloudCpRequestOptions): Promise<{ artifacts: CloudCpSharedArtifact[] }>;
	viewArtifactShare(linkId: string, options?: CloudCpRequestOptions): Promise<CloudCpArtifactShareView>;
	listArtifactShareComments(linkId: string, options?: CloudCpArtifactCommentsListOptions): Promise<CloudCpArtifactCommentsResult>;
	createArtifactShareThread(linkId: string, body: CloudCpArtifactThreadCreateRequest, options?: CloudCpRequestOptions): Promise<CloudCpArtifactCommentThread>;
	replyArtifactShareThread(linkId: string, threadId: string, body: CloudCpArtifactReplyRequest, options?: CloudCpRequestOptions): Promise<CloudCpArtifactComment>;
	setArtifactShareThreadStatus(linkId: string, threadId: string, status: CloudCpArtifactCommentThreadStatus, options?: CloudCpRequestOptions): Promise<CloudCpArtifactCommentThread>;
	editArtifactShareComment(linkId: string, commentId: string, body: CloudCpArtifactCommentEditRequest, options?: CloudCpRequestOptions): Promise<CloudCpArtifactComment>;
	deleteArtifactShareComment(linkId: string, commentId: string, options?: CloudCpRequestOptions): Promise<void>;
	markArtifactShareThreadSent(linkId: string, threadId: string, options?: CloudCpRequestOptions): Promise<CloudCpArtifactCommentThread>;
	listSessionArtifacts(
		orgId: string,
		sessionId: string,
		options?: CloudCpRequestOptions,
	): Promise<{ artifacts: CloudCpSessionArtifact[] }>;
	saveSessionArtifact(orgId: string, sessionId: string, body: CloudCpSaveArtifactRequest, options?: CloudCpRequestOptions): Promise<{ artifact: CloudCpSessionArtifact }>;
	listSessionArtifactVersions(orgId: string, sessionId: string, path: string, options?: CloudCpRequestOptions): Promise<{ versions: CloudCpArtifactVersionSummary[] }>;
	getSessionArtifactVersion(orgId: string, sessionId: string, path: string, version: number, options?: CloudCpRequestOptions): Promise<CloudCpArtifactVersion>;
	restoreSessionArtifactVersion(orgId: string, sessionId: string, path: string, version: number, options?: CloudCpRequestOptions): Promise<{ artifact: CloudCpSessionArtifact }>;
	restartSessionAgent(orgId: string, sessionId: string, options?: CloudCpRequestOptions): Promise<{ requested: boolean }>;
	previewSessionMove(orgId: string, sessionId: string, options?: CloudCpRequestOptions): Promise<CloudCpMovePreviewResponse>;
	exportSessionMove(orgId: string, sessionId: string, options?: CloudCpRequestOptions & { moveId?: string }): Promise<CloudCpMoveExportResult>;
	getSessionMoveExport(orgId: string, sessionId: string, moveId: string, options?: CloudCpRequestOptions): Promise<CloudCpMoveExportResult>;
	searchChats(orgId: string, query: { query: string; limit?: number }, options?: CloudCpRequestOptions): Promise<CloudCpChatSearchResponse>;
	deleteSessionArtifact(orgId: string, sessionId: string, path: string, options?: CloudCpRequestOptions): Promise<void>;
	updateSessionPreferences(
		orgId: string,
		sessionId: string,
		body: CloudCpUpdateSessionPreferencesRequest,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpSessionResponse>;
	inspectSessionReviewerHarnesses(
		orgId: string,
		sessionId: string,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpHarnessInspectResponse>;
	installSessionReviewerHarness(
		orgId: string,
		sessionId: string,
		harness: string,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpHarnessStatus>;
	listOrgHarnessVersions(orgId: string, query?: { refresh?: boolean }, options?: CloudCpRequestOptions): Promise<CloudCpHarnessVersionsResponse>;
	installOrgHarnessVersion(orgId: string, agent: string, expectedVersion: string, options?: CloudCpRequestOptions): Promise<CloudCpHarnessVersion>;
	resetOrgHarnessVersion(orgId: string, agent: string, options?: CloudCpRequestOptions): Promise<CloudCpHarnessVersion>;
	getInterfaceTransition(orgId: string, sessionId: string, options?: CloudCpRequestOptions): Promise<CloudCpInterfaceTransitionStatusResponse>;
	startInterfaceTransition(
		orgId: string,
		sessionId: string,
		body: CloudCpStartInterfaceTransitionRequest,
		options?: CloudCpMutationOptions,
	): Promise<CloudCpStartInterfaceTransitionResponse>;
	cancelInterfaceTransition(
		orgId: string,
		sessionId: string,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpCancelInterfaceTransitionResponse>;
	acknowledgeInterfaceTransitionNotice(
		orgId: string,
		sessionId: string,
		transitionId: string,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpAcknowledgeInterfaceTransitionNoticeResponse>;
	setSessionAutoInjectCI(orgId: string, sessionId: string, autoInjectCI: boolean, options?: CloudCpRequestOptions): Promise<CloudCpSessionResponse>;
	setSessionAutoInjectReview(orgId: string, sessionId: string, autoInjectReview: boolean, options?: CloudCpRequestOptions): Promise<CloudCpSessionResponse>;
	setSessionMergePolicy(orgId: string, sessionId: string, terminateOnPrMerge: boolean, options?: CloudCpRequestOptions): Promise<CloudCpSessionResponse>;
	listCoderTemplates(orgId: string, options?: CloudCpRequestOptions): Promise<CloudCpCoderTemplatesResponse>;
	getCoderTemplateParameters(
		orgId: string,
		templateId: string,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpCoderTemplateParametersResponse>;
	evaluateCoderTemplateParameters(
		orgId: string,
		templateId: string,
		values: Readonly<Record<string, string>>,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpCoderTemplateParametersResponse>;
	getOrgCoderConfig(orgId: string, options?: CloudCpRequestOptions): Promise<CloudCpOrgCoderConfigResponse>;
	getBilling(orgId: string, options?: CloudCpRequestOptions): Promise<CloudCpBillingSummary>;
	getCredits(orgId: string, options?: CloudCpRequestOptions): Promise<CloudCpCreditLedger>;
	createCreditCheckout(orgId: string, credits: number, options?: CloudCpRequestOptions): Promise<CloudCpBillingLinkResponse>;
	setCreditOverflow(orgId: string, enabled: boolean, options?: CloudCpRequestOptions): Promise<{ enabled: boolean }>;
	getPublicFreeCloud(options?: CloudCpRequestOptions): Promise<CloudCpPublicFreeCloud>;
	getPublicPlans(options?: CloudCpRequestOptions): Promise<CloudCpPublicPlans>;
	createBillingCheckout(orgId: string, plan: string, options?: CloudCpRequestOptions & { interval?: CloudCpBillingInterval }): Promise<CloudCpBillingLinkResponse>;
	createBillingPortal(orgId: string, flow?: "cancel", options?: CloudCpRequestOptions): Promise<CloudCpBillingLinkResponse>;
	getDailyBillingUsage(orgId: string, query: { days: number; timeZone: string }, options?: CloudCpRequestOptions): Promise<CloudCpDailyBillingUsage>;
	resetBillingUsage(orgId: string, options?: CloudCpRequestOptions): Promise<CloudCpBillingSummary>;
	touchSessionPresence(orgId: string, sessionId: string, options?: CloudCpRequestOptions): Promise<void>;
	putOrgSandboxProvider(orgId: string, defaultProvider: string, options?: CloudCpRequestOptions): Promise<CloudCpOffering>;
	putOrgDefaultComputeConnection(orgId: string, computeConnectionId: string, options?: CloudCpRequestOptions): Promise<CloudCpOffering>;
	getDataRetention(options?: CloudCpRequestOptions): Promise<CloudCpDataRetention>;
	putDataRetention(body: CloudCpPutDataRetentionRequest, options?: CloudCpRequestOptions): Promise<CloudCpDataRetentionChange>;
	getProfile(options?: CloudCpRequestOptions): Promise<CloudCpProfile>;
	getAccountDeletion(options?: CloudCpRequestOptions): Promise<CloudCpAccountDeletionPreview>;
	putDefaultInterface(body: CloudCpPutDefaultInterfaceRequest, options?: CloudCpRequestOptions): Promise<CloudCpPutDefaultInterfaceRequest>;
	putOrgCoderConfig(
		orgId: string,
		body: CloudCpPutOrgCoderConfigRequest,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpOrgCoderConfigResponse>;
	deleteOrgCoderConfig(orgId: string, options?: CloudCpRequestOptions): Promise<void>;
	listComputeProviders(orgId: string, options?: CloudCpRequestOptions): Promise<{ providers: CloudCpComputeProvider[] }>;
	listComputeConnections(orgId: string, options?: CloudCpRequestOptions): Promise<{ connections: CloudCpComputeConnection[] }>;
	createComputeConnection(orgId: string, body: CloudCpCreateComputeConnectionRequest, options?: CloudCpRequestOptions): Promise<CloudCpComputeConnection>;
	updateComputeConnection(orgId: string, connectionId: string, body: CloudCpUpdateComputeConnectionRequest, options?: CloudCpRequestOptions): Promise<CloudCpComputeConnection>;
	deleteComputeConnection(orgId: string, connectionId: string, options?: CloudCpRequestOptions & { force?: boolean }): Promise<void>;
	validateComputeConnection(orgId: string, connectionId: string, options?: CloudCpRequestOptions): Promise<CloudCpComputeConnection>;
	prepareComputeConnection(orgId: string, connectionId: string, options?: CloudCpRequestOptions): Promise<CloudCpComputeConnection>;
	listSessionChildren(
		orgId: string,
		sessionId: string,
		query?: CloudCpListQuery,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpSessionChildrenResponse>;
	listSessionPullRequests(
		orgId: string,
		sessionId: string,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpSessionPullRequestsResponse>;
	getSessionReviewState(
		orgId: string,
		sessionId: string,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpSessionReviewState>;
	triggerSessionReviews(
		orgId: string,
		sessionId: string,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpSessionReviewState>;
	cancelSessionReviews(
		orgId: string,
		sessionId: string,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpSessionReviewState>;
	mergePullRequest(orgId: string, sessionId: string, number: number, prUrl: string, expectedHeadSha: string, options?: CloudCpRequestOptions): Promise<{ status: string }>;
	requestPullRequestMerge(orgId: string, sessionId: string, number: number, prUrl: string, options?: CloudCpRequestOptions): Promise<{ mergeRequest: CloudCpMergeRequest }>;
	getPullRequestDetails(orgId: string, sessionId: string, number: number, prUrl: string, options?: CloudCpRequestOptions): Promise<CloudCpPullRequestDetails>;
	postPullRequestComment(orgId: string, sessionId: string, number: number, input: { prUrl: string; body: string; threadId?: string }, options?: CloudCpRequestOptions): Promise<unknown>;
	resolvePullRequestThread(orgId: string, sessionId: string, number: number, threadId: string, prUrl: string, options?: CloudCpRequestOptions): Promise<{ ok: boolean }>;
	changePullRequestState(orgId: string, sessionId: string, number: number, input: { prUrl: string; action: "ready" | "draft" | "close" | "reopen" }, options?: CloudCpRequestOptions): Promise<{ ok: boolean }>;
	mergeSessionPullRequest(orgId: string, sessionId: string, number: number, input: { prUrl: string; expectedHeadSha: string; method?: "merge" | "squash" | "rebase" }, options?: CloudCpRequestOptions): Promise<{ status: string }>;
	listProjectMergeRequests(orgId: string, projectId: string, options?: CloudCpRequestOptions): Promise<{ mergeRequests: CloudCpMergeRequest[] }>;
	approveMergeRequest(orgId: string, requestId: string, expectedHeadSha: string, options?: CloudCpRequestOptions): Promise<{ mergeRequest: CloudCpMergeRequest }>;
	rejectMergeRequest(orgId: string, requestId: string, options?: CloudCpRequestOptions): Promise<{ mergeRequest: CloudCpMergeRequest }>;
	deleteSession(
		orgId: string,
		sessionId: string,
		options?: CloudCpRequestOptions & { deleteArtifacts?: boolean; moveId?: string },
	): Promise<CloudCpSessionDeletedResponse>;
	resumeSession(
		orgId: string,
		sessionId: string,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpResumeSessionResponse>;
	setSessionPausedAutoResume(
		orgId: string,
		sessionId: string,
		enabled: boolean,
		options?: CloudCpRequestOptions,
	): Promise<{ sessionId: string; autoResume: boolean }>;
	requestWorkspaceCheckout(orgId: string, sessionId: string, options?: CloudCpRequestOptions): Promise<{ requested: boolean }>;
	getWorkspaceDiff(orgId: string, sessionId: string, options?: CloudCpRequestOptions): Promise<CloudCpWorkspaceDiff>;
	readWorkspaceDiffFile(
		orgId: string,
		sessionId: string,
		path: string,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpWorkspaceDiffFileDetail>;
	getWorkspaceReview(orgId: string, sessionId: string, options?: CloudCpWorkspaceRequestOptions): Promise<CloudCpWorkspaceReviewResponse>;
	getWorkspaceReviewTree(orgId: string, sessionId: string, path?: string, options?: CloudCpWorkspaceRequestOptions): Promise<CloudCpWorkspaceReviewTreeResponse>;
	searchWorkspaceReview(orgId: string, sessionId: string, query: CloudCpWorkspaceReviewSearchQuery, options?: CloudCpWorkspaceRequestOptions): Promise<CloudCpWorkspaceReviewSearchResponse>;
	getWorkspaceReviewFile(orgId: string, sessionId: string, query: CloudCpWorkspaceReviewFileQuery, options?: CloudCpWorkspaceRequestOptions): Promise<CloudCpWorkspaceReviewFileResponse>;
	getWorkspaceReviewDiffs(orgId: string, sessionId: string, body: CloudCpWorkspaceReviewDiffsRequest, options?: CloudCpWorkspaceRequestOptions): Promise<CloudCpWorkspaceReviewDiffsResponse>;
	getWorkspaceReviewRevision(orgId: string, sessionId: string, query: CloudCpWorkspaceReviewRevisionQuery, options?: CloudCpWorkspaceRequestOptions): Promise<CloudCpWorkspaceReviewRevisionResponse>;
	updateWorkspaceReviewFile(orgId: string, sessionId: string, body: CloudCpWorkspaceReviewWriteRequest, options?: CloudCpWorkspaceRequestOptions): Promise<CloudCpWorkspaceReviewWriteResponse>;
	getWorkspaceBranches(orgId: string, sessionId: string, options?: CloudCpWorkspaceRequestOptions): Promise<CloudCpWorkspaceBranchesResponse>;
	getWorkspaceHistory(orgId: string, sessionId: string, query: CloudCpWorkspaceHistoryQuery, options?: CloudCpWorkspaceRequestOptions): Promise<CloudCpWorkspaceHistoryResponse>;
	getWorkspaceCommitSelection(orgId: string, sessionId: string, body: CloudCpWorkspaceCommitSelectionRequest, options?: CloudCpWorkspaceRequestOptions): Promise<CloudCpWorkspaceCommitSelectionResponse>;
	resolveFileReference(orgId: string, sessionId: string, body: CloudCpFileReferenceResolveRequest, options?: CloudCpRequestOptions): Promise<CloudCpFileReferenceResolution>;
	restoreSession(
		orgId: string,
		sessionId: string,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpRestoreSessionResponse>;
	getSessionForkOptions(orgId: string, sessionId: string, options?: CloudCpRequestOptions): Promise<CloudCpSessionForkOptions>;
	forkSession(orgId: string, sessionId: string, body: { turnId?: string }, options?: CloudCpMutationOptions): Promise<CloudCpForkSessionResponse>;
	retrySessionStartup(
		orgId: string,
		sessionId: string,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpRetrySessionStartupResponse>;

	sendSessionMessage(
		orgId: string,
		sessionId: string,
		body: CloudCpSendMessageRequest,
		options?: CloudCpMutationOptions,
	): Promise<CloudCpSendMessageResponse>;
	sendSessionReviewToWorker(
		orgId: string,
		sessionId: string,
		reviewRunId: string,
		options?: CloudCpMutationOptions,
	): Promise<CloudCpSendMessageResponse>;
	listChatModels(orgId: string, sessionId: string, options?: CloudCpRequestOptions): Promise<CloudCpChatModelsResponse>;
	listChatSkills(orgId: string, sessionId: string, options?: CloudCpRequestOptions): Promise<CloudCpChatSkillsResponse>;
	listPersonalSkills(options?: CloudCpRequestOptions): Promise<CloudCpPersonalSkillLibrary>;
	deletePersonalSkill(folder: string, only?: { source: "laptop" | "cloud"; device?: string }, options?: CloudCpRequestOptions): Promise<void>;
	putPersonalSkillSettings(body: { enabled?: boolean; orgIds?: string[]; preloadCount?: number }, options?: CloudCpRequestOptions): Promise<CloudCpPersonalSkillLibrary>;
	suggestChatPrompt(orgId: string, sessionId: string, body: CloudCpPromptSuggestionRequest, options?: CloudCpRequestOptions): Promise<CloudCpPromptSuggestionResponse>;
	listReviewChatEvents(orgId: string, sessionId: string, reviewRunId: string, query?: CloudCpChatEventsQuery, options?: CloudCpRequestOptions): Promise<CloudCpChatEventsResponse>;
	sendReviewChatMessage(orgId: string, sessionId: string, reviewRunId: string, text: string, options?: CloudCpMutationOptions): Promise<CloudCpSendMessageResponse>;
	interruptReviewChat(orgId: string, sessionId: string, reviewRunId: string, options?: CloudCpRequestOptions): Promise<void>;
	listSideChats(orgId: string, sessionId: string, options?: CloudCpRequestOptions): Promise<{ sideChats: CloudCpSideChat[] }>;
	listSubagents(orgId: string, sessionId: string, options?: CloudCpRequestOptions): Promise<{ subagents: CloudCpSubagent[] }>;
	createSideChat(orgId: string, sessionId: string, body: { label?: string }, options?: CloudCpMutationOptions): Promise<{ sideChat: CloudCpSideChat }>;
	updateSideChat(orgId: string, sessionId: string, sideChatId: string, body: { label?: string; model?: string; reasoningEffort?: string }, options?: CloudCpRequestOptions): Promise<{ sideChat: CloudCpSideChat }>;
	closeSideChat(orgId: string, sessionId: string, sideChatId: string, options?: CloudCpRequestOptions): Promise<void>;
	listSideChatEvents(orgId: string, sessionId: string, sideChatId: string, query?: CloudCpChatEventsQuery, options?: CloudCpRequestOptions): Promise<CloudCpSideChatEventPage>;
	subscribeSideChatEvents?(orgId: string, sessionId: string, sideChatId: string, options: CloudCpSideChatEventsOptions): Promise<void>;
	sendSideChatMessage(orgId: string, sessionId: string, sideChatId: string, body: CloudCpSideChatMessageRequest, options?: CloudCpMutationOptions): Promise<{ turn: CloudCpSideChatTurn; event: CloudCpSideChatEvent }>;
	interruptSideChat(orgId: string, sessionId: string, sideChatId: string, options?: CloudCpRequestOptions): Promise<void>;
	cancelSideChatTurn(orgId: string, sessionId: string, sideChatId: string, turnId: string, options?: CloudCpRequestOptions): Promise<void>;
	decideSideChatApproval(orgId: string, sessionId: string, sideChatId: string, requestId: string, decisionId: string, options?: CloudCpRequestOptions): Promise<void>;
	resolveSideChatInput(orgId: string, sessionId: string, sideChatId: string, requestId: string, answer: { action: "accept" | "decline" | "cancel"; content?: Record<string, unknown> }, options?: CloudCpRequestOptions): Promise<void>;
	cancelTurn(
		orgId: string,
		sessionId: string,
		turnId: string,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpCancelTurnResponse>;
	steerTurn(
		orgId: string,
		sessionId: string,
		turnId: string,
		body: CloudCpSteerTurnRequest,
		options?: CloudCpMutationOptions,
	): Promise<CloudCpSteerTurnResponse>;
	editQueuedMessage(
		orgId: string,
		sessionId: string,
		turnId: string,
		body: CloudCpEditQueuedMessageRequest,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpEditQueuedMessageResponse>;
	steerQueuedMessage(
		orgId: string,
		sessionId: string,
		turnId: string,
		body: { composerEpoch?: number },
		options?: CloudCpMutationOptions,
	): Promise<CloudCpSteerTurnResponse>;
	retryTurn(orgId: string, sessionId: string, turnId: string, body: { composerEpoch?: number }, options?: CloudCpMutationOptions): Promise<{ event: CloudCpClientEvent }>;
	rerunEditedMessage(orgId: string, sessionId: string, turnId: string, body: { text: string; composerEpoch?: number }, options?: CloudCpMutationOptions): Promise<CloudCpRerunEditedMessageResponse>;
	getChatBranches(orgId: string, sessionId: string, options?: CloudCpRequestOptions): Promise<CloudCpChatBranches>;
	activateChatBranch(orgId: string, sessionId: string, branchId: string, options?: CloudCpRequestOptions): Promise<{ branchId: string; event?: CloudCpClientEvent }>;
	compactChat(orgId: string, sessionId: string, options?: CloudCpRequestOptions): Promise<{ event: CloudCpClientEvent }>;
	deleteQueuedMessage(
		orgId: string,
		sessionId: string,
		turnId: string,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpCancelTurnResponse & {
		pending?: boolean;
	}>;
	decideChatApproval(orgId: string, sessionId: string, requestId: string, decisionId: string, options?: CloudCpRequestOptions): Promise<{ ok: boolean }>;
	resolveChatInput(orgId: string, sessionId: string, requestId: string, answer: { action: "accept" | "decline" | "cancel"; content?: Record<string, unknown> }, options?: CloudCpRequestOptions): Promise<{ ok: boolean }>;
	acquireComposer(orgId: string, sessionId: string, options?: CloudCpRequestOptions): Promise<CloudCpComposerAnswer>;
	renewComposer(orgId: string, sessionId: string, epoch: number, typing: boolean, options?: CloudCpRequestOptions): Promise<CloudCpComposerAnswer>;
	releaseComposer(orgId: string, sessionId: string, epoch: number, options?: CloudCpRequestOptions): Promise<CloudCpComposerAnswer>;
	requestComposerTurn(orgId: string, sessionId: string, options?: CloudCpRequestOptions): Promise<CloudCpComposerAnswer>;
	leaveComposerQueue(orgId: string, sessionId: string, options?: CloudCpRequestOptions): Promise<CloudCpComposerAnswer>;
	takeOverComposer(orgId: string, sessionId: string, options?: CloudCpRequestOptions): Promise<CloudCpComposerAnswer>;
	setSessionChatSettings(orgId: string, sessionId: string, settings: CloudCpSessionChatSettings, options?: CloudCpRequestOptions): Promise<{ chatSettings: CloudCpSessionChatSettings }>;
	listSessionParticipants(orgId: string, sessionIds: readonly string[], options?: CloudCpRequestOptions): Promise<{ sessions: CloudCpSharedSessionParticipants[] }>;
	publishComposerDraft(orgId: string, sessionId: string, epoch: number, text: string, cursor: number, options?: CloudCpRequestOptions): Promise<CloudCpComposerAnswer>;
	createShareLink(orgId: string, projectId: string, body: CloudCpCreateShareLinkRequest, options?: CloudCpRequestOptions): Promise<{ link: CloudCpShareLink }>;
	listShareLinks(orgId: string, projectId: string, options?: CloudCpRequestOptions): Promise<{ links: CloudCpShareLink[] }>;
	revokeShareLink(orgId: string, projectId: string, linkId: string, options?: CloudCpRequestOptions & { removeJoined?: boolean }): Promise<{ removedGrants?: number }>;
	redeemShareLink(orgId: string, token: string, options?: CloudCpRequestOptions): Promise<{ shared: CloudCpSharedProject }>;
	redeemShareLinkCode(code: string, options?: CloudCpRequestOptions): Promise<{ shared: CloudCpSharedProject }>;
	listSharedProjects(options?: CloudCpRequestOptions): Promise<{ shared: CloudCpSharedProject[] }>;
	listSharedProjectSessions(orgId: string, projectId: string, options?: CloudCpRequestOptions): Promise<{ sessions: CloudCpSession[] }>;
	leaveSharedProject(orgId: string, projectId: string, options?: CloudCpRequestOptions): Promise<void>;
	leaveSharedSession(orgId: string, sessionId: string, options?: CloudCpRequestOptions): Promise<void>;
	listTeams(orgId: string, options?: CloudCpRequestOptions): Promise<{ teams: CloudCpTeam[] }>;
	createTeam(orgId: string, body: { name: string; members?: CloudCpTeamMemberInput[] }, options?: CloudCpRequestOptions): Promise<CloudCpTeamDetail>;
	getTeam(orgId: string, teamId: string, options?: CloudCpRequestOptions): Promise<CloudCpTeamDetail>;
	renameTeam(orgId: string, teamId: string, name: string, options?: CloudCpRequestOptions): Promise<CloudCpTeamDetail>;
	deleteTeam(orgId: string, teamId: string, options?: CloudCpRequestOptions): Promise<void>;
	teamImpact(orgId: string, teamId: string, options?: CloudCpRequestOptions): Promise<CloudCpTeamImpact>;
	addTeamMembers(orgId: string, teamId: string, members: CloudCpTeamMemberInput[], options?: CloudCpRequestOptions): Promise<CloudCpTeamDetail>;
	updateTeamMember(orgId: string, teamId: string, memberId: string, role: "owner" | "member", options?: CloudCpRequestOptions): Promise<CloudCpTeamDetail>;
	removeTeamMember(orgId: string, teamId: string, memberId: string, options?: CloudCpRequestOptions): Promise<void>;
	teamMemberImpact(orgId: string, teamId: string, memberId: string, options?: CloudCpRequestOptions): Promise<CloudCpTeamImpact>;
	reinviteTeamMember(orgId: string, teamId: string, memberId: string, options?: CloudCpRequestOptions): Promise<CloudCpTeamDetail>;
	listMyTeams(options?: CloudCpRequestOptions): Promise<{ teams: CloudCpTeam[] }>;
	getMyTeam(teamId: string, options?: CloudCpRequestOptions): Promise<CloudCpTeamDetail>;
	leaveTeam(teamId: string, options?: CloudCpRequestOptions): Promise<void>;
	leaveTeamImpact(teamId: string, options?: CloudCpRequestOptions): Promise<CloudCpTeamImpact>;
	listShareCandidates(orgId: string, query: string, options?: CloudCpRequestOptions): Promise<{ candidates: CloudCpShareCandidate[] }>;
	createShareGrants(orgId: string, projectId: string, body: CloudCpCreateShareGrantsRequest, options?: CloudCpRequestOptions): Promise<{ entries: CloudCpShareEntry[] }>;
	getShareAccess(orgId: string, projectId: string, sessionId: string | undefined, options?: CloudCpRequestOptions): Promise<CloudCpShareAccess>;
	getTeamShareAccess(orgId: string, projectId: string, sessionId: string | undefined, teamId: string, options?: CloudCpRequestOptions): Promise<{ members: CloudCpTeamMemberAccess[] }>;
	updateShareEntry(orgId: string, projectId: string, grantId: string, body: { role: CloudCpShareRole; modeCap?: "read-only" | "standard" | "trusted" }, options?: CloudCpRequestOptions): Promise<{ entry: CloudCpShareEntry }>;
	revokeShareGrant(orgId: string, projectId: string, grantId: string, options?: CloudCpRequestOptions): Promise<void>;
	listChatEvents(
		orgId: string,
		sessionId: string,
		query?: CloudCpChatEventsQuery,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpChatEventsResponse>;
	subscribeSessionEvents(orgId: string, sessionId: string, options: CloudCpSessionEventsOptions): Promise<void>;
	listNotifications(orgId: string, query?: CloudCpNotificationListQuery, options?: CloudCpRequestOptions): Promise<CloudCpNotificationListResponse>;
	listNotificationEvents(orgId: string, after?: number, options?: CloudCpRequestOptions): Promise<CloudCpNotificationEventsResponse>;
	markNotificationsRead(orgId: string, notificationIds?: string[], options?: CloudCpRequestOptions): Promise<{ updated: number }>;
	subscribeNotificationEvents(orgId: string, options: CloudCpNotificationEventsOptions): Promise<void>;
	listMyNotifications(query?: CloudCpNotificationListQuery, options?: CloudCpRequestOptions): Promise<CloudCpNotificationListResponse>;
	changeMyNotificationState(change: CloudCpMyNotificationStateChange, options?: CloudCpRequestOptions): Promise<{ updated: number }>;
	getMyNotificationPreferences(options?: CloudCpRequestOptions): Promise<CloudCpNotificationPreferences>;
	setMyNotificationPreferences(change: Partial<CloudCpNotificationPreferences>, options?: CloudCpRequestOptions): Promise<CloudCpNotificationPreferences>;
	listMentionCandidates(orgId: string, sessionId: string, query?: CloudCpMentionCandidatesQuery, options?: CloudCpRequestOptions): Promise<CloudCpMentionCandidates>;
	listSessionAsides(orgId: string, sessionId: string, options?: CloudCpRequestOptions): Promise<CloudCpAsideListResponse>;
	getSessionAside(orgId: string, sessionId: string, asideId: string, query?: CloudCpAsideThreadQuery, options?: CloudCpRequestOptions): Promise<CloudCpAsideThread>;
	replyToSessionAside(orgId: string, sessionId: string, asideId: string, body: CloudCpAsideReplyRequest, options?: CloudCpRequestOptions): Promise<{ reply?: CloudCpAsideReply; aside?: CloudCpAside; sentMessage?: CloudCpAsideSentMessage }>;
	createSessionAside(orgId: string, sessionId: string, body: CloudCpAsideCreateRequest, options?: CloudCpRequestOptions): Promise<{ aside: CloudCpAside; reply: CloudCpAsideReply }>;
	resolveSessionAside(orgId: string, sessionId: string, asideId: string, options?: CloudCpRequestOptions): Promise<CloudCpAside>;
	reopenSessionAside(orgId: string, sessionId: string, asideId: string, options?: CloudCpRequestOptions): Promise<CloudCpAside>;
	editSessionAsideReply(orgId: string, sessionId: string, asideId: string, replyId: string, body: { text: string; mentions?: CloudCpMentionToken[] }, options?: CloudCpRequestOptions): Promise<{ reply: CloudCpAsideReply }>;
	deleteSessionAsideReply(orgId: string, sessionId: string, asideId: string, replyId: string, options?: CloudCpRequestOptions): Promise<void>;
	markSessionAsideRead(orgId: string, sessionId: string, asideId: string, options?: CloudCpRequestOptions): Promise<CloudCpAside>;
	muteSessionAside(orgId: string, sessionId: string, asideId: string, muted: boolean, options?: CloudCpRequestOptions): Promise<CloudCpAside>;
	markSessionAsideUnread(orgId: string, sessionId: string, asideId: string, options?: CloudCpRequestOptions): Promise<CloudCpAside>;
	listMyCommentThreads(query?: CloudCpCommentThreadQuery, options?: CloudCpRequestOptions): Promise<CloudCpCommentThreadPage>;
	countMyUnreadCommentThreads(options?: CloudCpRequestOptions): Promise<{ count: number }>;

	createTerminalTicket(
		orgId: string,
		sessionId: string,
		body: CloudCpTerminalTicketRequest,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpTerminalTicketResponse>;

	listUserProviderConnections(options?: CloudCpRequestOptions): Promise<CloudCpProviderConnectionsResponse>;
	listUserAgentModels(orgId: string, agent: CloudCpAgentProvider, options?: CloudCpRequestOptions): Promise<CloudCpChatModelsResponse>;
	putUserAgentConnection(
		agent: CloudCpAgentProvider,
		body: CloudCpPutAgentConnectionRequest,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpProviderConnectionResponse>;
	listAgentAccounts(options?: CloudCpRequestOptions): Promise<CloudCpAgentAccountsResponse>;
	getAgentAccountTokenUsage(query: { since?: string; until?: string }, options?: CloudCpRequestOptions): Promise<CloudCpAgentAccountTokenUsageResponse>;
	listTokenUsageHours(query: { since?: string; until?: string }, options?: CloudCpRequestOptions): Promise<CloudCpTokenUsageHoursResponse>;
	listAgentAccountLimits(query?: { refresh?: boolean }, options?: CloudCpRequestOptions): Promise<CloudCpAgentAccountLimitsResponse>;
	addAgentAccount(body: CloudCpAddAgentAccountRequest, options?: CloudCpRequestOptions): Promise<CloudCpAgentAccountResponse>;
	updateAgentAccount(accountId: string, change: CloudCpUpdateAgentAccountRequest, options?: CloudCpRequestOptions): Promise<CloudCpAgentAccountResponse>;
	removeAgentAccount(accountId: string, options?: CloudCpRequestOptions): Promise<void>;
	makeAgentAccountDefault(accountId: string, options?: CloudCpRequestOptions): Promise<CloudCpAgentAccountResponse>;
	replaceAgentAccountCredential(accountId: string, body: CloudCpPutAgentConnectionRequest, options?: CloudCpRequestOptions): Promise<CloudCpAgentAccountResponse>;
	getSessionAgentAccount(orgId: string, sessionId: string, options?: CloudCpRequestOptions): Promise<CloudCpSessionAgentAccount>;
	switchSessionAgentAccount(
		orgId: string,
		sessionId: string,
		body: CloudCpSwitchSessionAgentAccountRequest,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpStartInterfaceTransitionResponse>;
	deleteGitHubPAT(options?: CloudCpRequestOptions): Promise<void>;
	listGitHubRepos(options?: CloudCpRequestOptions): Promise<CloudCpGitHubReposResponse>;

	// GitHub App connect flow. See the type comments in ./types for the flow.
	startGitHubInstallation(
		orgId: string,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpStartGitHubInstallationResponse>;
	getGitHubUser(options?: CloudCpRequestOptions): Promise<CloudCpGitHubUserConnection>;
	listGitHubInstallations(
		orgId: string,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpGitHubInstallationsResponse>;
	syncGitHubInstallation(
		orgId: string,
		installationId: string,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpSyncGitHubInstallationResponse>;
	listGitHubRepositories(
		orgId: string,
		query?: CloudCpListQuery,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpGitHubRepositoriesPage>;
	createGitHubProject(
		orgId: string,
		body: CloudCpCreateGitHubProjectRequest,
		options?: CloudCpMutationOptions,
	): Promise<CloudCpProjectResponse>;
	createGitHubRepository(
		orgId: string,
		body: CloudCpCreateGitHubRepositoryRequest,
		options?: CloudCpRequestOptions,
	): Promise<CloudCpCreateGitHubRepositoryResponse>;
	createStandaloneProject(
		orgId: string,
		body: CloudCpCreateStandaloneProjectRequest,
		options?: CloudCpMutationOptions,
	): Promise<CloudCpProjectResponse>;
	createOrchestrator(orgId: string, body: CloudCpCreateOrchestratorRequest, options?: CloudCpMutationOptions): Promise<CloudCpProjectResponse>;
	setOrchestratorIdentity(orgId: string, projectId: string, body: CloudCpSetOrchestratorIdentityRequest, options?: CloudCpRequestOptions): Promise<CloudCpProjectResponse>;
	setOrchestratorMode(orgId: string, projectId: string, mode: "v1" | "v2", options?: CloudCpRequestOptions): Promise<CloudCpProjectResponse>;
	listProjectRoutines(orgId: string, projectId: string, options?: CloudCpRequestOptions): Promise<CloudCpProjectRoutineList>;
	pauseProjectRoutine(orgId: string, projectId: string, routineId: string, paused: boolean, options?: CloudCpRequestOptions): Promise<CloudCpProjectRoutineList>;
	listProjectRepositories(orgId: string, projectId: string, options?: CloudCpRequestOptions): Promise<{ repositories: CloudCpProjectRepository[] }>;
	addProjectRepository(orgId: string, projectId: string, githubRepositoryId: string, options?: CloudCpRequestOptions): Promise<CloudCpProjectRepositoryChange>;
	removeProjectRepository(orgId: string, projectId: string, name: string, options?: CloudCpRequestOptions): Promise<CloudCpProjectRepositoryChange>;
	ensureChatOrchestrator(orgId: string, projectId: string, body?: CloudCpEnsureChatRequest, options?: CloudCpRequestOptions): Promise<CloudCpEnsureChatResult>;
	createStandaloneAgent(
		orgId: string,
		body: CloudCpCreateStandaloneAgentRequest,
		options?: CloudCpMutationOptions,
	): Promise<CloudCpStandaloneAgentResponse>;
}

export const PLAN_REFUSAL_CODES: ReadonlySet<string> = new Set([
	"PLAN_REQUIRED",
	// The free first hour is used: a trial (or plan) is what lets it run again.
	"FREE_CLOUD_USED",
	"ORCHESTRATOR_SLOTS_FULL",
	"WORKER_SLOTS_FULL",
	"SESSION_LIMIT_REACHED",
	"WINDOW_LIMIT_REACHED",
	"WEEKLY_LIMIT_REACHED",
]);

export const MAX_GITHUB_REPOSITORY_DESCRIPTION = 350;
