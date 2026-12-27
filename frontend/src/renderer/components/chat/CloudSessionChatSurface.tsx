import { EXCERPT_PREAMBLE, isExcerptSnapshot, formatSnapshotExcerpt } from "../../../shared/chat-excerpt";
import type { ChatFileReference } from "../../../shared/chat-file-reference";
import { readCloudRenderRef } from "../../lib/render-frame";
import { appI18n } from "../../i18n";
import type { CloudCpClientEvent, CloudCpSessionChatSettings } from "../../lib/cloud-cp";
import { cloudSessionFacts, cloudStartupProblem, isWorkspaceFailure, type CloudStartupProblem } from "../../lib/cloud-lifecycle";
import { PLAN_REFUSAL_CODES } from "../../lib/cloud-cp/client";
import { CloudCpError } from "../../lib/cloud-cp/errors";
import { cloudSessionScriptsEnded, groupScriptRuns, parseScriptStepPayload, SCRIPT_STEP_EVENT, type ScriptRun } from "../../lib/cloud-script-runs";
import { CHAT_EVENTS_CACHE_MS } from "../../lib/cloud-chat-history";
import type { ChatDraftExcerptReference } from "../../lib/chat-drafts";
import { CLOUD_ARTIFACT_CHANGED_EVENT } from "../../hooks/useArtifactFileChanges";
import type { ActivityKind, ApprovalMode, ConversationActivity, ConversationBranchPoint, ConversationContentSummary, ConversationItem, ConversationMessage, ConversationPlan, ConversationSnapshot, ConversationTurn, ConversationUsage, DiffFile, FileChangeFile, OrchestratorMessageDetail, PlanStep, SessionEndedBy, SystemEventDetail, TurnStoppedBy, TurnSettings } from "../../types/conversation";
import { type SessionProvisionStep, type WorkspaceSession } from "../../types/workspace";
import { CLOUD_STARTUP_STEPS, cloudDelivery, cloudFailedStartupStep, cloudWorkerComingForMessages } from "../../../../../packages/shared/cloud/session-lifecycle";
import { scriptRunStatusText, scriptRunTitle } from "../ScriptRunPanel";
import { agentLabel } from "../../lib/agent-options";
import { type CloudAttachment } from "../../lib/cloud-attachments";
import { parseEventMentions } from "../../lib/cloud-mentions";
import {
	ASIDE_REPLY_EVENT,
	ASIDE_STATE_EVENTS,
	asideIdOf,
	fromAsideOf,
} from "../../lib/cloud-asides";
import { sameSentence, usageLimitSentence } from "../../../../../packages/shared/chat/usage-limit";
import { cloudPullRequestAutomation, type PullRequestAutomation } from "../../../../../packages/shared/chat/pull-request-automation";
import { cloudTurnFailureMessage } from "../../../../../packages/shared/chat/cloud-turn-failure";
import { isPlanPausedReason, latestPlanPauseNotice } from "../../lib/cloud-plan-pause";

type EventPayload = {
	attempt?: unknown;
	/** The chat's own end for a turn the control plane said had ended (withEndedTurns): its outcome is not read yet. */
	synthetic?: unknown;
	/** chat.user_message: the failed turn a retry sends again. */
	retryOfTurnId?: unknown;
	/** chat.user_message from a parked agent's own background work, which a retry cannot send again. */
	agentWake?: unknown;
	/** chat.turn_started: the epoch of the worker that took the turn. */
	workerEpoch?: unknown;
	/** worker.connected and worker.ready: the epoch of the worker that connected. */
	epoch?: unknown;
	/**
	 * chat.turn_interrupted: why a turn ended before it started (deleted,
	 * interface_switch, steered), or session_ended for a turn its session's end cut
	 * off; chat.turn_aborted: author_cannot_write for a message the control plane
	 * did not run, usage_limit for a turn its agent's own usage limit stopped.
	 */
	reason?: unknown;
	/** chat.turn_aborted of reason usage_limit: when the limit resets, when the provider said. */
	resetsAt?: unknown;
	/** chat.turn_interrupted of reason session_ended: who ended the session, when known. */
	endedBy?: unknown;
	/** chat.turn_interrupted without a reason: the person whose Stop ended the turn, when known. */
	stoppedBy?: unknown;
	/** chat.user_message: the files the message carries. */
	attachments?: unknown;
	/** chat.user_message: a Continue after a Stop. */
	continuation?: unknown;
	/** chat.user_message and chat.turn_steered: the people and teams it named, with their names then. */
	mentions?: unknown;
	/** chat.user_message and chat.turn_steered: the aside a message that named people started. */
	asideId?: unknown;
	/** workspace.setup */
	status?: unknown;
	step?: unknown;
	exitCode?: unknown;
	durationMs?: unknown;
	output?: unknown;
	command?: unknown;
	dir?: unknown;
	user?: unknown;
	groups?: unknown;
	logPath?: unknown;
	hint?: unknown;
	clientMessageId?: unknown;
	requestId?: unknown;
	decision?: unknown;
	decisions?: unknown;
	summary?: unknown;
	toolKind?: unknown;
	steering?: unknown;
	/** chat.turn_steer_requested, chat.turn_steered, chat.turn_steer_failed: the queued turn whose message the steer carries. */
	queuedTurnId?: unknown;
	/** chat.turn_steered, chat.turn_steer_failed: the person deleted the queued message while the agent was taking its steer. */
	deleteRequested?: unknown;
	error?: unknown;
	text?: unknown;
	/**
	 * chat.user_message: the model and effort the message was sent with.
	 * session.model_unavailable: the project's model the account lacks.
	 */
	model?: unknown;
	/** session.model_unavailable: the agent whose account lacks the model. */
	harness?: unknown;
	usedModel?: unknown;
	reasoningEffort?: unknown;
	origin?: unknown;
	senderLabel?: unknown;
	senderSessionId?: unknown;
	senderProjectId?: unknown;
	senderDisplayName?: unknown;
	displayText?: unknown;
	/** chat.user_message with origin automation: the pull request event it reports. */
	automation?: unknown;
	turnId?: unknown;
	activity?: unknown;
	itemId?: unknown;
	authorUserId?: unknown;
	authorName?: unknown;
	subjectKind?: unknown;
	content?: unknown;
};

type CloudTurnSettings = TurnSettings & { executionMode?: "agent" | "plan" };

// Each approval mode steps down only to the modes after it, which approve less
// on their own, so a substitute is never more permissive than the pick: bypass
// never asks, auto approves routine actions, accept edits approves file edits,
// and the agent's own permissions ask. Codex's default is full access, so it
// sits just below bypass. The worker steps down a Claude turn the same way.
const APPROVAL_STEP_DOWN: ApprovalMode[] = ["bypass-permissions", "auto", "accept-edits", "default"];
const CODEX_APPROVAL_STEP_DOWN: ApprovalMode[] = ["bypass-permissions", "default", "auto", "accept-edits"];

/**
 * The approval mode a turn that asks for `wanted` runs with: `wanted` when
 * `offered` has it, else the closest weaker mode it has, else undefined.
 */
export function effectiveApprovalMode(harness: string, wanted: ApprovalMode, offered: readonly ApprovalMode[]): ApprovalMode | undefined {
	const order = harness === "codex" ? CODEX_APPROVAL_STEP_DOWN : APPROVAL_STEP_DOWN;
	const start = order.indexOf(wanted);
	if (start < 0) return offered.includes(wanted) ? wanted : undefined;
	return order.slice(start).find((mode) => offered.includes(mode));
}

function savedApprovalMode(value: unknown): ApprovalMode | undefined {
	return value === "default" || value === "accept-edits" || value === "auto" || value === "bypass-permissions" ? value : undefined;
}

// A saved approval mode counts only with approvalModeChosen: older builds
// also saved the shown default this way, and sending it as the user's pick
// overrode the session's mode (a trusted Chat asked before every command).
export const CLOUD_SETTINGS_SHARE_RETRY_MS = 5_000;

export function readCloudTurnSettings(key: string): CloudTurnSettings {
	try {
		const saved = JSON.parse(localStorage.getItem(key) ?? "null");
		if (!saved || typeof saved !== "object") return {};
		return {
			executionMode: saved.executionMode === "plan" || saved.executionMode === "agent" ? saved.executionMode : undefined,
			model: typeof saved.model === "string" ? saved.model : undefined,
			reasoningEffort: typeof saved.reasoningEffort === "string" ? saved.reasoningEffort : undefined,
			fastMode: saved.fastMode === true || undefined,
			approvalMode: saved.approvalModeChosen === true ? savedApprovalMode(saved.approvalMode) : undefined,
		};
	} catch {
		return {};
	}
}

// The model and effort the session's agent was last known to be on: what its
// worker last reported, or, while the session is in the terminal, what it was
// started with there. `sequence` is the newest event read before the report.
interface SeenNativeSettings { model?: string; reasoningEffort?: string; sequence?: number; terminal?: boolean }

function writeSeenNativeSettings(key: string, seen: SeenNativeSettings) {
	try {
		localStorage.setItem(key, JSON.stringify({ ...seen, model: seen.model || undefined, reasoningEffort: seen.reasoningEffort || undefined }));
	} catch {
		// Without it, a pick still holds for this mounted session.
	}
}

/** A session in the terminal was started on its Chat pick, so another model reported after it is the terminal's own (/model). */
export function recordCloudTerminalSelection(orgId: string, sessionId: string, provider: string) {
	const { model, reasoningEffort } = readCloudTurnSettings(`cloud-chat-settings:${orgId}:${sessionId}:${provider}`);
	if (model) writeSeenNativeSettings(`cloud-chat-native:${orgId}:${sessionId}:${provider}`, { model, reasoningEffort, terminal: true });
}

function eventPayload(event: CloudCpClientEvent): EventPayload {
	return event.payload && typeof event.payload === "object" ? (event.payload as EventPayload) : {};
}

/** The files a chat.user_message event lists. */
function eventAttachments(event: CloudCpClientEvent): CloudAttachment[] {
	const listed = eventPayload(event).attachments;
	if (!Array.isArray(listed)) return [];
	return listed.flatMap((item: unknown) => {
		if (!item || typeof item !== "object") return [];
		const { id, fileName, contentType, size } = item as Record<string, unknown>;
		return typeof id === "string" && typeof fileName === "string" && typeof contentType === "string" && typeof size === "number"
			? [{ id, fileName, contentType, size }] : [];
	});
}

function eventText(event: CloudCpClientEvent): string | undefined {
	const text = eventPayload(event).text;
	return typeof text === "string" && text.trim() !== "" ? text : undefined;
}

/** The queued turn whose message a steer event carries, if it carries one. */
function queuedSteerTurnID(event: CloudCpClientEvent): string | undefined {
	if (event.type !== "chat.turn_steer_requested" && event.type !== "chat.turn_steered" && event.type !== "chat.turn_steer_failed") return undefined;
	const queuedTurnID = eventPayload(event).queuedTurnId;
	return typeof queuedTurnID === "string" && queuedTurnID ? queuedTurnID : undefined;
}

/** Who a steer is from: the orchestrator's reads as its message did, anyone else's as the person's. */
function steerOrigin(payload: ReturnType<typeof eventPayload>): { origin: string; senderDisplayName?: string; senderSessionId?: string; senderProjectId?: string; pullRequestEvent?: PullRequestAutomation } {
	if (payload.origin === "automation" && typeof payload.senderSessionId === "string" && payload.senderSessionId) {
		// Another agent's message (the orchestrator's, a worker's report) steered in: drawn as that agent's row.
		return {
			origin: "automation",
			senderSessionId: payload.senderSessionId,
			...(typeof payload.senderProjectId === "string" && payload.senderProjectId ? { senderProjectId: payload.senderProjectId } : {}),
			...(typeof payload.senderDisplayName === "string" && payload.senderDisplayName ? { senderDisplayName: payload.senderDisplayName } : {}),
		};
	}
	if (payload.origin === "automation") {
		// Pull request feedback steered into the running turn draws as its event.
		const pullRequestEvent = cloudPullRequestAutomation(payload.automation);
		return {
			origin: "automation",
			...(typeof payload.senderLabel === "string" && payload.senderLabel ? { senderDisplayName: payload.senderLabel, senderLabel: payload.senderLabel } : {}),
			...(pullRequestEvent ? { pullRequestEvent } : {}),
		};
	}
	return { origin: "human" };
}

/**
 * A queued message's steer the control plane has asked of the agent and not
 * settled after this long is read as failed. The worker answers within 45 s or
 * the request expires, and the control plane records the expiry the next time
 * the worker polls; a worker gone silent never does, and the message must not
 * read as steering forever. The margin covers clock skew.
 */
export const QUEUED_STEER_STALE_MS = 90_000;

/** Whether a queued message's steer request is past the time it can be answered in. */
function queuedSteerStale(requested: CloudCpClientEvent, now: number | undefined): boolean {
	return now !== undefined && Date.parse(requested.createdAt) + QUEUED_STEER_STALE_MS <= now;
}

/** The row's error for a queued message whose steer failed: why, that it is back in the queue, and how to retry. */
export function couldNotSteer(reason?: string): string {
	const why = reason?.trim().replace(/\.$/, "");
	return `Couldn't steer${why ? `: ${why}` : ""}. It's back in the queue; select Steer to try again.`;
}

/**
 * Why the agent did not take the steer of each queued message whose last
 * steer failed, by its turn: the message is back in the queue, in its place,
 * and its row says so. A steer asked or taken since clears it. With now, a
 * steer left unanswered past QUEUED_STEER_STALE_MS has failed too.
 */
export function cloudQueuedSteerErrors(events: readonly CloudCpClientEvent[], now?: number): Record<string, string> {
	const errors: Record<string, string> = {};
	const pending = new Map<string, CloudCpClientEvent>();
	for (const event of events) {
		const queuedTurnID = queuedSteerTurnID(event);
		if (!queuedTurnID) continue;
		delete errors[queuedTurnID];
		pending.delete(queuedTurnID);
		if (event.type === "chat.turn_steer_requested") pending.set(queuedTurnID, event);
		if (event.type !== "chat.turn_steer_failed") continue;
		const reason = eventPayload(event).error;
		errors[queuedTurnID] = couldNotSteer(typeof reason === "string" ? reason : undefined);
	}
	for (const [queuedTurnID, requested] of pending) {
		if (queuedSteerStale(requested, now)) errors[queuedTurnID] = couldNotSteer("the agent did not answer in time");
	}
	return errors;
}

/**
 * The queued messages being steered into the running turn: asked of the agent,
 * not answered, and not past QUEUED_STEER_STALE_MS at now. They stay in the
 * queue, marked steering, until the agent answers.
 */
export function cloudSteeringQueuedTurns(events: readonly CloudCpClientEvent[], now?: number): Set<string> {
	const pending = new Map<string, CloudCpClientEvent>();
	const ended = new Set<string>();
	for (const event of events) {
		const queuedTurnID = queuedSteerTurnID(event);
		if (queuedTurnID) {
			if (event.type === "chat.turn_steer_requested") pending.set(queuedTurnID, event);
			else pending.delete(queuedTurnID);
			continue;
		}
		const turnID = eventTurnID(event);
		if (turnID && (event.type === "chat.turn_interrupted" || event.type === "chat.turn_started" || event.type === "chat.turn_completed" || event.type === "chat.turn_aborted")) ended.add(turnID);
	}
	return new Set([...pending].filter(([turnID, requested]) => !ended.has(turnID) && !queuedSteerStale(requested, now)).map(([turnID]) => turnID));
}

/** When the next unanswered queued-message steer turns stale after `after`, or undefined with none left. */
export function nextQueuedSteerDeadline(events: readonly CloudCpClientEvent[], after: number): number | undefined {
	const pending = new Map<string, CloudCpClientEvent>();
	for (const event of events) {
		const queuedTurnID = queuedSteerTurnID(event);
		if (!queuedTurnID) continue;
		if (event.type === "chat.turn_steer_requested") pending.set(queuedTurnID, event);
		else pending.delete(queuedTurnID);
	}
	const deadlines = [...pending.values()].map((event) => Date.parse(event.createdAt) + QUEUED_STEER_STALE_MS).filter((deadline) => deadline > after);
	return deadlines.length > 0 ? Math.min(...deadlines) : undefined;
}

const TURN_END_EVENTS = new Set(["chat.turn_completed", "chat.turn_interrupted", "chat.turn_failed", "chat.turn_aborted"]);

/**
 * The models and efforts Chat's own turns may have put the agent on since a
 * report: the last turn to end, and every turn not ended by `sequence`. A
 * report naming one of them is Chat's doing, not a change made in the terminal.
 */
export function chatTurnSelections(events: readonly CloudCpClientEvent[], sequence: number | undefined): Pick<CloudTurnSettings, "model" | "reasoningEffort">[] {
	const turns = new Map<string, { selection: Pick<CloudTurnSettings, "model" | "reasoningEffort">; end?: number }>();
	let lastEnded: string | undefined;
	for (const event of events) {
		const payload = eventPayload(event);
		if (typeof payload.turnId !== "string") continue;
		if (event.type === "chat.user_message") {
			turns.set(payload.turnId, { selection: {
				model: typeof payload.model === "string" && payload.model ? payload.model : undefined,
				reasoningEffort: typeof payload.reasoningEffort === "string" && payload.reasoningEffort ? payload.reasoningEffort : undefined,
			} });
		} else if (TURN_END_EVENTS.has(event.type)) {
			const turn = turns.get(payload.turnId);
			if (!turn) continue;
			turn.end = event.sequence;
			lastEnded = payload.turnId;
		}
	}
	return [...turns].flatMap(([id, turn]) =>
		id === lastEnded || turn.end === undefined || sequence === undefined || turn.end > sequence ? [turn.selection] : []);
}

/**
 * The model and effort a turn sent without them runs: the last a message was
 * sent with. A session's first prompt carries the model it launched with, and
 * the agent keeps a model it was given for the turns after it, across a wake
 * too. Undefined when no message named a model: the agent runs its default.
 */
export function lastChosenChatSettings(events: readonly CloudCpClientEvent[] | undefined): Pick<CloudTurnSettings, "model" | "reasoningEffort"> | undefined {
	let reasoningEffort: string | undefined;
	for (let index = (events?.length ?? 0) - 1; index >= 0; index--) {
		const event = events![index];
		if (event.type !== "chat.user_message") continue;
		const payload = eventPayload(event);
		if (reasoningEffort === undefined && typeof payload.reasoningEffort === "string" && payload.reasoningEffort !== "") reasoningEffort = payload.reasoningEffort;
		if (typeof payload.model === "string" && payload.model !== "") return { model: payload.model, reasoningEffort };
	}
	return undefined;
}

function eventTurnID(event: CloudCpClientEvent): string | undefined {
	const turnID = eventPayload(event).turnId;
	return typeof turnID === "string" && turnID !== "" ? turnID : undefined;
}

/**
 * The turns of the messages this viewer sent: the ones a queued edit
 * (editQueuedMessage) may change, which the control plane allows only their
 * author. A message an orchestrator or automation sent has no author.
 */
export function ownMessageTurns(events: readonly CloudCpClientEvent[] | undefined, viewerUserId: string | undefined): Set<string> {
	const turns = new Set<string>();
	if (!viewerUserId) return turns;
	for (const event of events ?? []) {
		const turnID = eventTurnID(event);
		if (event.type === "chat.user_message" && turnID && eventPayload(event).authorUserId === viewerUserId) turns.add(turnID);
	}
	return turns;
}

/**
 * What a refused delete of a queued message says (cancelTurn), or undefined
 * when there is nothing left to delete: the agent already ran it, and the
 * dock lets it go with the next read.
 */
/**
 * A delete that came too late: the agent had already taken the queued message
 * as a steer, so it was delivered. Said in the chat as well as on the row,
 * which leaves the queue with the steer.
 */
export class AlreadyDeliveredError extends Error {
	readonly code: string = "ALREADY_DELIVERED_ERROR";
	constructor() {
		super("Not deleted: the agent had already taken this message as a steer into its running turn, so it was delivered.");
		this.name = "AlreadyDeliveredError";
	}
}

/** The control plane refused a Stop, steer or answer because its turn had already ended. */
export function cloudTurnEnded(error: unknown): error is CloudCpError {
	return error instanceof CloudCpError && (error.code === "TURN_FINISHED" || error.code === "turn_finished");
}

/**
 * The events with an end for each turn the control plane said had ended
 * (by the sequence the chat held then), until the turn's own end arrives or
 * a later attempt starts it again: a Stop or steer that lost the race to the
 * turn's end must not leave the chat showing it running.
 */
export function withEndedTurns(events: CloudCpClientEvent[], ended: Readonly<Record<string, number>>): CloudCpClientEvent[] {
	const last = events.at(-1);
	if (!last) return events;
	const running = new Map<string, boolean>();
	const restarted = new Set<string>();
	for (const event of events) {
		const turnID = eventTurnID(event);
		if (!turnID || ended[turnID] === undefined) continue;
		if (TURN_OUTCOME_EVENTS.has(event.type)) running.set(turnID, false);
		else if (event.type === "chat.turn_started") {
			running.set(turnID, true);
			if (event.sequence > ended[turnID]) restarted.add(turnID);
		} else if (!running.has(turnID)) running.set(turnID, true);
	}
	const open = [...running].flatMap(([turnID, live]) => live && !restarted.has(turnID) ? [turnID] : []);
	if (!open.length) return events;
	return [...events, ...open.map((turnId) => ({ sessionId: last.sessionId, sequence: last.sequence, type: "chat.turn_completed", payload: { turnId, synthetic: true }, createdAt: last.createdAt }))];
}

/** A turn the control plane said had ended: the newest sequence the chat held then, and whether its real end or a later start has since been read. */
export interface EndedTurnMarker {
	at: number;
	retired?: boolean;
	/** The sequence of the end or start that retired it: a refusal held below it predates that restart. */
	retiredAt?: number;
}

/** The markers still standing in for a turn's end, by turn. */
export function activeEndedTurns(markers: Readonly<Record<string, EndedTurnMarker>> | undefined): Record<string, number> {
	const active: Record<string, number> = {};
	for (const [turnID, marker] of Object.entries(markers ?? {})) if (!marker.retired) active[turnID] = marker.at;
	return active;
}

/**
 * The markers with every one whose turn's real end or a later start the
 * events hold retired, or the same object when none changed. A retired marker
 * keeps its sequence, so an older refusal arriving late cannot revive it.
 */
export function retireEndedTurns(events: readonly CloudCpClientEvent[], markers: Readonly<Record<string, EndedTurnMarker>>): Readonly<Record<string, EndedTurnMarker>> {
	let next = markers;
	for (const event of events) {
		const turnID = eventTurnID(event);
		const marker = turnID ? next[turnID] : undefined;
		if (!marker || marker.retired || event.sequence <= marker.at) continue;
		if (!TURN_OUTCOME_EVENTS.has(event.type) && event.type !== "chat.turn_started") continue;
		next = { ...next, [turnID!]: { ...marker, retired: true, retiredAt: event.sequence } };
	}
	return next;
}

/**
 * The markers with turnId marked ended as of held, or the same object when an
 * existing marker already covers it: a newer refusal's, or a restart read
 * after held, which a refusal sent before it cannot undo.
 */
export function markEndedTurn(markers: Readonly<Record<string, EndedTurnMarker>>, turnId: string, held: number): Readonly<Record<string, EndedTurnMarker>> {
	const marker = markers[turnId];
	if (marker && (marker.at >= held || (marker.retired && held < (marker.retiredAt ?? 0)))) return markers;
	return { ...markers, [turnId]: { at: held } };
}

export function appendCloudEvents(existing: CloudCpClientEvent[], incoming: CloudCpClientEvent[]): CloudCpClientEvent[] {
	const lastSequence = existing.at(-1)?.sequence ?? 0;
	return [...existing, ...incoming.filter((event) => event.sequence > lastSequence)];
}
/** How often the chat's events are read while its stream is up: a safety net. */
export const CHAT_EVENTS_SAFETY_POLL_MS = 10_000;
/** How often they are read while the stream is down or still opening. */
export const CHAT_EVENTS_FALLBACK_POLL_MS = 1_000;
// Kept where the chat reads it; other readers prefetch with the same lifetime.
export { CHAT_EVENTS_CACHE_MS };

const PLAN_REFUSAL_CODE_ALTERNATION = [...PLAN_REFUSAL_CODES].join("|");
// Failed MCP tools also report the code in parentheses or a JSON `code` field.
// A bare code is not enough: a failing test or grep can print it too.
const PLAN_REFUSAL_PATTERN = new RegExp(
	`\\((${PLAN_REFUSAL_CODE_ALTERNATION})\\)|"code"\\s*:\\s*"(${PLAN_REFUSAL_CODE_ALTERNATION})"`,
);
const CLI_PLAN_REFUSAL_PATTERN = new RegExp(`^\\s*(?:[\\w./][\\w./-]*\\s+=>\\s+)?ao: (${PLAN_REFUSAL_CODE_ALTERNATION}): \\S`);

/** A command or MCP tool that failed, by the same rule the timeline rows use. */
function failedTool(item: ConversationItem): item is ConversationItem & { kind: "activity" } {
	if (item.kind !== "activity") return false;
	if (item.activityKind === "command") return item.status === "failed";
	if (item.activityKind !== "mcp_tool") return false;
	return item.status === "failed" || item.detail?.success === false || Boolean(item.detail?.error);
}

/**
 * The plan refusal code a tool reported, if any. An agent's own call to
 * the control plane (an orchestrator spawning a worker) is refused inside the
 * sandbox, so the tool's output is the only place this desktop sees it. A
 * command reports it in its output, an MCP tool in its error.
 */
export function planRefusalCode(item: ConversationItem): string | undefined {
	if (item.kind === "activity" && item.activityKind === "command" && typeof item.detail?.output === "string") {
		// A shell loop can finish successfully after individual spawns are refused.
		for (const line of item.detail.output.split(/\r?\n/)) {
			const match = CLI_PLAN_REFUSAL_PATTERN.exec(line);
			if (match) return match[1];
		}
	}
	if (!failedTool(item) || item.activityKind !== "mcp_tool") return undefined;
	const text = [item.detail?.error, item.detail?.output].filter((part): part is string => typeof part === "string").join("\n");
	const match = PLAN_REFUSAL_PATTERN.exec(text);
	return match?.[1] ?? match?.[2];
}
/** A worker's turn_plan activity as the turn's plan, or undefined when it carries none. */
function cloudPlan(detail: Record<string, unknown>): ConversationPlan | undefined {
	const raw = detail.plan;
	if (!raw || typeof raw !== "object") return undefined;
	const plan = raw as Record<string, unknown>;
	if (!Array.isArray(plan.steps)) return undefined;
	const steps = plan.steps.flatMap((value): PlanStep[] => {
		if (!value || typeof value !== "object") return [];
		const step = value as Record<string, unknown>;
		if (typeof step.text !== "string") return [];
		const status = step.status === "in_progress" || step.status === "completed" ? step.status : "pending";
		return [{ text: step.text, status, ...(step.worked === true ? { worked: true } : {}) }];
	});
	return {
		steps,
		...(typeof plan.explanation === "string" && plan.explanation.trim() !== "" ? { explanation: plan.explanation } : {}),
		...(plan.spansTurns === true ? { spansTurns: true } : {}),
	};
}

/** What a V2 orchestrator told the user, or their "While you were away" summary, as the control plane recorded it. */
function cloudOrchestratorMessage(raw: unknown): OrchestratorMessageDetail | undefined {
	if (!raw || typeof raw !== "object") return undefined;
	const { kind, text, detail, items } = raw as Record<string, unknown>;
	if ((kind !== "tell" && kind !== "digest") || typeof text !== "string" || !text) return undefined;
	const lines = kind === "digest" && Array.isArray(items) ? items.filter((item): item is string => typeof item === "string" && item !== "") : [];
	return { kind, text, ...(typeof detail === "string" && detail ? { detail } : {}), ...(lines.length > 0 ? { items: lines } : {}) };
}

/** A worker's usage activity as the conversation's context use, or undefined when it is malformed. */
function cloudUsage(detail: Record<string, unknown>): ConversationUsage | undefined {
	const raw = detail.usage;
	if (!raw || typeof raw !== "object") return undefined;
	const usage = raw as Record<string, unknown>;
	const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0);
	if (typeof usage.contextUsed !== "number") return undefined;
	return {
		contextUsed: count(usage.contextUsed),
		contextWindow: count(usage.contextWindow),
		inputTokens: count(usage.inputTokens),
		outputTokens: count(usage.outputTokens),
		cachedTokens: count(usage.cachedTokens),
		totalTokens: count(usage.totalTokens),
		...(typeof usage.cost === "number" ? { cost: usage.cost } : {}),
		...(typeof usage.currency === "string" ? { currency: usage.currency } : {}),
	};
}

const APPROVAL_SUBJECT_KINDS: readonly ActivityKind[] = ["command", "file_change", "mcp_tool"];

function cloudTurnDiff(patch: string): (DiffFile & { patch: string })[] {
	const files: (DiffFile & { patch: string })[] = [];
	let current: (DiffFile & { patch: string }) | undefined;
	let inHunk = false;
	for (const line of patch.split("\n")) {
		if (line.startsWith("diff --git ")) {
			if (current) files.push(current);
			const path = line.match(/^diff --git a\/.+ b\/(.+)$/)?.[1];
			current = path ? { path, status: "modified", additions: 0, deletions: 0, patch: line + "\n" } : undefined;
			inHunk = false;
		} else if (current) {
			current.patch += line + "\n";
			if (line.startsWith("new file mode")) current.status = "added";
			else if (line.startsWith("deleted file mode")) current.status = "deleted";
			else if (line.startsWith("rename from ")) { current.status = "renamed"; current.oldPath = line.slice(12); }
			else if (line.startsWith("rename to ")) { current.status = "renamed"; current.path = line.slice(10); }
			else if (!inHunk && line.startsWith("+++ b/")) current.path = line.slice(6);
			else if (line.startsWith("@@")) inHunk = true;
			else if (inHunk && line.startsWith("+")) current.additions++;
			else if (inHunk && line.startsWith("-")) current.deletions++;
		}
	}
	if (current) files.push(current);
	return files;
}

/**
 * A failed Setup step's command, who and where it ran, and its full log in the
 * sandbox; the timeline row words them.
 */
function projectSetupFailure(payload: EventPayload): SystemEventDetail["setupFailure"] {
	const text = (value: unknown) => (typeof value === "string" && value.trim() !== "" ? value.trim() : undefined);
	const groups = Array.isArray(payload.groups) ? payload.groups.filter((group): group is string => typeof group === "string") : [];
	const failure = {
		command: text(payload.command), user: text(payload.user), groups: groups.length > 0 ? groups : undefined,
		dir: text(payload.dir), logPath: text(payload.logPath),
	};
	return Object.values(failure).some((value) => value !== undefined) ? failure : undefined;
}

/**
 * The outcome of the project's Setup commands (Project settings > Scripts), as
 * a system row: Setup runs before the agent starts, so it belongs to no turn.
 */
function projectSetupActivity(event: CloudCpClientEvent): ConversationActivity {
	const payload = eventPayload(event);
	const status = payload.status === "succeeded" || payload.status === "timed_out" ? payload.status : "failed";
	const step = typeof payload.step === "number" && payload.step > 0 ? payload.step : undefined;
	const exitCode = typeof payload.exitCode === "number" ? payload.exitCode : undefined;
	const durationMs = typeof payload.durationMs === "number" ? payload.durationMs : undefined;
	const output = typeof payload.output === "string" && payload.output.trim() !== "" ? payload.output : undefined;
	const hint = typeof payload.hint === "string" && payload.hint.trim() !== "" ? payload.hint : undefined;
	return {
		kind: "activity", id: `cloud-project-setup-${event.sequence}`, sequence: event.sequence, revision: 1,
		activityKind: "system", status: status === "succeeded" ? "completed" : "failed",
		summary: status === "succeeded" ? "Setup passed" : status === "timed_out" ? "Setup timed out" : "Setup failed",
		detail: {
			event: "workspace.setup", setupStatus: status, setupStep: step, exitCode, durationMs, output,
			setupFailure: projectSetupFailure(payload), setupHint: hint,
		},
		createdAt: event.createdAt,
	};
}

/**
 * The session started on its agent's default model because the creator's
 * Cloud account cannot run the project's model, as a system row: the control
 * plane says so once, before the session's first turn.
 */
function modelUnavailableActivity(event: CloudCpClientEvent, sessionAgent: string): ConversationActivity | undefined {
	const payload = eventPayload(event);
	const model = typeof payload.model === "string" ? payload.model.trim() : "";
	if (!model) return undefined;
	const harness = typeof payload.harness === "string" && payload.harness ? payload.harness : sessionAgent;
	const used = payload.reason === "plan" && typeof payload.usedModel === "string" ? payload.usedModel : "";
	return {
		kind: "activity", id: `cloud-model-unavailable-${event.sequence}`, sequence: event.sequence, revision: 1,
		activityKind: "system", status: "completed",
		summary: used
			? appI18n.t("chat.cloudModelNotOnGooglePlanNotice", { model, used })
			: appI18n.t("chat.cloudModelUnavailableNotice", { model, agent: agentLabel(harness) }),
		detail: { event: "session.model_unavailable" },
		createdAt: event.createdAt,
	};
}

/** Where the session's agent changed: the "Switched" line a local provider switch draws. */
function agentSwitchedActivity(event: CloudCpClientEvent): ConversationActivity | undefined {
	const payload = eventPayload(event) as Record<string, unknown>;
	const text = (key: string) => {
		const value = payload[key];
		return typeof value === "string" && value ? value : undefined;
	};
	const sourceHarness = text("sourceHarness");
	const targetHarness = text("targetHarness");
	if (!sourceHarness || !targetHarness) return undefined;
	return {
		kind: "activity", id: `cloud-agent-switched-${event.sequence}`, sequence: event.sequence, revision: 1,
		activityKind: "system", status: "completed",
		summary: appI18n.t("agentSwitch.switchedFromTo", { from: agentLabel(sourceHarness), to: agentLabel(targetHarness) }),
		detail: {
			event: "provider_switch", sourceHarness, targetHarness,
			sourceModel: text("sourceModel"), targetModel: text("targetModel"), targetEffort: text("targetReasoningEffort"),
		},
		createdAt: event.createdAt,
	};
}

/**
 * One Setup or Cleanup run as a system row, placed where its first step event
 * arrived. Its revision is the run's newest event, so the row redraws live
 * even where only the newest event per step is kept.
 */
function scriptRunActivity(run: ScriptRun, createdAt: string): ConversationActivity {
	return {
		kind: "activity", id: `cloud-script-run-${run.runId}`, sequence: run.firstSequence, revision: run.lastSequence,
		activityKind: "system", status: run.status === "running" ? "running" : run.status === "failed" ? "failed" : "completed",
		summary: appI18n.t("scriptRun.activitySummary", { phase: scriptRunTitle(run, appI18n.t), status: scriptRunStatusText(run, appI18n.t) }),
		detail: { event: "workspace.script.run", scriptRun: run },
		createdAt,
	};
}

/** The session's newest Setup run with step events, if any. */
function latestSetupRun(session: WorkspaceSession, events: readonly CloudCpClientEvent[]): ScriptRun | undefined {
	return groupScriptRuns(events, { sessionEnded: cloudSessionScriptsEnded(session.cloud) })
		.filter((run) => run.phase === "setup").at(-1);
}

/**
 * The startup checklist a Cloud Chat session shows while its project's Setup
 * runs: the worker takes no turn until Setup finishes, so the session's first
 * prompt is waiting on Setup, not being worked on. Undefined once no Setup is
 * running (a worker that sends no step events never shows it). It is the
 * checklist a failed start shows (cloudStartupChecklist), with Setup running.
 */
export function cloudSetupStartupSteps(session: WorkspaceSession, events: readonly CloudCpClientEvent[]): SessionProvisionStep[] | undefined {
	if (events.some((event) => event.type === "chat.turn_started")) return undefined;
	const setup = latestSetupRun(session, events);
	if (setup?.status !== "running") return undefined;
	return [
		{ id: "worktree", status: "done" },
		{ id: "setup", status: "running", startedAt: setup.startedAt },
		{ id: "agent", status: "pending" },
	];
}

/** The workspace startup failure a Cloud Chat session shows as a failed local start: a failed checkout, Setup or agent start. */
function workspaceStartupFailure(session: WorkspaceSession): Extract<CloudStartupProblem, { phase: "failed" }> | undefined {
	const problem = cloudStartupProblem(session);
	return isWorkspaceFailure(problem) ? problem : undefined;
}

/**
 * The startup checklist of a Cloud Chat session, the one a local Chat start
 * shows: "Setting up" while the project's Setup runs, and the failed start
 * (the step that failed, the error, Retry) once the checkout, Setup or the
 * agent's start failed. While a retry runs it reads as setting up again, with
 * the failed step running, until the worker reports. Undefined when neither.
 */
export function cloudStartupChecklist(
	session: WorkspaceSession,
	events: readonly CloudCpClientEvent[],
	failure: Extract<CloudStartupProblem, { phase: "failed" }> | undefined,
	retrying: boolean,
): Pick<WorkspaceSession, "provisionState" | "provisionSteps" | "provisionError" | "provisionErrorDetail"> | undefined {
	if (!failure) {
		const steps = cloudSetupStartupSteps(session, events);
		return steps ? { provisionState: "provisioning", provisionSteps: steps } : undefined;
	}
	const failedStep = cloudFailedStartupStep(failure.code ?? "");
	const failedIndex = CLOUD_STARTUP_STEPS.indexOf(failedStep);
	const setup = latestSetupRun(session, events);
	const setupStartedAt = retrying && failedStep === "setup" && setup?.status === "running" ? setup.startedAt : undefined;
	return {
		provisionState: retrying ? "provisioning" : "failed",
		provisionSteps: CLOUD_STARTUP_STEPS.map((id, index): SessionProvisionStep => ({
			id,
			status: index < failedIndex ? "done" : index === failedIndex ? "running" : "pending",
			...(id === "setup" && setupStartedAt ? { startedAt: setupStartedAt } : {}),
		})),
		provisionError: failure.message,
		// Git's output and the repositories' state for a failed checkout, or a
		// step's output: shown as printed, under the message that names it.
		...(failure.detail ? { provisionErrorDetail: failure.detail } : {}),
	};
}

/** A Setup row's outcome and where its run started, for the Setup history rule. */
function setupAttempt(item: ConversationItem): { passed: boolean; failed: boolean; order: number } | undefined {
	if (item.kind !== "activity") return undefined;
	if (item.detail?.event === "workspace.setup") {
		const status = item.detail.setupStatus;
		return { passed: status === "succeeded", failed: status !== "succeeded", order: item.sequence };
	}
	const run = item.detail?.event === "workspace.script.run" ? item.detail.scriptRun : undefined;
	if (run?.phase !== "setup") return undefined;
	return { passed: run.status === "succeeded", failed: run.status === "failed" || run.status === "interrupted", order: run.firstSequence };
}

/**
 * The conversation without the Setup attempts that did not pass, as a local
 * start keeps none: while the start is failed the checklist reports the
 * failure, and once a retry passes only the Setup that passed stays. A failed
 * Setup with no startup failure reporting it, and no later pass, still shows.
 */
export function withoutFailedSetupAttempts(items: ConversationItem[], startFailed: boolean): ConversationItem[] {
	const lastPassed = Math.max(-1, ...items.map(setupAttempt).filter((attempt) => attempt?.passed).map((attempt) => attempt!.order));
	return items.filter((item) => {
		const attempt = setupAttempt(item);
		return !attempt?.failed || (!startFailed && attempt.order > lastPassed);
	});
}

/**
 * Who ended the session, from a chat.turn_interrupted's endedBy: the orchestrator,
 * the viewer, another person, or nobody known (absent, or a kind this desktop does
 * not know).
 */
export function sessionEndedBy(endedBy: unknown, viewerUserId: string | undefined): SessionEndedBy {
	if (!endedBy || typeof endedBy !== "object") return { kind: "unknown" };
	const { kind, userId, name } = endedBy as { kind?: unknown; userId?: unknown; name?: unknown };
	if (kind === "orchestrator") return { kind: "orchestrator" };
	if (kind === "automation") return { kind: "automation" };
	if (kind !== "user") return { kind: "unknown" };
	return personActor(userId, name, viewerUserId);
}

/**
 * Who stopped the turn, from a chat.turn_interrupted's stoppedBy: the viewer or
 * another person, or undefined when it names nobody this desktop can read (absent,
 * malformed, or a kind it does not know), which keeps the plain Stop line.
 */
export function turnStoppedBy(stoppedBy: unknown, viewerUserId: string | undefined): TurnStoppedBy | undefined {
	if (!stoppedBy || typeof stoppedBy !== "object") return undefined;
	const { kind, userId, name } = stoppedBy as { kind?: unknown; userId?: unknown; name?: unknown };
	if (kind !== "user" || typeof userId !== "string" || userId === "") return undefined;
	return personActor(userId, name, viewerUserId);
}

/** A person an event names: the viewer, or someone else with their trimmed name when given. */
function personActor(userId: unknown, name: unknown, viewerUserId: string | undefined): { kind: "you" } | { kind: "user"; name?: string } {
	if (viewerUserId && userId === viewerUserId) return { kind: "you" };
	const trimmed = typeof name === "string" ? name.trim() : "";
	return trimmed ? { kind: "user", name: trimmed } : { kind: "user" };
}

/**
 * The name to show on a prompt in a shared session: another participant's,
 * never the viewer's own, and nothing for a message no person sent.
 */
/**
 * The people and teams a message or steer named, as its event recorded them,
 * for drawing chips, and the aside it started (a dashed box with the aside icon).
 */
/** A message "Also send to agent" sent carries its thread: drawn as a card, not its text. */
function fromAsideItem(payload: EventPayload): Pick<ConversationMessage, "fromAside"> {
	const thread = fromAsideOf(payload as Record<string, unknown>);
	if (!thread) return {};
	return {
		fromAside: {
			asideId: thread.asideId,
			...(thread.quote ? { quote: thread.quote } : {}),
			...(thread.anchorExcerpt ? { anchorExcerpt: thread.anchorExcerpt } : {}),
			...(thread.requestText ? { requestText: thread.requestText } : {}),
			// A framed send says how many comments it covers; an older one doesn't.
			...(thread.commentCount !== undefined || thread.requestText !== undefined || thread.sinceSent ? { framed: true } : {}),
			...(thread.sinceSent ? { sinceSent: true, ...(thread.previouslySentAt ? { previouslySentAt: thread.previouslySentAt } : {}) } : {}),
			...(thread.commentCount !== undefined ? { commentCount: thread.commentCount } : {}),
			...(thread.omittedComments ? { omittedComments: thread.omittedComments } : {}),
			comments: thread.comments.map(({ authorName, text }) => ({ authorName, text })),
		},
	};
}

function mentionsOf(payload: EventPayload): { mentions?: ReturnType<typeof parseEventMentions>; asideId?: string } {
	const mentions = parseEventMentions(payload.mentions);
	const asideId = typeof payload.asideId === "string" && payload.asideId !== "" ? payload.asideId : undefined;
	return { ...(mentions.length > 0 ? { mentions } : {}), ...(asideId ? { asideId } : {}) };
}

function promptAuthorName(payload: EventPayload, viewerUserId: string | undefined): string | undefined {
	if (!viewerUserId || typeof payload.authorUserId !== "string" || payload.authorUserId === viewerUserId) return undefined;
	return typeof payload.authorName === "string" && payload.authorName.trim() !== "" ? payload.authorName.trim() : undefined;
}

/** A shared session's owner-set settings, as the composer's turn settings. */
export function fromSessionChatSettings(shared: CloudCpSessionChatSettings | undefined): CloudTurnSettings {
	return {
		...(shared?.model ? { model: shared.model } : {}),
		...(shared?.reasoningEffort ? { reasoningEffort: shared.reasoningEffort } : {}),
		...(shared?.fastMode ? { fastMode: true } : {}),
		...(shared?.approvalMode ? { approvalMode: shared.approvalMode } : {}),
		...(shared?.mode === "read-only" ? { executionMode: "plan" as const } : {}),
	};
}

/** The composer's turn settings, as the session's owner-set settings. */
export function toSessionChatSettings(settings: CloudTurnSettings): CloudCpSessionChatSettings {
	return {
		...(settings.model ? { model: settings.model } : {}),
		...(settings.reasoningEffort ? { reasoningEffort: settings.reasoningEffort } : {}),
		...(settings.fastMode ? { fastMode: true } : {}),
		...(settings.approvalMode ? { approvalMode: settings.approvalMode } : {}),
		...(settings.executionMode === "plan" ? { mode: "read-only" as const } : {}),
	};
}

// Preserve the legacy paired-context format for already-prepared deliveries.
const EXCERPT_PAIRED_TEXT_MAX = 16 * 1024;

function excerptContext(text: string): string {
	return text.length <= EXCERPT_PAIRED_TEXT_MAX ? text : `${text.slice(0, EXCERPT_PAIRED_TEXT_MAX)}\n[truncated]`;
}

/**
 * The quoted messages a Cloud message attaches, inlined for its agent as a
 * local Chat delivers them: the selection, then the turn it came from.
 */
export function cloudExcerptText(excerpts: readonly ChatDraftExcerptReference[], snapshot: Pick<ConversationSnapshot, "items">): string {
	const seenTurns = new Set<string>();
	return [...excerpts].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map((excerpt) => {
		if (excerpt.snapshot) return formatSnapshotExcerpt(excerpt, seenTurns);
		const source = snapshot.items.find((item) => item.kind === "message" && item.id === excerpt.messageId);
		const turnId = source?.kind === "message" ? source.turnId : undefined;
		const turnMessages = turnId ? snapshot.items.filter((item): item is ConversationMessage => item.kind === "message" && item.turnId === turnId) : [];
		const user = turnMessages.filter((item) => item.role === "user").map((item) => item.text).join("\n\n");
		const assistant = turnMessages.filter((item) => item.role === "assistant").map((item) => item.text).join("\n\n");
		const paired = user || assistant ? `\n---\nFull paired turn:\nUser:\n${excerptContext(user)}\nAssistant:\n${excerptContext(assistant)}` : "";
		return `\n\n${EXCERPT_PREAMBLE}\n\nSelected text:\n---\n${excerpt.text.trim()}${paired}\n---`;
	}).join("");
}

/**
 * A Cloud message's text for the agent, with, when it attaches quotes or
 * captures, how the transcript shows it: the message as typed beside its
 * quotes and captures. `text` is the typed message with the quotes and
 * captures inlined, so it contains the typed message; the control plane
 * refuses a display text that `text` does not contain (400), so a message
 * whose display text is not in its text goes as text alone.
 */
export function cloudMessageBody(text: string, display?: { text: string; content: ConversationContentSummary[] }): { text: string; displayText?: string; content?: ConversationContentSummary[] } {
	if (!display?.content.length || (display.text !== "" && !text.includes(display.text))) return { text };
	return { text, ...(display.text ? { displayText: display.text } : {}), content: display.content };
}

/** The quoted messages and file captures a Cloud message attaches, as the content blocks a local message keeps for them. */
export function cloudAnnotationContent(excerpts: readonly ChatDraftExcerptReference[] = [], fileReferences: readonly ChatFileReference[] = []): ConversationContentSummary[] {
	return [
		...excerpts.map((excerpt) => {
			// Only the display copy drops background context; agent text and retries
			// still use the complete frozen snapshot.
			let snapshot = excerpt.snapshot;
			if (snapshot) {
				const { turn: _turn, ...displaySnapshot } = snapshot;
				snapshot = displaySnapshot;
			}
			return {
				type: "excerpt", text: excerpt.text, comment: excerpt.comment, snapshot, annotationId: excerpt.id, annotationOrder: excerpt.order,
				sourceConversationId: excerpt.conversationId, sourceMessageId: excerpt.messageId, sourceRevision: excerpt.revision,
			};
		}),
		...fileReferences.map((reference) => ({ type: "file_reference", fileReference: reference, annotationId: reference.id, annotationOrder: reference.order })),
	].sort((a, b) => (a.annotationOrder ?? 0) - (b.annotationOrder ?? 0));
}

/** A message event's recorded content blocks: the quotes and captures its transcript shows. */
function eventContent(payload: EventPayload): ConversationContentSummary[] | undefined {
	if (!Array.isArray(payload.content)) return undefined;
	const content = payload.content.flatMap((value): ConversationContentSummary[] => {
		if (!value || typeof value !== "object") return [];
		const block = value as Record<string, unknown>;
		const number = (field: unknown) => (typeof field === "number" ? field : undefined);
		const text = (field: unknown) => (typeof field === "string" ? field : undefined);
		const snapshot = isExcerptSnapshot(block.snapshot) ? block.snapshot : undefined;
		if (block.type === "excerpt" && (typeof block.text === "string" || snapshot?.badgeOnly === true)) {
			return [{
				type: "excerpt", text: text(block.text) ?? "", comment: text(block.comment), annotationId: text(block.annotationId), annotationOrder: number(block.annotationOrder),
				sourceConversationId: text(block.sourceConversationId), sourceMessageId: text(block.sourceMessageId), sourceRevision: number(block.sourceRevision), snapshot,
			}];
		}
		const reference = block.fileReference;
		if (block.type === "file_reference" && reference && typeof reference === "object" && typeof (reference as ChatFileReference).path === "string") {
			return [{ type: "file_reference", fileReference: reference as ChatFileReference, annotationId: text(block.annotationId), annotationOrder: number(block.annotationOrder) }];
		}
		return [];
	});
	return content.length > 0 ? content : undefined;
}

/**
 * Whether the items show any of the conversation: a message, or a step of one
 * of its turns. Session and pull request updates, comments between people and
 * an edit whose message is not loaded show none of it.
 */
export function showsConversation(items: readonly ConversationItem[]): boolean {
	return items.some((item) => item.kind === "message" || item.turnId !== undefined);
}

/**
 * The chat of a Cloud session from its events. `partial`: the events are the
 * newest part of the history (older pages load on demand), so the first of
 * them is not the session's first.
 */
/**
 * Puts the control plane's hold of a turn at its agent's own usage limit on that
 * turn: its reset, whether it runs again on its own, and why it could not. Only a
 * held turn is offered Resume and auto-resume (the chat's limit strip); a usage
 * limit the control plane does not hold shows as a failure only. A reset that
 * belongs to an account the session left is not shown, so the strip offers Resume.
 */
function cloudHeldUsageLimit(
	session: WorkspaceSession,
	turns: ReadonlyMap<string, ConversationTurn>,
	humanMessages: ReadonlyMap<string, ConversationMessage>,
): ConversationTurn | undefined {
	const hold = session.cloud?.agentUsageLimit;
	const turn = hold ? turns.get(hold.turnId) : undefined;
	if (!hold || turn?.state !== "failed") return undefined;
	turn.usageLimit = {
		autoResume: hold.autoResume && !hold.accountChanged,
		...(hold.resetsAt && !hold.accountChanged ? { resetsAt: hold.resetsAt } : {}),
		...(hold.resumeError ? { resumeError: hold.resumeError } : {}),
	};
	// The control plane runs the same turn again, its prompt as it was.
	turn.providerTurnId = turn.id;
	if (humanMessages.has(turn.id)) turn.hasHumanPrompt = true;
	else turn.hasEventPrompt = true;
	return turn;
}

/**
 * Marks the chat's latest turn refused for its login when it failed while the
 * agent has no working Cloud connection, so the chat offers the login once and
 * holds new messages until it takes, as a local chat does. The control plane
 * reports a refused login only as the agent's error text, and the connection
 * it invalidates on that refusal is what says the login is the cause.
 */
export function withCloudLoginRefusal(snapshot: ConversationSnapshot, agentSignedOut: boolean): ConversationSnapshot {
	if (!agentSignedOut) return snapshot;
	const latest = snapshot.turns.findLast((turn) => !turn.rolledBack && turn.state !== "queued" && turn.state !== "cancelled");
	if (latest?.state !== "failed" || latest.failureCode || latest.usageLimit) return snapshot;
	return { ...snapshot, turns: snapshot.turns.map((turn) => turn === latest ? { ...turn, failureCode: "auth_required" } : turn) };
}

/**
 * Records on a turn the artifacts its agent created or edited, from the
 * session's artifact.changed events the agent's own sync appended, as local
 * Chat's turn.artifacts: they become the turn's artifact cards.
 */
function addTurnArtifacts(turn: ConversationTurn, payload: unknown) {
	const change = payload as { agent?: unknown; changed?: unknown; added?: unknown };
	if (change.agent !== true || !Array.isArray(change.changed)) return;
	const added = new Set(Array.isArray(change.added) ? change.added.filter((path): path is string => typeof path === "string") : []);
	const artifacts = turn.artifacts ?? [];
	for (const path of change.changed) {
		if (typeof path !== "string" || path === "") continue;
		const status = added.has(path) ? "added" : "modified";
		const known = artifacts.find((artifact) => artifact.path === path);
		if (!known) artifacts.push({ path, status });
	}
	if (artifacts.length > 0) turn.artifacts = artifacts;
}

/** A question the agent asked in its turn, as the user_input activity local Chat answers in its dock. */
export function cloudInputActivity(event: CloudCpClientEvent, turnID: string | undefined): ConversationActivity | undefined {
	const payload = eventPayload(event) as Record<string, unknown>;
	const requestId = typeof payload.requestId === "string" ? payload.requestId : undefined;
	const mode = payload.mode === "url" ? "url" : payload.mode === "form" ? "form" : undefined;
	if (!requestId || !mode) return undefined;
	const message = typeof payload.message === "string" ? payload.message : undefined;
	const schema = mode === "form" && payload.schema && typeof payload.schema === "object" ? payload.schema as Record<string, unknown> : undefined;
	if (mode === "form" && !schema) return undefined;
	return {
		kind: "activity", id: `cloud-input-${requestId}`, turnId: turnID, sequence: event.sequence, revision: 1,
		activityKind: "user_input", status: "pending", summary: message || "Agent question", requestId,
		detail: { inputMode: mode, message, ...(schema ? { schema } : {}), ...(mode === "url" && typeof payload.url === "string" ? { url: payload.url } : {}) },
		createdAt: event.createdAt,
	} as ConversationActivity;
}

function settledCloudActivityStatus(status: unknown): ConversationActivity["status"] {
	return status === "completed" || status === "failed" || status === "cancelled" ? status : "running";
}

const TURN_OUTCOME_EVENTS = new Set(["chat.turn_completed", "chat.turn_interrupted", "chat.turn_aborted"]);
const CHAT_BRANCH_ACTIVATED_EVENT = "chat.branch_activated";
const CHAT_COMPACTED_EVENT = "chat.compacted";

/** A Cloud chat's conversation branches (getChatBranches), and whether its answered messages can be edited and run again. */
export interface CloudChatBranchView {
	hiddenTurnIds: ReadonlySet<string>;
	branchPoints: ConversationBranchPoint[];
	activeBranchId: string;
}

export function toSnapshot(session: WorkspaceSession, events: CloudCpClientEvent[], viewerUserId?: string, { partial = false, branches, editable = false }: { partial?: boolean; branches?: CloudChatBranchView; editable?: boolean } = {}): ConversationSnapshot {
	const turns = new Map<string, ConversationTurn>();
	const turnEnds = new Map<string, number>();
	const assistant = new Map<string, ConversationMessage>();
	const approvals = new Map<string, ConversationActivity>();
	const inputs = new Map<string, ConversationActivity>();
	const retries = new Map<ConversationActivity, number>();
	// The last event that updated an answer or a step: its timeline sequence stays where it began.
	const lastUpdated = new WeakMap<ConversationItem, number>();
	// The latest turn that ran: agent artifact changes belong to it, also
	// those that sync just after it ends (the worker never holds a turn's end
	// for its artifact sync), until the next turn starts. A page of history
	// that begins inside a turn knows it only by that turn's output.
	let liveTurn: string | undefined;
	let lastOutputTurn: string | undefined;
	const activities = new Map<string, ConversationActivity>();
	const turnPatches = new Map<string, (DiffFile & { patch: string })[]>();
	const steerableTurns = new Set<string>();
	const items: ConversationItem[] = [];
	// A person's message by its turn, for an edit made while it was queued.
	const humanMessages = new Map<string, ConversationMessage>();
	// Which turns' prompts and starts are loaded, to tell a turn that ended
	// before the agent started on it from one that ran.
	const promptedTurns = new Set<string>();
	const startedTurns = new Set<string>();
	const turnStartSequences = new Map<string, number>();
	// Which turns an agent has taken: the worker reports a turn's capabilities
	// once its agent opened the turn, before the agent's first output. A worker
	// can take a turn while it still checks out the project, so a start alone is
	// not the agent working. capabilityTurns tells a worker that reports them
	// from an older one that never does.
	const agentTurns = new Set<string>();
	const capabilityTurns = new Set<string>();
	// Which worker (its epoch) took each turn, and the workers whose agent has
	// opened a turn: a later turn on such a worker finds the project set up
	// and the agent running, so it is the agent's from its start, as before.
	// Only a worker's first turn (a new session, a restore, a wake) waits.
	const turnEpochs = new Map<string, number>();
	const agentEpochs = new Set<number>();
	let currentEpoch: number | undefined;
	// Queued messages the person deleted (turn_interrupted of reason deleted).
	const withdrawnTurns = new Set<string>();
	let usage: ConversationUsage | undefined;
	// Live Setup and Cleanup logs. A run with step events replaces the older
	// one-line workspace.setup summary the worker still sends after it; workers
	// that predate step events keep that summary row.
	const scriptRuns = new Map(groupScriptRuns(events, { sessionEnded: cloudSessionScriptsEnded(session.cloud) }).map((run) => [run.runId, run]));
	const placedRuns = new Set<string>();
	const unclaimedSetupRuns = [...scriptRuns.values()].filter((run) => run.phase === "setup");
	// The session's first prompt is recorded before its Setup runs, so the turn
	// it opens is anchored ahead of Setup and Setup would read after the reply.
	// A Setup that ran before any turn started sits just above that prompt.
	// Without the session's start loaded, the first prompt here is not its first.
	const firstTurnStart = events.find((event) => event.type === "chat.turn_started")?.sequence ?? Infinity;
	// A turn whose prompt is above the loaded events began before every prompt
	// here (a prompt queued while it ran sits inside it, ahead of its later
	// events): it sorts before them, in the order of its first loaded event.
	const windowStart = events[0]?.sequence ?? 0;
	const windowSpan = (events.at(-1)?.sequence ?? 0) - windowStart + 2;
	const firstPrompt = partial ? undefined : events.find((event) => event.type === "chat.user_message")?.sequence;
	const runSequence = (run: ScriptRun) =>
		run.phase === "setup" && firstPrompt !== undefined && firstPrompt < run.firstSequence && run.firstSequence < firstTurnStart
			? firstPrompt - 0.5 : run.firstSequence;
	// A steer's aside is anchored on the event its request returned
	// (chat.turn_steer_requested); its chat.turn_steered finds it by clientMessageId.
	const steerAsides = new Map<string, string>();
	for (const event of events) {
		if (event.type !== "chat.turn_steer_requested") continue;
		const asideId = asideIdOf(event);
		const key = eventPayload(event).clientMessageId;
		if (asideId && typeof key === "string" && key !== "") steerAsides.set(key, asideId);
	}
	let compactedAt: string | undefined;
	const hiddenRetrySources = new Set<string>();
	for (const event of events) {
		// Comments are between people: they show in the comment pane, never in the conversation.
		if (event.type === ASIDE_REPLY_EVENT || ASIDE_STATE_EVENTS.has(event.type)) continue;
		// A branch not shown leaves the conversation, as a local chat's does. A retry there still
		// used up its failed turn's one retry, which the control plane would answer with it again.
		if (branches?.hiddenTurnIds.size && branches.hiddenTurnIds.has(eventTurnID(event) ?? "")) {
			const retryOf = event.type === "chat.user_message" ? eventPayload(event).retryOfTurnId : undefined;
			if (typeof retryOf === "string") hiddenRetrySources.add(retryOf);
			continue;
		}
		if (event.type === CHAT_BRANCH_ACTIVATED_EVENT) continue;
		if (event.type === CHAT_COMPACTED_EVENT) {
			compactedAt = event.createdAt;
			items.push({
				kind: "activity", id: `cloud-compaction-${event.sequence}`, sequence: event.sequence, revision: 1,
				activityKind: "system", status: "completed", summary: "Compacted: the agent restarts from a summary",
				detail: { event: "compaction", restartsFromSummary: true }, createdAt: event.createdAt,
			});
			continue;
		}
		if (event.type === "chat.user_message_edited") {
			// The edit of a message still queued: it reads as edited, in place,
			// and starts nothing of its own. One whose message is not loaded has
			// it rewritten already when that page loads.
			const edited = humanMessages.get(eventTurnID(event) ?? "");
			const text = eventPayload(event).text;
			if (edited && typeof text === "string") {
				const attachments = eventAttachments(event);
				edited.text = text;
				delete edited.content;
				// An edited thread send (an older app could edit one) is its new text,
				// not the thread its card showed.
				delete edited.fromAside;
				delete edited.continuation;
				if (attachments.length > 0) edited.cloudAttachments = attachments;
				else delete edited.cloudAttachments;
				edited.revision += 1;
			}
			continue;
		}
		const turnID = eventTurnID(event);
		// A turn ends at its own outcome; a late event naming it (a steer that failed after it) does not move that.
		if (turnID && (TURN_OUTCOME_EVENTS.has(event.type) || !turnEnds.has(turnID))) turnEnds.set(turnID, event.sequence);
		if (turnID && !turns.has(turnID)) {
			// A turn starts with its prompt. One whose first event here is any
			// other began before the loaded events (a page starts inside the
			// turn a later prompt queued in, or inside a very long one): it had
			// started.
			const startedEarlier = partial && event.type !== "chat.user_message" && event.type !== "chat.turn_started";
			const promptAbove = partial && event.type !== "chat.user_message";
			turns.set(turnID, {
				// Keyed by the turn alone: as older pages load, a turn first seen
				// partway gains its prompt, and the reader's view stays on it.
				groupKey: `turn:${turnID}`,
				...(startedEarlier
					? { id: turnID, state: "running", requestedAt: event.createdAt, startedAt: event.createdAt }
					: { id: turnID, state: "queued", requestedAt: event.createdAt }),
				...(promptAbove ? { anchorSequence: windowStart - 1 + (event.sequence - windowStart + 1) / windowSpan } : {}),
			});
			// Its start is above the loaded events, and so is whatever its agent did.
			if (startedEarlier) agentTurns.add(turnID);
		}
		if (turnID && event.type === "chat.user_message") {
			promptedTurns.add(turnID);
			const retryOf = eventPayload(event).retryOfTurnId;
			if (typeof retryOf === "string") turns.get(turnID)!.retryOfTurnId = retryOf;
			if (eventPayload(event).origin !== "automation") turns.get(turnID)!.hasHumanPrompt = true;
			else if (!eventPayload(event).agentWake) turns.get(turnID)!.hasEventPrompt = true;
		}
		if (event.type === "worker.connected" || event.type === "worker.ready") {
			const epoch = eventPayload(event).epoch;
			if (typeof epoch === "number") currentEpoch = epoch;
		}
		if (event.type === CLOUD_ARTIFACT_CHANGED_EVENT) {
			const owner = liveTurn ?? lastOutputTurn;
			const turn = owner ? turns.get(owner) : undefined;
			if (turn && turn.state !== "queued") addTurnArtifacts(turn, eventPayload(event));
			continue;
		}
		if (turnID && (event.type === "chat.assistant_delta" || event.type === "chat.activity")) lastOutputTurn = turnID;
		if (turnID && event.type === "chat.turn_started") {
			liveTurn = turnID;
			const turn = turns.get(turnID)!;
			turn.state = "running";
			turn.startedAt = event.createdAt;
			turnStartSequences.set(turnID, event.sequence);
			delete turn.usageLimit;
			startedTurns.add(turnID);
			// A worker took it: the agent was given the message, so a failure is
			// one a retry may send again (retryTurn refuses any other).
			turn.providerTurnId = turnID;
			// A new attempt (a retry, a new worker) waits for its own agent.
			agentTurns.delete(turnID);
			const epoch = eventPayload(event).workerEpoch;
			if (typeof epoch === "number") {
				turnEpochs.set(turnID, epoch);
				// The worker that took a turn is connected, unless a newer one
				// connected since: a page that begins after the connection still
				// knows the current worker.
				if (currentEpoch === undefined || epoch > currentEpoch) currentEpoch = epoch;
			} else turnEpochs.delete(turnID);
		}
		if (turnID && event.type === "chat.turn_capabilities") {
			agentTurns.add(turnID);
			const epoch = turnEpochs.get(turnID);
			if (epoch !== undefined) agentEpochs.add(epoch);
			capabilityTurns.add(turnID);
			if (eventPayload(event).steering === true) steerableTurns.add(turnID);
		}
		if (turnID && (event.type === "chat.assistant_delta" || event.type === "chat.activity" || event.type === "chat.approval_requested")) {
			agentTurns.add(turnID);
			const epoch = turnEpochs.get(turnID);
			if (epoch !== undefined) agentEpochs.add(epoch);
		}
		if (turnID && (event.type === "chat.turn_completed" || event.type === "chat.turn_interrupted" || event.type === "chat.turn_aborted")) {
			const turn = turns.get(turnID)!;
			// Not running any more, but whether it completed, failed or was stopped is still to be read.
			if (eventPayload(event).synthetic === true) {
				if (turn.state === "running" || turn.state === "queued") turn.state = "recovered";
				continue;
			}
			turn.state = event.type === "chat.turn_completed" ? "completed" : event.type === "chat.turn_interrupted" ? "interrupted" : "failed";
			turn.completedAt = event.createdAt;
			// The session ended under the turn: nobody stopped it. A control plane
			// that predates reasons sends none, which keeps reading as a Stop.
			if (event.type === "chat.turn_interrupted" && eventPayload(event).reason === "session_ended") {
				turn.sessionEnded = sessionEndedBy(eventPayload(event).endedBy, viewerUserId);
			} else {
				delete turn.sessionEnded;
			}
			// A person's Stop carries no reason; the control plane names who stopped
			// it, so a teammate's Stop does not read as the viewer's own.
			const stoppedBy = event.type === "chat.turn_interrupted" && eventPayload(event).reason === undefined
				? turnStoppedBy(eventPayload(event).stoppedBy, viewerUserId) : undefined;
			if (stoppedBy) turn.stoppedBy = stoppedBy;
			else delete turn.stoppedBy;
			const error = eventPayload(event).error;
			turn.errorMessage = typeof error === "string" ? error : undefined;
			// The cloud sends a quota refusal as its raw failure and never marks it,
			// so the turn is marked here: it then reads as a usage limit, with the
			// provider's sentence instead of the transport dump.
			const limit = turn.state === "failed" && turn.errorMessage ? usageLimitSentence(turn.errorMessage) : undefined;
			// A control plane that holds the turn at its agent's limit marks it, with the reset it read.
			const markedLimit = event.type === "chat.turn_aborted" && eventPayload(event).reason === "usage_limit";
			const resetsAt = markedLimit ? eventPayload(event).resetsAt : undefined;
			if (limit || markedLimit) {
				if (limit) turn.errorMessage = limit;
				turn.usageLimit = { autoResume: false, ...(typeof resetsAt === "string" ? { resetsAt } : {}) };
			} else if (turn.state === "failed" && turn.errorMessage) {
				// Any other failed ACP prompt shows the agent's own words, never the
				// worker's JSON-RPC envelope or the adapter's stderr.
				turn.errorMessage = cloudTurnFailureMessage(turn.errorMessage) || undefined;
			}
			// No agent started on it: its prompt is loaded with no start after it
			// (a turn starts after its prompt), or it ended at attempt 0, never
			// claimed, which holds on a page without its prompt too.
			// The control plane marks a message it did not run (reason
			// author_cannot_write), which holds on a page holding only its end.
			const notRun = event.type === "chat.turn_aborted" && eventPayload(event).reason === "author_cannot_write";
			const neverStarted = notRun || (!startedTurns.has(turnID) && (promptedTurns.has(turnID) || eventPayload(event).attempt === 0));
			if (event.type === "chat.turn_interrupted" && (eventPayload(event).reason === "deleted" || eventPayload(event).reason === "steered")) {
				// Deleted: the person took the queued message back. Steered: it
				// went into the running turn instead, where its chat.turn_steered
				// row shows it.
				// The person took the queued message back: it leaves the
				// conversation, as a local chat drops a queued message deleted from
				// its dock. Any other ending (a switch to the terminal, an older
				// event, a reason this desktop does not know) keeps the person's
				// text, shown interrupted as local shows a queue its Stop ended.
				turn.state = "cancelled";
				delete turn.startedAt;
				withdrawnTurns.add(turnID);
			} else if (neverStarted) {
				// Ended before it ran: it did no work to time (a page without its
				// prompt took its first event for its start).
				delete turn.startedAt;
				if (event.type === "chat.turn_aborted") {
					// Refused when its turn came: not run, with the reason, rather than
					// a run that failed.
					turn.notRun = true;
					if (turn.errorMessage) {
						const reason = turn.errorMessage.replace(/^Not run:\s*/i, "");
						turn.errorMessage = reason.charAt(0).toUpperCase() + reason.slice(1);
					}
				}
			}
		}
		if (event.type === "chat.approval_requested") {
			const payload = eventPayload(event);
			const requestId = typeof payload.requestId === "string" ? payload.requestId : undefined;
			const summary = typeof payload.summary === "string" ? payload.summary : "Permission required";
			const decisions = Array.isArray(payload.decisions) ? payload.decisions.filter((value): value is { id: string; label: string; kind?: "allow_once" | "allow_always" | "reject_once" | "reject_always" } =>
				Boolean(value && typeof value === "object" && typeof value.id === "string" && typeof value.label === "string")) : [];
			if (requestId) {
				const activity: ConversationActivity = {
					kind: "activity", id: `cloud-approval-${requestId}`, turnId: turnID, sequence: event.sequence,
					revision: 1, activityKind: "approval", status: "pending", summary, requestId,
					decisions, detail: {
						method: "ACP session/request_permission",
						toolKind: typeof payload.toolKind === "string" ? payload.toolKind : undefined,
						subjectKind: APPROVAL_SUBJECT_KINDS.find((kind) => kind === payload.subjectKind),
					},
					createdAt: event.createdAt,
				};
				approvals.set(requestId, activity);
				items.push(activity);
			}
			continue;
		}
		if (event.type === "chat.approval_decided") {
			const payload = eventPayload(event);
			const requestId = typeof payload.requestId === "string" ? payload.requestId : "";
			const activity = approvals.get(requestId);
			if (activity) {
				activity.status = "completed";
				activity.revision += 1;
				activity.detail = { ...activity.detail, decision: typeof payload.decision === "string" ? payload.decision : undefined };
			}
			continue;
		}
		if (event.type === "chat.input_requested") {
			const activity = cloudInputActivity(event, turnID);
			if (activity && !inputs.has(activity.requestId!)) {
				inputs.set(activity.requestId!, activity);
				items.push(activity);
			}
			continue;
		}
		if (event.type === "chat.input_resolved") {
			const payload = eventPayload(event);
			const activity = inputs.get(typeof payload.requestId === "string" ? payload.requestId : "");
			const answered = (payload as { action?: unknown }).action;
			const action = answered === "accept" || answered === "decline" || answered === "cancel" ? answered : undefined;
			if (activity && action) {
				const content = (payload as { content?: unknown }).content;
				activity.status = "resolved";
				activity.inputResponse = action === "accept" && content && typeof content === "object" && !Array.isArray(content)
					? { action, content: content as Record<string, unknown> }
					: { action };
				activity.revision += 1;
			}
			continue;
		}
		if (event.type === "chat.activity") {
			// What a V2 orchestrator told the user, where the chat changed between V1 and V2, and a subagent's start: none needs a turn.
			const value = (eventPayload(event).activity ?? {}) as { id?: unknown; kind?: unknown; summary?: unknown; detail?: { event?: unknown; orchestratorMessage?: unknown; action?: unknown; subagent?: unknown } };
			const started = value.kind === "ao_action" && value.detail?.action === "session.spawned" && value.detail.subagent === true;
			const told = value.kind === "system" && value.detail?.event === "orchestrator_message" ? cloudOrchestratorMessage(value.detail.orchestratorMessage) : undefined;
			const switched = value.kind === "system" && (value.detail?.event === "orchestrator.v1" || value.detail?.event === "orchestrator.v2") ? value.detail.event : undefined;
			if ((told || switched || started) && typeof value.id === "string") {
				const key = `${turnID ?? "session"}:${value.id}`;
				if (activities.has(key)) continue;
				const activity: ConversationActivity = {
					kind: "activity", id: `cloud-activity-${key}`, ...(turnID ? { turnId: turnID } : {}), sequence: event.sequence, revision: 1,
					activityKind: started ? "ao_action" : "system", status: "completed", summary: told?.text ?? (typeof value.summary === "string" ? value.summary : ""),
					detail: told ? { event: "orchestrator_message", orchestratorMessage: told } : started ? value.detail as ConversationActivity["detail"] : { event: switched }, createdAt: event.createdAt,
				};
				activities.set(key, activity);
				items.push(activity);
				continue;
			}
		}
		if (turnID && event.type === "chat.activity") {
			const raw = eventPayload(event).activity;
			if (!raw || typeof raw !== "object") continue;
			const value = raw as Record<string, unknown>;
			if (typeof value.id !== "string" || typeof value.kind !== "string") continue;
			const detail = value.detail && typeof value.detail === "object" ? value.detail as Record<string, unknown> : {};
			// The worker re-sends the whole plan as it changes; the turn keeps the newest.
			if (value.kind === "turn_plan") {
				const plan = cloudPlan(detail);
				if (plan) turns.get(turnID)!.plan = plan;
				continue;
			}
			if (value.kind === "usage") {
				usage = cloudUsage(detail) ?? usage;
				continue;
			}
			if (value.kind === "turn_diff") {
				if (typeof detail.diff === "string") {
					const files = cloudTurnDiff(detail.diff);
					turns.get(turnID)!.diff = { files, truncated: detail.truncated === true };
					turnPatches.set(turnID, files);
				}
				continue;
			}
			if (value.kind === "system" && detail.event === "provider.failure" && typeof value.summary === "string") {
				const key = `${turnID}:${value.id}`;
				const previous = activities.get(key);
				if (previous) {
					previous.summary = value.summary;
					previous.detail = { event: "provider.failure", text: typeof detail.text === "string" ? detail.text : undefined };
					previous.status = value.status === "completed" ? "completed" : "running";
					previous.revision++;
					retries.set(previous, event.sequence);
					continue;
				}
				const activity: ConversationActivity = {
					kind: "activity", id: `cloud-activity-${key}`, turnId: turnID, sequence: event.sequence, revision: 1,
					activityKind: "system", status: value.status === "completed" ? "completed" : "running", summary: value.summary,
					detail: { event: "provider.failure", text: typeof detail.text === "string" ? detail.text : undefined }, createdAt: event.createdAt,
				};
				activities.set(key, activity);
				retries.set(activity, event.sequence);
				items.push(activity);
				continue;
			}
			// The worker's one turn notice: the approval mode it ran in place of
			// one the turn's model does not offer. Only its words are kept, so a
			// worker row can never name a page or artifact this desktop would open.
			// A page the agent rendered (ao render, html_render) is the one
			// exception: the control plane records it, and it is framed only when
			// it names a render of this session, which the control plane serves.
			if (value.kind === "system") {
				const key = `${turnID}:${value.id}`;
				if (activities.has(key)) continue;
				const render = session.cloud?.orgId ? readCloudRenderRef(detail as ConversationActivity["detail"], session.cloud.orgId, session.id) : undefined;
				if (render) {
					const activity: ConversationActivity = {
						kind: "activity", id: `cloud-activity-${key}`, turnId: turnID, sequence: event.sequence, revision: 1,
						activityKind: "system", status: "completed", summary: render.title,
						detail: { event: "render", render }, createdAt: event.createdAt,
					};
					activities.set(key, activity);
					items.push(activity);
					continue;
				}
				if (detail.event !== "approval_mode.substituted" || typeof value.summary !== "string") continue;
				const activity: ConversationActivity = {
					kind: "activity", id: `cloud-activity-${key}`, turnId: turnID, sequence: event.sequence, revision: 1,
					activityKind: "system", status: "completed", summary: value.summary,
					detail: { event: "approval_mode.substituted" }, createdAt: event.createdAt,
				};
				activities.set(key, activity);
				items.push(activity);
				continue;
			}
			if (!["command", "file_change", "reasoning", "plan", "mcp_tool", "error"].includes(value.kind)) continue;
			const key = `${turnID}:${value.id}`;
			const previous = activities.get(key);
			if (previous) {
				previous.status = settledCloudActivityStatus(value.status);
				previous.summary = typeof value.summary === "string" ? value.summary : previous.summary;
				previous.detail = { ...previous.detail, ...detail };
				if (typeof detail.textDelta === "string") previous.detail.text = (previous.detail.text ?? "") + detail.textDelta;
				if (typeof detail.outputDelta === "string") {
					previous.detail.output = (previous.detail.output ?? "") + detail.outputDelta;
					previous.detail.outputSource = "stream";
					previous.detail.outputMayBePartial = true;
				}
				previous.revision++;
				lastUpdated.set(previous, event.sequence);
			} else {
				const activity: ConversationActivity = {
					kind: "activity", id: `cloud-activity-${key}`, turnId: turnID, sequence: event.sequence,
					// The provider's own item id, which a subagent's steps name as their parent.
					providerItemId: value.id,
					revision: 1, activityKind: value.kind as ConversationActivity["activityKind"],
					status: settledCloudActivityStatus(value.status),
					summary: typeof value.summary === "string" ? value.summary : value.kind,
					detail: { ...detail, text: typeof detail.textDelta === "string" ? detail.textDelta : undefined,
						output: typeof detail.outputDelta === "string" ? detail.outputDelta : typeof detail.output === "string" ? detail.output : undefined },
					createdAt: event.createdAt,
				};
				activities.set(key, activity);
				items.push(activity);
			}
			continue;
		}
		if (event.type === SCRIPT_STEP_EVENT) {
			const runId = parseScriptStepPayload(event.payload)?.runId;
			const run = runId ? scriptRuns.get(runId) : undefined;
			if (run && !placedRuns.has(run.runId)) {
				placedRuns.add(run.runId);
				const activity: ConversationActivity = { ...scriptRunActivity(run, event.createdAt), sequence: runSequence(run) };
				// Moved above the first prompt: insert it there too, so it leads a
				// prompt with no turn id (both then share one turn-less timeline
				// group, kept in item order) as well as one with a turn id.
				const before = activity.sequence < run.firstSequence ? items.findIndex((item) => item.sequence > activity.sequence) : -1;
				if (before >= 0) items.splice(before, 0, activity);
				else items.push(activity);
			}
			continue;
		}
		if (event.type === "session.model_unavailable") {
			const activity = modelUnavailableActivity(event, session.provider);
			if (activity) items.push(activity);
			continue;
		}
		if (event.type === "chat.agent_switched") {
			const activity = agentSwitchedActivity(event);
			if (!activity) continue;
			// A message sent while the switch ran was held for the new agent, which
			// answers it: the line goes above it, where a local switch (done before
			// the message is sent) draws it.
			const held = items.findIndex((item) => item.kind === "message" && item.role === "user" &&
				item.turnId !== undefined && turns.get(item.turnId)?.state === "queued");
			if (held >= 0) {
				activity.sequence = items[held].sequence - 0.5;
				items.splice(held, 0, activity);
			} else {
				items.push(activity);
			}
			continue;
		}
		if (event.type === "workspace.setup") {
			// The newest setup run that began before this summary is the run it summarizes.
			let covering = -1;
			for (let index = 0; index < unclaimedSetupRuns.length; index++) {
				if (unclaimedSetupRuns[index].firstSequence < event.sequence) covering = index;
			}
			if (covering >= 0) {
				unclaimedSetupRuns.splice(covering, 1);
				continue;
			}
			items.push(projectSetupActivity(event));
			continue;
		}
		const text = eventText(event);
		// A message of only files has no text.
		const attachments = event.type === "chat.user_message" || event.type === "chat.turn_steered" ? eventAttachments(event) : [];
		if (!text && attachments.length === 0) continue;
		if (event.type === "chat.user_message") {
			const payload = eventPayload(event);
			const automation = payload.origin === "automation";
			// A person's message with quotes or file captures reads as they typed it,
			// with the captures beside it; the agent got them inlined.
			const content = automation ? undefined : eventContent(payload);
			const senderSessionId = automation && typeof payload.senderSessionId === "string" ? payload.senderSessionId : undefined;
			const senderProjectId = automation && typeof payload.senderProjectId === "string" ? payload.senderProjectId : undefined;
			const senderDisplayName = automation && typeof payload.senderDisplayName === "string" ? payload.senderDisplayName : undefined;
			// A pull request event (failing CI, a review, merge conflicts) draws as that event.
			const pullRequestEvent = automation ? cloudPullRequestAutomation(payload.automation) : undefined;
			const message: ConversationMessage = {
				kind: "message", id: `cloud-event-${event.sequence}`, sequence: event.sequence, revision: 1,
				turnId: turnID, role: "user", origin: automation ? "automation" : "human",
				authorName: automation ? undefined : promptAuthorName(payload, viewerUserId),
				// An empty typed text is not recorded, so a message with captures and
				// no display text was only the captures, and one with neither only its files.
				text: automation && typeof payload.displayText === "string" ? payload.displayText
					: content ? (typeof payload.displayText === "string" ? payload.displayText : "") : text ?? "",
				...(content ? { content } : {}),
				senderLabel: automation && typeof payload.senderLabel === "string" ? payload.senderLabel : undefined,
				senderSessionId, senderProjectId, senderDisplayName,
				// The note that asks a new orchestrator to open its chat is known by this.
				...(automation && typeof payload.clientMessageId === "string" ? { clientMessageId: payload.clientMessageId } : {}),
				...(automation ? {} : mentionsOf(payload)),
				...(automation ? {} : fromAsideItem(payload)),
				...(pullRequestEvent ? { pullRequestEvent } : {}),
				...(attachments.length > 0 ? { cloudAttachments: attachments } : {}),
				...(payload.continuation === true ? { continuation: true } : {}),
				// The control plane edits and runs again a person's own typed text.
				...(editable && !automation && !content && fromAsideItem(payload).fromAside === undefined && payload.authorUserId === viewerUserId ? { editAvailable: true } : {}),
				streaming: false, delivery: "accepted", createdAt: event.createdAt,
			};
			items.push(message);
			if (!automation && turnID) humanMessages.set(turnID, message);
			continue;
		}
		if (!text && attachments.length === 0) continue;
		// A queued message being steered stays in the queue, marked steering
		// (cloudSteeringQueuedTurns); its failure is the row's reason.
		if (event.type === "chat.turn_steer_requested" || event.type === "chat.turn_steer_failed") continue;
		if (event.type === "chat.turn_steered") {
			const payload = eventPayload(event);
			const clientMessageID = payload.clientMessageId;
			const steerMentions = mentionsOf(payload);
			// A steer of only files names them in its text, for a client that shows text alone.
			const steerText = attachments.length > 0 && payload.displayText === "" ? "" : text ?? "";
			const steerAside = steerMentions.asideId ?? (typeof clientMessageID === "string" ? steerAsides.get(clientMessageID) : undefined);
			items.push({
				kind: "activity", id: `cloud-steer-${event.sequence}`, turnId: turnID, sequence: event.sequence,
				revision: 1, activityKind: "system", status: "completed", summary: `Steered: ${text ?? ""}`,
				detail: {
					event: "steer", text: steerText, ...(attachments.length > 0 ? { cloudAttachments: attachments } : {}), ...steerOrigin(payload), clientMessageId: typeof clientMessageID === "string" ? clientMessageID : undefined,
					// Deleted while the agent was taking it: it got the message anyway.
					...(payload.deleteRequested === true ? { deliveredBeforeDelete: true } : {}),
					...steerMentions, ...(steerAside ? { asideId: steerAside } : {}),
				},
				createdAt: event.createdAt,
			});
			continue;
		}
		if (!text || event.type !== "chat.assistant_delta") continue;
		// Older Cloud workers persisted this Codex CLI status as assistant text.
		if (session.provider === "codex" && text.trim() === "Reading additional input from stdin...") continue;
		const itemID = eventPayload(event).itemId;
		const assistantKey = `${turnID ?? `event-${event.sequence}`}:${typeof itemID === "string" ? itemID : "reply"}`;
		const previous = assistant.get(assistantKey);
		if (previous) {
			previous.text += text;
			previous.revision += 1;
			lastUpdated.set(previous, event.sequence);
			continue;
		}
		const message: ConversationMessage = {
			kind: "message", id: `cloud-assistant-${assistantKey}`, turnId: turnID, sequence: event.sequence,
			revision: 1, role: "assistant", origin: "provider", text, streaming: true, createdAt: event.createdAt,
		};
		assistant.set(assistantKey, message);
		items.push(message);
	}
	for (const activity of activities.values()) {
		if (activity.activityKind !== "file_change" || !activity.turnId || !Array.isArray(activity.detail?.files)) continue;
		const files = activity.detail.files;
		if (!files.every((file): file is FileChangeFile => typeof file === "object" && file !== null && "path" in file)) continue;
		const patches = turnPatches.get(activity.turnId) ?? [];
		activity.detail.files = files.map((file) => {
			const match = patches.find((patch) => patch.path === file.path);
			return match ? { ...file, patch: file.patch ?? match.patch } : file;
		});
	}
	// A retry settles once the agent carries on in its turn, or the turn ends, as local Chat's.
	for (const [retry, through] of retries) {
		if (retry.status !== "running" || !retry.turnId) continue;
		const turnState = turns.get(retry.turnId)?.state;
		// Only the agent's own progress counts: a later error or retry notice is not it carrying on.
		const resumed = items.some((item) => item.turnId === retry.turnId && (lastUpdated.get(item) ?? item.sequence) > through && item !== retry
			&& !(item.kind === "message" && item.role === "user")
			&& !(item.kind === "activity" && (item.activityKind === "error" || item.detail?.event === "provider.failure")));
		if (turnState === "running" && !resumed) continue;
		retry.status = turnState === "failed" && !resumed ? "failed" : "completed";
		retry.revision++;
	}
	for (const activity of activities.values()) {
		const turnState = activity.turnId ? turns.get(activity.turnId)?.state : undefined;
		if (activity.status === "running" && activity.turnId && turnState !== "running") {
			// A step the user stopped reads as stopped, as it does locally; one whose
			// turn ended any other way has no known outcome.
			activity.status = turnState === "interrupted" ? "cancelled" : "recovered";
			activity.revision++;
		}
	}
	for (const message of assistant.values()) {
		if (!message.turnId || turns.get(message.turnId)?.state !== "running") message.streaming = false;
	}
	for (const input of inputs.values()) {
		if (input.status === "pending" && input.turnId && turns.get(input.turnId)?.state !== "running") {
			input.status = "cancelled";
			input.revision += 1;
		}
	}
	for (const approval of approvals.values()) {
		if (approval.status === "pending" && approval.turnId && ["completed", "interrupted", "failed"].includes(turns.get(approval.turnId)?.state ?? "")) {
			approval.status = "cancelled";
			approval.revision += 1;
		}
	}
	// A turn the usage enforcer cut off when it paused the session for the
	// plan's limit no longer runs: the sandbox is frozen. A newer control plane
	// ends it (chat.turn_interrupted of reason plan_limit); an older one leaves
	// only its plan_limit_paused notice, read here, so the chat stops saying
	// Thinking. When the session resumes, the same turn starts again (a new
	// chat.turn_started after the notice) and reads as running.
	const planNotice = latestPlanPauseNotice(events);
	if (session.cloud?.desiredState === "paused" && (planNotice || isPlanPausedReason(session.cloud.pausedReason))) {
		for (const turn of turns.values()) {
			if (turn.state !== "running" || !startedTurns.has(turn.id)) continue;
			if (planNotice && (turnStartSequences.get(turn.id) ?? 0) > planNotice.sequence) continue;
			turn.state = "interrupted";
			turn.completedAt = planNotice?.createdAt ?? turn.completedAt;
			delete turn.stoppedBy;
		}
	}
	// A withdrawn message shows nowhere: not its bubble, its files or its edits.
	const shownItems = withdrawnTurns.size > 0 ? items.filter((item) => !item.turnId || !withdrawnTurns.has(item.turnId)) : items;
	for (const source of hiddenRetrySources) {
		const turn = turns.get(source);
		if (turn) turn.hasRetryAttempt = true;
	}
	const orderedTurns = [...turns.values()];
	// The first durable send may wait briefly for the worker to claim it. It is
	// the active request; only later messages should appear in the queue. While
	// the project's Setup runs, or after the checkout, Setup or the agent's start
	// failed, it is not: nothing works on it until the workspace is ready, and
	// the startup checklist (cloudStartupChecklist) shows that instead.
	// Only while a worker is coming for it: a session whose start failed, that
	// is paused, or whose state is unknown has none, so its messages stay
	// queued (the shared model's delivery). The promoted message is not the
	// worker's until chat.turn_started: it cannot be stopped or steered.
	const facts = cloudSessionFacts(session);
	const workerComing = facts ? cloudWorkerComingForMessages(cloudDelivery(facts)) : true;
	// The turn its agent's usage limit holds keeps the queue behind it: nothing in it is the worker's yet.
	const heldLimit = cloudHeldUsageLimit(session, turns, humanMessages);
	if (workerComing && !heldLimit && !orderedTurns.some((turn) => turn.state === "running") && !cloudSetupStartupSteps(session, events) && !workspaceStartupFailure(session)) {
		const next = orderedTurns.find((turn) => turn.state === "queued");
		if (next) {
			next.state = "running";
			next.unclaimed = true;
			// Its working time starts once a Setup it waited on ended, not when
			// it was sent: Setup time is not agent time.
			const setupEnd = [...scriptRuns.values()].filter((run) => run.phase === "setup" && run.status !== "running").at(-1)?.lastEventAt;
			if (setupEnd && Date.parse(setupEnd) > Date.parse(next.requestedAt)) next.startedAt = setupEnd;
		}
	}
	// A running turn no agent has taken yet (sent while the session starts, or
	// taken by a worker still checking out) reads as getting ready. A worker
	// that never reports capabilities finished a turn without them; its turns
	// read as running from their start, as before. That goes by worker: a newer
	// one that reports them still shows its own start. A turn whose worker is
	// not known (one too old to say) goes by every such turn.
	const silentEpochs = new Set<number>();
	let silentUnknownWorker = false;
	for (const turn of orderedTurns) {
		if (turn.state !== "completed" || !startedTurns.has(turn.id) || capabilityTurns.has(turn.id)) continue;
		const epoch = turnEpochs.get(turn.id);
		if (epoch === undefined) silentUnknownWorker = true;
		else silentEpochs.add(epoch);
	}
	for (const turn of orderedTurns) {
		if (turn.state !== "running" || agentTurns.has(turn.id)) continue;
		// A turn a worker took goes by that worker; one no worker has taken
		// yet, by the connected worker, if any (a paused session's worker is
		// gone, so its turn waits for the next one).
		const epoch = turnEpochs.get(turn.id) ?? (session.runtimeConnected ? currentEpoch : undefined);
		if (epoch === undefined ? silentUnknownWorker : silentEpochs.has(epoch) || agentEpochs.has(epoch)) continue;
		turn.agentPending = true;
	}
	const hasRunningTurn = orderedTurns.some((turn) => turn.state === "running");
	const activeTurn = orderedTurns.find((turn) => turn.state === "running");
	// By each turn's last event, not first: a partial page can load a later turn's queued prompt before an earlier turn's end.
	const continueTurn = orderedTurns.some((turn) => turn.state === "queued" || turn.state === "running") ? undefined : orderedTurns
		.filter((turn) => turn.state !== "cancelled" && (turn.state !== "interrupted" || turn.startedAt !== undefined))
		.reduce<ConversationTurn | undefined>((latest, turn) => !latest || (turnEnds.get(turn.id) ?? 0) >= (turnEnds.get(latest.id) ?? 0) ? turn : latest, undefined);
	// A cloud Claude worker also sends its quota refusal, or the API error that
	// failed the turn, as the turn's reply. A local turn has no reply there, only
	// the outcome carrying the sentence, so the echo is dropped and the two read
	// the same. A reply that says more than the failure stays.
	const echoesLimit = (item: ConversationItem) => {
		if (item.kind !== "message" || item.role !== "assistant" || !item.turnId) return false;
		const turn = turns.get(item.turnId);
		return Boolean(turn && (turn.usageLimit || turn.state === "failed") && turn.errorMessage && sameSentence(item.text, turn.errorMessage));
	};
	return {
		conversationId: `cloud:${session.id}`, sessionId: session.id, harness: session.provider, mode: "chat",
		controller: { state: hasRunningTurn ? "busy" : "ready" }, turns: orderedTurns, items: shownItems.filter((item) => !echoesLimit(item)),
		latestSequence: events.at(-1)?.sequence ?? 0, oldestSequence: events[0]?.sequence ?? 1,
		hasMoreBefore: partial, settings: {},
		// A Cloud edit starts the agent afresh from a record of the turns before it.
		capabilities: [...(activeTurn && steerableTurns.has(activeTurn.id) ? ["steer"] : []), ...(editable ? ["prompt_replay", "embedded_context"] : [])],
		continueTurnId: continueTurn?.state === "interrupted" ? continueTurn.id : "",
		...(usage ? { usage } : {}),
		...(compactedAt ? { compactedAt } : {}),
		...(branches && branches.activeBranchId !== "main" ? { activeBranchId: branches.activeBranchId } : {}),
		...(branches?.branchPoints.length ? { branchPoints: branches.branchPoints } : {}),
		// File captures reach a Cloud agent inlined in the message text.
		supportsFileReferences: true,
	};
}

// Where a boat, Freestyle (and Docker) sandbox checks the repository out.
const SANDBOX_CHECKOUT_ROOT = "/workspace/repository/";

/**
 * The workspace-relative path a file link in a Cloud agent's reply names. An
 * agent links files by their path in its sandbox, which the worker does not
 * serve: a path in the usual checkout loses that root, and any other absolute
 * one (a Coder workspace's own directory) is matched to a workspace file it
 * ends with, via the worker's search. Undefined when none matches.
 */
export async function cloudWorkspaceFilePath(
	path: string,
	search: (query: string) => Promise<string[]>,
): Promise<string | undefined> {
	if (!path.startsWith("/")) return path;
	if (path.startsWith(SANDBOX_CHECKOUT_ROOT)) return path.slice(SANDBOX_CHECKOUT_ROOT.length) || undefined;
	const name = path.split("/").filter(Boolean).at(-1);
	if (!name) return undefined;
	const candidates = (await search(name).catch(() => [])).filter((candidate) => path.endsWith(`/${candidate}`));
	return candidates.sort((a, b) => b.length - a.length)[0];
}
