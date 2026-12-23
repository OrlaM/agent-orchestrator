// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
	cloudCheckoutOnOpen,
	cloudStartFailed,
	cloudDelivery,
	cloudFailedStartupSteps,
	cloudLifecycleStage,
	cloudSessionNotice,
	cloudStartupProblem,
	cloudWorkerComingForMessages,
	requestCheckoutUntilWorkerAnswers,
	type CloudSessionFacts,
} from "../../../../packages/shared/cloud/session-lifecycle";
import type { WorkspaceSession } from "../types/workspace";
import { cloudStartupProblem as desktopStartupProblem } from "./cloud-lifecycle";

const desktopProblem = (fields: Pick<WorkspaceSession, "runtimeConnected" | "cloud">) =>
	desktopStartupProblem({ id: "s", workspaceId: "p", workspaceName: "p", title: "t", provider: "codex", kind: "worker", mode: "chat", status: "working", updatedAt: "", prs: [], ...fields } as WorkspaceSession);

const checkoutFailed = { code: "repository_checkout_failed", message: "Repository checkout failed. Check this project's GitHub access, then reopen this session to retry.", at: "2026-11-22T10:00:00Z" };
const paused: CloudSessionFacts = { desiredState: "paused", observedState: "stopped", runtimeConnected: false, startupError: checkoutFailed };
const waking: CloudSessionFacts = { ...paused, desiredState: "running" };
const connected: CloudSessionFacts = { desiredState: "running", observedState: "running", runtimeConnected: true, startupError: checkoutFailed };

describe("a paused session whose checkout failed (the phone's 'nothing to retry' report)", () => {
	it("is a workspace failure at the workspace step, recovered by a workspace checkout", () => {
		expect(cloudStartupProblem(paused)).toMatchObject({ kind: "workspace_failed", step: "worktree", recovery: "workspace_checkout" });
		expect(cloudFailedStartupSteps("worktree")).toEqual([
			{ id: "worktree", status: "running" },
			{ id: "setup", status: "pending" },
			{ id: "agent", status: "pending" },
		]);
	});

	it("shows Paused, then Waking up, not a failed-start banner", () => {
		expect(cloudSessionNotice(paused, { checklistShowsWorkspaceFailure: true })).toEqual({ kind: "paused" });
		expect(cloudSessionNotice(paused, { wake: "waking", checklistShowsWorkspaceFailure: true })).toEqual({ kind: "waking" });
		expect(cloudSessionNotice(waking, { checklistShowsWorkspaceFailure: true })).toEqual({ kind: "waking" });
		// Connected, the conversation's failed checklist says it; outside the chat a card does.
		expect(cloudSessionNotice(connected, { checklistShowsWorkspaceFailure: true })).toBeUndefined();
		expect(cloudSessionNotice(connected)).toMatchObject({ kind: "workspace_failed" });
	});

	it("asks for a checkout on open, except after a failed Setup", () => {
		expect(cloudCheckoutOnOpen(paused)).toBe(true);
		expect(cloudCheckoutOnOpen({ ...paused, startupError: { ...checkoutFailed, code: "project_setup_failed" } })).toBe(false);
		expect(cloudCheckoutOnOpen({ desiredState: "running", observedState: "running", runtimeConnected: true })).toBe(true);
		expect(cloudCheckoutOnOpen({ desiredState: "paused", observedState: "stopped" })).toBe(false);
	});

	it("holds its messages: no worker is coming for them", () => {
		expect(cloudDelivery(paused)).toEqual({ state: "held", reason: "start_failed" });
		expect(cloudWorkerComingForMessages(cloudDelivery(paused))).toBe(false);
	});
});

describe("failed checklist step by code", () => {
	it.each([
		["repository_checkout_failed", "worktree"],
		["working_directory_unusable", "worktree"],
		["working_directory_occupied", "worktree"],
		["conversation_restore_failed", "worktree"],
		["project_setup_failed", "setup"],
		["agent_start_failed", "agent"],
	])("%s fails at %s", (code, step) => {
		expect(cloudStartupProblem({ ...connected, startupError: { ...checkoutFailed, code } })).toMatchObject({ kind: "workspace_failed", step });
	});
});

describe("a start the control plane gave up on", () => {
	const parked: CloudSessionFacts = { desiredState: "running", observedState: "terminated", runtimeState: "terminated", runtimeConnected: false, startupError: { code: "worker_never_started", message: "The worker never started." } };

	it("is recovered by a startup retry and shown as a failed start", () => {
		expect(cloudStartupProblem(parked)).toMatchObject({ kind: "startup_failed", recovery: "startup_retry" });
		expect(cloudSessionNotice(parked, { checklistShowsWorkspaceFailure: true })).toMatchObject({ kind: "start_failed" });
		expect(cloudDelivery(parked)).toEqual({ state: "held", reason: "start_failed" });
	});

	it("reads as retrying while AO still tries, and as unavailable when parked without a reason", () => {
		expect(cloudStartupProblem({ ...parked, observedState: "failed", runtimeState: "failed" })).toMatchObject({ kind: "retrying" });
		expect(cloudStartupProblem({ ...parked, startupError: undefined })).toEqual({ kind: "unavailable" });
	});

	// A Coder bootstrap that cannot prepare the working folder reports the
	// worker's working_directory_unusable before any worker checks in, and AO
	// parks the runtime: no worker can take a checkout, so only a startup retry helps.
	it("retries a worker code from a parked bootstrap with startup-retry", () => {
		const bootstrap = { ...parked, startupError: { code: "working_directory_unusable", message: "AO couldn't prepare the project's working folder." } };
		expect(cloudStartupProblem(bootstrap)).toMatchObject({ kind: "startup_failed", code: "working_directory_unusable", recovery: "startup_retry" });
		expect(cloudStartupProblem({ ...bootstrap, observedState: "running", runtimeState: "running", runtimeConnected: true })).toMatchObject({ kind: "workspace_failed", recovery: "workspace_checkout" });
		expect(desktopProblem({ runtimeConnected: false, cloud: { orgId: "o", desiredState: "running", observedState: "terminated", runtimeState: "terminated", startupError: { ...bootstrap.startupError, at: "" } } }))
			.toMatchObject({ phase: "failed", code: "working_directory_unusable", recovery: "startup_retry" });
		expect(desktopProblem({ runtimeConnected: true, cloud: { orgId: "o", desiredState: "running", observedState: "running", startupError: { ...checkoutFailed, at: "" } } }))
			.toMatchObject({ phase: "failed", recovery: "workspace_checkout" });
	});

	// A session that ran (its worker checked in) and whose sandbox went away:
	// terminated, a runtime error, no startup error. It did not fail to start, and
	// startup-retry refuses it (409 startup_retry_unavailable), so it offers no Retry.
	it("shows a runtime that ended without a startup reason as not running, with no Retry", () => {
		const gone: CloudSessionFacts = { desiredState: "running", observedState: "terminated", runtimeState: "terminated", runtimeConnected: false, runtimeError: "sandbox was deleted" };
		expect(cloudStartupProblem(gone)).toEqual({ kind: "unavailable", message: "sandbox was deleted" });
		expect(cloudStartupProblem(gone)).not.toHaveProperty("recovery");
		expect(cloudStartFailed(cloudStartupProblem(gone))).toBe(false);
		expect(cloudSessionNotice(gone, { checklistShowsWorkspaceFailure: true })).toEqual({ kind: "unavailable", problem: { kind: "unavailable", message: "sandbox was deleted" } });
		expect(cloudDelivery(gone)).toEqual({ state: "held", reason: "unknown" });
	});

	it("treats a code it does not know as the control plane's", () => {
		expect(cloudStartupProblem({ ...parked, startupError: { code: "something_new", message: "New." } })).toMatchObject({ kind: "startup_failed" });
	});
});

describe("stage and notices", () => {
	it("names stages from desired and observed state", () => {
		expect(cloudLifecycleStage(paused)).toBe("paused");
		expect(cloudLifecycleStage(waking)).toBe("resuming");
		expect(cloudLifecycleStage({ observedState: "provisioning" })).toBe("provisioning");
		expect(cloudLifecycleStage({ observedState: "bootstrapping" })).toBe("starting");
		expect(cloudLifecycleStage({ observedState: "running" })).toBe("restoring");
		expect(cloudLifecycleStage({ observedState: "running", runtimeConnected: true })).toBe("connected");
		expect(cloudLifecycleStage({ isTerminated: true })).toBe("archived");
	});

	it("puts archived and the phone's wake outcome first", () => {
		expect(cloudSessionNotice({ ...paused, isTerminated: true })).toEqual({ kind: "archived", recovery: "restore" });
		expect(cloudSessionNotice(paused, { wake: "refused" })).toEqual({ kind: "wake_refused" });
		expect(cloudSessionNotice(paused, { wake: "failed" })).toEqual({ kind: "wake_failed" });
	});

	it("lets a starting session's worker take its messages", () => {
		expect(cloudWorkerComingForMessages(cloudDelivery({ desiredState: "running", observedState: "bootstrapping" }))).toBe(true);
		expect(cloudWorkerComingForMessages(cloudDelivery({ desiredState: "running", observedState: "stopped" }))).toBe(true);
		expect(cloudWorkerComingForMessages(cloudDelivery({}))).toBe(false);
	});
});

describe("requestCheckoutUntilWorkerAnswers", () => {
	it("asks again while the woken worker is not up yet", async () => {
		const answers = [{ code: "WORKER_UNAVAILABLE" }, { code: "WORKER_STARTING" }];
		let calls = 0;
		const result = await requestCheckoutUntilWorkerAnswers(async () => {
			calls += 1;
			const refusal = answers.shift();
			if (refusal) throw refusal;
			return { requested: true };
		}, { errorCode: (error) => (error as { code?: string }).code, deadlineMs: 10_000, intervalMs: 0, sleep: async () => undefined });
		expect(result).toEqual({ requested: true });
		expect(calls).toBe(3);
	});

	it("gives up on any other refusal", async () => {
		await expect(requestCheckoutUntilWorkerAnswers(async () => { throw { code: "SESSION_TERMINATED" }; }, {
			errorCode: (error) => (error as { code?: string }).code, deadlineMs: 10_000, intervalMs: 0, sleep: async () => undefined,
		})).rejects.toEqual({ code: "SESSION_TERMINATED" });
	});
});
