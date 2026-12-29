import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatConfigOption, ChatModel } from "../types/conversation";

vi.mock("./useAgentModelsQuery", () => ({
	agentModelsQueryOptions: (agentId: string) => ({
		queryKey: ["agent-models", agentId],
		queryFn: async () => agentId === "claude-code"
			? {
				agentId,
				models: [
					{ id: "claude-sonnet-5-5", label: "Sonnet 5.5", isDefault: true },
					{ id: "claude-opus-5-5", label: "Opus 5.5", requiresVersion: "2.1.280", unavailableReason: "Requires Claude Code 2.1.280 or newer." },
				],
			}
			: { agentId, models: [{ id: "saved-model", label: "Saved Model", isDefault: true }] },
	}),
}));

// Settings-driven narrowing is covered by useOfferedModels' own tests; here only
// which ids a chat's lists are matched by against the switched-off ones.
const settings = vi.hoisted(() => ({ disabled: undefined as string[] | undefined }));
vi.mock("./useOfferedModels", async () => {
	const { filterDisabledModels } = await import("../lib/agent-model-choices");
	return {
		useOfferedModels: <T extends { id: string },>(_agentId: string | undefined, models: T[] | undefined, { keep = [], modelID }: { keep?: ReadonlyArray<string | undefined>; modelID?: (model: T) => string } = {}) =>
			filterDisabledModels(models ?? [], settings.disabled, keep, modelID),
	};
});

import { useChatModelChoices } from "./useChatModelChoices";
import { TurnSettingsBar } from "../components/chat/TurnSettingsBar";

function wrapper({ children }: { children: ReactNode }) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const live: ChatModel[] = [{ id: "live-model", displayName: "Live Model", default: true }];

describe("useChatModelChoices", () => {
	afterEach(() => { settings.disabled = undefined; });

	it("shows the saved catalog until the live list answers, then the live list", async () => {
		const { result, rerender } = renderHook(
			({ models, loaded }: { models: ChatModel[]; loaded: boolean }) =>
				useChatModelChoices("codex", models, undefined, undefined, undefined, loaded),
			{ wrapper, initialProps: { models: [] as ChatModel[], loaded: false } },
		);
		await waitFor(() => expect(result.current.models.map((model) => model.id)).toEqual(["saved-model"]));

		rerender({ models: live, loaded: true });
		expect(result.current.models.map((model) => model.id)).toEqual(["live-model"]);
	});

	it("keeps an answered empty live list empty, so an agent without model choice hides its picker", async () => {
		const { result } = renderHook(() => useChatModelChoices("codex", [], undefined, undefined, undefined, true), { wrapper });
		await new Promise((resolve) => setTimeout(resolve, 10));
		expect(result.current.models).toEqual([]);
	});

	it("does not add the saved catalog beside a provider's own model option", async () => {
		const options: ChatConfigOption[] = [{
			id: "model", name: "Model", category: "model", type: "select", currentValue: "acp-model",
			choices: [{ value: "acp-model", name: "ACP Model" }],
		}];
		const { result } = renderHook(() => useChatModelChoices("opencode", [], options, undefined, undefined, false), { wrapper });
		await new Promise((resolve) => setTimeout(resolve, 10));
		expect(result.current.models).toEqual([]);
	});
	const choiceIDs = (configOptions: ChatConfigOption[] | undefined) => configOptions?.[0]?.choices.map((choice) => choice.value);

	it("still names and filters a local Claude chat's aliases through this computer's catalog", async () => {
		settings.disabled = ["claude-sonnet-5-5"];
		const options: ChatConfigOption[] = [{
			id: "model", name: "Model", category: "model", type: "select", currentValue: "opus",
			choices: [{ value: "opus", name: "Opus" }, { value: "sonnet", name: "Sonnet" }],
		}];
		const { result } = renderHook(() => useChatModelChoices("claude-code", [], options, "opus"), { wrapper });
		// The local alias "sonnet" is this computer's Sonnet 5.5, so switching that off hides it.
		await waitFor(() => expect(choiceIDs(result.current.configOptions)).toEqual(["opus"]));
		expect(result.current.models.map((model) => model.id)).toEqual(["claude-opus-5-5"]);
	});

	it("still names a local Claude chat's alias by this computer's newest model of that family", async () => {
		const options: ChatConfigOption[] = [{
			id: "model", name: "Model", category: "model", type: "select", currentValue: "sonnet",
			choices: [{ value: "opus", name: "Opus" }, { value: "sonnet", name: "Sonnet" }],
		}];
		const { result } = renderHook(() => useChatModelChoices("claude-code", [], options, "sonnet"), { wrapper });
		await waitFor(() => expect(result.current.models.map((model) => model.id)).toEqual(["claude-sonnet-5-5", "claude-opus-5-5"]));
		render(<TurnSettingsBar harness="claude-code" models={result.current.models} settings={{ model: "sonnet" }}
			configOptions={result.current.configOptions} onChangeConfigOption={vi.fn()} />);
		expect(screen.getByRole("button", { name: "Model" })).toHaveTextContent("Sonnet 5.5");
	});
});
