import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ProjectSettingsEditor, type ProjectSettingsDraft } from "./ProjectSettingsEditor";
import { TooltipProvider } from "./ui/tooltip";

const initialValues: ProjectSettingsDraft = {
	displayName: "Project", defaultBranch: "main", sessionPrefix: "ao",
	workerAgent: "codex", orchestratorAgent: "claude-code", reviewerHarness: "",
	workerModel: "", orchestratorModel: "", reviewerModel: "",
	workerMode: "", orchestratorMode: "", reviewerMode: "",
	workerEffort: "", orchestratorEffort: "", reviewerEffort: "",
	workerPermissions: "auto", orchestratorPermissions: "auto", reviewerPermissions: "",
	autoReview: true, intakeEnabled: false, intakeRepo: "", intakeAssignee: "",
};

describe("issue intake on another computer", () => {
	const renderWith = (intakeEnabled: boolean) => render(<QueryClientProvider client={new QueryClient()}><TooltipProvider>
		<ProjectSettingsEditor initialValues={{ ...initialValues, intakeEnabled }} section="general"
			capabilities={{ workflow: true, sessionPrefix: true, intake: true, reviewer: true, requiredAgents: true, requiredBranch: false, nameLimit: 100, runtimeDefaults: false }}
			details={[]} modelScope={() => ""} renderAgent={() => null} save={vi.fn().mockResolvedValue({})}
			intakeWarning="Issue intake is also on for this repository on: MacBook B." />
	</TooltipProvider></QueryClientProvider>);

	it("is pointed out while intake is on here", () => {
		renderWith(true);
		expect(screen.getByRole("status")).toHaveTextContent("Issue intake is also on for this repository on: MacBook B.");
	});

	it("is not mentioned while intake is off here", () => {
		renderWith(false);
		expect(screen.queryByText(/also on for this repository/)).not.toBeInTheDocument();
	});
});

describe("Browser start setting", () => {
	it("explains what a temporary browser is and that open browsers are unchanged", () => {
		const client = new QueryClient();
		render(<QueryClientProvider client={client}><TooltipProvider>
			<ProjectSettingsEditor initialValues={initialValues} section="general"
				capabilities={{ workflow: true, sessionPrefix: true, intake: false, reviewer: true, requiredAgents: true, browserTemporary: true }}
				details={[]} modelScope={() => ""} renderAgent={() => null} save={vi.fn().mockResolvedValue({})} />
		</TooltipProvider></QueryClientProvider>);
		const row = screen.getByTestId("setting-browserTemporary");
		expect(within(row).getByText(/signed out.*no saved cookies or sign-ins.*new browsers/i)).toBeInTheDocument();
	});

	it("shows a refused save inline next to the changed browser setting", async () => {
		const save = vi.fn().mockRejectedValue(new Error("Could not save."));
		const onSaveState = vi.fn();
		const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
		render(<QueryClientProvider client={client}><TooltipProvider>
			<ProjectSettingsEditor initialValues={initialValues} section="general"
				capabilities={{ workflow: true, sessionPrefix: true, intake: false, reviewer: true, requiredAgents: true, browserTemporary: true }}
				details={[]} modelScope={() => ""} renderAgent={() => null} save={save} onSaveState={onSaveState} />
		</TooltipProvider></QueryClientProvider>);

		await userEvent.click(screen.getByRole("button", { name: "Sessions start in" }));
		await userEvent.click(await screen.findByRole("menuitem", { name: /Temporary browser/ }));
		fireEvent.submit(document.getElementById("project-settings-form")!);

		await waitFor(() => expect(onSaveState).toHaveBeenLastCalledWith(expect.objectContaining({ phase: "failed" })));
		expect(within(screen.getByTestId("setting-browserTemporary")).getByText(/Unsaved changes.*Could not save/)).toBeInTheDocument();
	});
});

describe("orchestrator defaults refreshed from Chat", () => {
	function refreshedEditor(values: ProjectSettingsDraft, save: (values: ProjectSettingsDraft) => Promise<{}>, onSaveState?: (state: { phase: string; dirty?: boolean }) => void, queryClient = new QueryClient()) {
		return <QueryClientProvider client={queryClient}><TooltipProvider>
			<ProjectSettingsEditor initialValues={values} refreshOrchestratorDefaults section="agents"
				capabilities={{ workflow: false, sessionPrefix: false, intake: false, reviewer: false, requiredAgents: true }}
				details={[]} modelScope={() => ""} save={save} onSaveState={onSaveState}
				renderAgent={({ role, value, onChange }) => <input aria-label={`${role} choice`} value={value} onChange={(event) => onChange(event.target.value)} />} />
		</TooltipProvider></QueryClientProvider>;
	}

	it("refreshes untouched orchestrator choices while preserving worker edits", async () => {
		const save = vi.fn().mockResolvedValue({});
		const view = render(refreshedEditor(initialValues, save));
		fireEvent.change(screen.getByLabelText("worker choice"), { target: { value: "goose" } });
		view.rerender(refreshedEditor({ ...initialValues, orchestratorAgent: "pi", orchestratorModel: "new-chat-model" }, save));
		expect(screen.getByLabelText("orchestrator choice")).toHaveValue("pi");
		expect(screen.getByLabelText("worker choice")).toHaveValue("goose");
		await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ workerAgent: "goose", orchestratorAgent: "pi", orchestratorModel: "new-chat-model" }), expect.any(Object)));
	});


	it("refreshes a saved choice before the project props catch up", async () => {
		const save = vi.fn().mockResolvedValue({});
		const onSaveState = vi.fn();
		const view = render(refreshedEditor(initialValues, save, onSaveState));
		fireEvent.change(screen.getByLabelText("orchestrator choice"), { target: { value: "goose" } });
		fireEvent.submit(document.getElementById("project-settings-form")!);
		await waitFor(() => expect(onSaveState).toHaveBeenLastCalledWith(expect.objectContaining({ phase: "saved", dirty: false })));
		expect(save).toHaveBeenCalledTimes(1);
		view.rerender(refreshedEditor({ ...initialValues, orchestratorAgent: "pi", orchestratorModel: "chat-model" }, save, onSaveState));
		expect(screen.getByLabelText("orchestrator choice")).toHaveValue("pi");
		await waitFor(() => expect(onSaveState).toHaveBeenLastCalledWith(expect.objectContaining({ dirty: false })));
		expect(save).toHaveBeenCalledTimes(1);
	});


	it.each(["worker", "orchestrator"] as const)("keeps a newer Chat refresh when an older %s save completes", async (role) => {
		let finish!: (result: {}) => void;
		const save = vi.fn().mockReturnValue(new Promise<{}>((resolve) => { finish = resolve; }));
		const onSaveState = vi.fn();
		const queryClient = new QueryClient();
		const view = render(refreshedEditor(initialValues, save, onSaveState, queryClient));
		fireEvent.change(screen.getByLabelText(`${role} choice`), { target: { value: "goose" } });
		fireEvent.submit(document.getElementById("project-settings-form")!);
		await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
		view.rerender(refreshedEditor({ ...initialValues, orchestratorAgent: "pi", orchestratorModel: "newer-chat-model" }, save, onSaveState, queryClient));
		await act(async () => finish({}));
		await waitFor(() => expect(onSaveState).toHaveBeenLastCalledWith(expect.objectContaining({ phase: "saved", dirty: false })));
		expect(screen.getByLabelText("orchestrator choice")).toHaveValue("pi");
		expect(screen.getByLabelText("worker choice")).toHaveValue(role === "worker" ? "goose" : "codex");
		expect(save).toHaveBeenCalledTimes(1);
	});

	it("preserves an unsaved orchestrator choice when Chat defaults refresh", async () => {
		const save = vi.fn().mockResolvedValue({});
		const view = render(refreshedEditor(initialValues, save));
		fireEvent.change(screen.getByLabelText("orchestrator choice"), { target: { value: "goose" } });
		view.rerender(refreshedEditor({ ...initialValues, orchestratorAgent: "pi", orchestratorModel: "new-chat-model" }, save));
		expect(screen.getByLabelText("orchestrator choice")).toHaveValue("goose");
		await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ orchestratorAgent: "goose", orchestratorModel: "", workerAgent: "codex" }), expect.any(Object)));
	});
});
